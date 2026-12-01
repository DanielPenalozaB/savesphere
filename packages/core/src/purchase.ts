import {
	addDays,
	projectCashFlow,
	type CashFlowEvent,
	type CashFlowPoint,
	type DatedCashFlowEvent,
	type RecurringFlow
} from './cash-flow.js';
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
	label: string;
}

export interface PurchasePayment {
	date: string;
	/** Positive: what leaves that day. */
	amountMinor: number;
}

export interface PurchaseSimulation {
	verdict: PurchaseVerdict;
	/** For `wait`: the first day it fits. */
	recommendedOn: string | null;
	/** When it doesn't fit at once: the fewest payments that would make it fit on `on`. */
	alternativeInstallments: number | null;
	payments: PurchasePayment[];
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

/**
 * When each payment leaves: in cash, the first on the day itself and the rest on the next
 * paydays; on credit, all of them on the paydays after it. Without income, monthly. Equal
 * amounts, the remainder on the first one.
 */
export function purchasePayments(
	input: Pick<PurchaseInput, 'flows' | 'priceMinor' | 'on' | 'installments' | 'onCredit'>
): PurchasePayment[] {
	const { flows, priceMinor, on, installments, onCredit } = input;
	if (!Number.isInteger(installments) || installments < 1) {
		throw new RangeError('installments must be a whole number ≥ 1');
	}
	const later = paydays(flows, addDays(on, 1), addDays(on, 31 * (installments + 1)));
	const dates: string[] = onCredit ? [] : [on];
	for (const date of later) {
		if (dates.length >= installments) break;
		dates.push(date);
	}
	for (let month = 1; dates.length < installments; month++) {
		const date = addMonths(on, month);
		if (date > (dates.at(-1) ?? '')) dates.push(date);
	}

	const share = Math.floor(priceMinor / installments);
	return dates.map((date, index) => ({
		date,
		amountMinor: share + (index === 0 ? priceMinor - share * installments : 0)
	}));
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
			extra: payments.map((payment, index): DatedCashFlowEvent => ({
				id: `purchase-${index}`,
				label: input.label,
				date: payment.date,
				amountMinor: -payment.amountMinor
			}))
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
		points: chosen.projection.points,
		lowest: chosen.projection.lowest
	};
}
