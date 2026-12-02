import {
	addDays,
	projectCashFlow,
	type CashFlowEvent,
	type CashFlowPoint,
	type DatedCashFlowEvent,
	type RecurringFlow
} from './cash-flow.js';
import { RATE_PPM, monthlyFromAnnualPpm } from './rates.js';
import { occurrences } from './recurrence.js';

/**
 * "Can I afford it?": a purchase simulated on the cash-flow projection. Rules only, no AI: it fits
 * when, from its first payment on, the money available never drops below the cushion.
 */

export type PurchaseVerdict = 'affordable' | 'wait' | 'not_recommended';

export interface PurchaseInput {
	today: string;
	/** How far the projection looks (the verdict searches the first `searchDays` of it). */
	days: number;
	searchDays: number;
	startMinor: number;
	flows: readonly RecurringFlow[];
	pending?: readonly CashFlowEvent[];
	/** Other dated movements on the projection (e.g. card payments and the budget's spending). */
	extra?: readonly DatedCashFlowEvent[];
	cushionMinor: number;
	priceMinor: number;
	/** The day it would be bought. */
	on: string;
	/** 1 = one payment; more = equal payments without interest on the next paydays. */
	installments: number;
	/**
	 * Paid with a card: the money leaves the accounts on the paydays after the purchase (when the
	 * card is paid), not on the day itself.
	 */
	onCredit: boolean;
	/**
	 * Interest on several payments (a card's E.A. rate, in ppm); 0 or absent: none. One payment
	 * never pays interest (paid in full by the due date).
	 */
	annualRatePpm?: number;
	/** A card's payment day: its payments fall on it each month instead of on paydays. */
	dueDay?: number | null;
	label: string;
}

export interface PurchasePayment {
	date: string;
	/** Positive: what leaves that day, interest included. */
	amountMinor: number;
	/** The interest within it. */
	interestMinor: number;
}

export interface PurchaseSimulation {
	verdict: PurchaseVerdict;
	/** For `wait`: the first day it fits. */
	recommendedOn: string | null;
	/** When it doesn't fit at once: the fewest payments that would make it fit on `on`. */
	alternativeInstallments: number | null;
	payments: PurchasePayment[];
	/** All the interest the payments add (0 without a rate or in one payment). */
	interestMinor: number;
	/** The projection with the purchase on `on`. */
	points: CashFlowPoint[];
	lowest: { date: string; balanceMinor: number };
}

/** The most payments the alternative suggests. */
export const MAX_ALTERNATIVE_INSTALLMENTS = 6;

/** Days income arrives, in order: the dates recurring income falls on. */
function paydays(flows: readonly RecurringFlow[], from: string, to: string): string[] {
	const dates = new Set<string>();
	for (const flow of flows) {
		if (flow.amountMinor <= 0) continue;
		for (const date of occurrences(flow.schedule, from, to)) dates.add(date);
	}
	return [...dates].sort();
}

/** The same day `months` months later, clamped to that month's last day. */
function addMonths(date: string, months: number): string {
	const [y, m, d] = date.split('-').map(Number) as [number, number, number];
	const last = new Date(Date.UTC(y, m - 1 + months + 1, 0)).getUTCDate();
	return new Date(Date.UTC(y, m - 1 + months, Math.min(d, last))).toISOString().slice(0, 10);
}

/** The first `day` of a month strictly after `date`, then monthly (clamped to short months). */
function monthlyOn(day: number, after: string, count: number): string[] {
	const [y, m] = after.split('-').map(Number) as [number, number];
	const dates: string[] = [];
	for (let k = 0; dates.length < count; k++) {
		const last = new Date(Date.UTC(y, m - 1 + k + 1, 0)).getUTCDate();
		const date = new Date(Date.UTC(y, m - 1 + k, Math.min(day, last))).toISOString().slice(0, 10);
		if (date > after) dates.push(date);
	}
	return dates;
}

/**
 * Splits the price into payments. Without interest: equal parts, the remainder on the first.
 * With a rate: fixed installments (French amortization) at the monthly equivalent of the E.A.
 * rate, the interest on what's still owed each month, rounded to whole minor units; the last
 * one settles what's left.
 */
function amounts(
	priceMinor: number,
	installments: number,
	annualRatePpm: number
): { amountMinor: number; interestMinor: number }[] {
	if (installments === 1 || annualRatePpm <= 0) {
		const share = Math.floor(priceMinor / installments);
		return Array.from({ length: installments }, (_, index) => ({
			amountMinor: share + (index === 0 ? priceMinor - share * installments : 0),
			interestMinor: 0
		}));
	}
	const rate = monthlyFromAnnualPpm(annualRatePpm) / RATE_PPM;
	const installment = Math.round((priceMinor * rate) / (1 - (1 + rate) ** -installments));
	let owed = priceMinor;
	return Array.from({ length: installments }, (_, index) => {
		const interestMinor = Math.round(owed * rate);
		const principal = index === installments - 1 ? owed : installment - interestMinor;
		owed -= principal;
		return { amountMinor: principal + interestMinor, interestMinor };
	});
}

/**
 * When each payment leaves: in cash, the first on the day itself and the rest on the next
 * paydays; on credit, on the card's payment day each month (when known), else on the paydays
 * after it. Without income, monthly.
 */
export function purchasePayments(
	input: Pick<
		PurchaseInput,
		'flows' | 'priceMinor' | 'on' | 'installments' | 'onCredit' | 'annualRatePpm' | 'dueDay'
	>
): PurchasePayment[] {
	const { flows, priceMinor, on, installments, onCredit, dueDay } = input;
	if (!Number.isInteger(installments) || installments < 1) {
		throw new RangeError('installments must be a whole number ≥ 1');
	}
	let dates: string[];
	if (onCredit && dueDay) {
		dates = monthlyOn(dueDay, on, installments);
	} else {
		const later = paydays(flows, addDays(on, 1), addDays(on, 31 * (installments + 1)));
		dates = onCredit ? [] : [on];
		for (const date of later) {
			if (dates.length >= installments) break;
			dates.push(date);
		}
		for (let month = 1; dates.length < installments; month++) {
			const date = addMonths(on, month);
			if (date > (dates.at(-1) ?? '')) dates.push(date);
		}
	}
	const split = amounts(priceMinor, installments, input.annualRatePpm ?? 0);
	return dates.map((date, index) => ({ date, ...split[index]! }));
}

export function simulatePurchase(input: PurchaseInput): PurchaseSimulation {
	const { today, days, searchDays, cushionMinor, on, installments } = input;
	const project = (payments: PurchasePayment[]) =>
		projectCashFlow({
			today,
			days,
			startMinor: input.startMinor,
			flows: input.flows,
			pending: input.pending,
			extra: [
				...(input.extra ?? []),
				...payments.map((payment, index): DatedCashFlowEvent => ({
					id: `purchase-${index}`,
					label: input.label,
					date: payment.date,
					amountMinor: -payment.amountMinor
				}))
			]
		});
	/** From the first payment on, never below the cushion. */
	const fits = (payments: PurchasePayment[], points: CashFlowPoint[]) =>
		points
			.filter((point) => point.date >= payments[0]!.date)
			.every((point) => point.balanceMinor >= cushionMinor);
	const attempt = (day: string, count: number) => {
		const payments = purchasePayments({ ...input, on: day, installments: count });
		const projection = project(payments);
		return { payments, projection, fits: fits(payments, projection.points) };
	};

	const chosen = attempt(on, installments);
	let verdict: PurchaseVerdict = chosen.fits ? 'affordable' : 'not_recommended';
	let recommendedOn: string | null = null;
	let alternativeInstallments: number | null = null;
	if (!chosen.fits) {
		const last = addDays(today, searchDays);
		for (let day = addDays(on, 1); day <= last; day = addDays(day, 1)) {
			if (attempt(day, installments).fits) {
				verdict = 'wait';
				recommendedOn = day;
				break;
			}
		}
		for (let count = installments + 1; count <= MAX_ALTERNATIVE_INSTALLMENTS; count++) {
			if (attempt(on, count).fits) {
				alternativeInstallments = count;
				break;
			}
		}
	}
	return {
		verdict,
		recommendedOn,
		alternativeInstallments,
		payments: chosen.payments,
		interestMinor: chosen.payments.reduce((sum, p) => sum + p.interestMinor, 0),
		points: chosen.projection.points,
		lowest: chosen.projection.lowest
	};
}
