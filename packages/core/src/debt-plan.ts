import {
	addDays,
	type CashFlowEvent,
	type DatedCashFlowEvent,
	type RecurringFlow
} from './cash-flow.js';
import { dueDate } from './commitments.js';
import { shiftMonth } from './month-plan.js';
import { occurrences } from './recurrence.js';

/**
 * A plan to get out of debt, day by day: the money available moves with recurring income and
 * expenses (and the budget's day-to-day spending, passed as `extra`); each debt pays its minimum
 * on its due day, with a month of interest added first; and whenever money comes in, what's left
 * above the cushion for the next weeks goes to the debts in the plan's order.
 */

export interface PlanDebt {
	id: string;
	label: string;
	/** What's owed today: positive. */
	owedMinor: number;
	/** Interest per month (0.021 = 2.1 %), from the E.A. rate. */
	monthlyRate: number;
	/** The minimum or agreed payment per month; 0 when there's none. */
	minimumMinor: number;
	/** 1–31; null: interest and payments on the 1st. */
	dueDay: number | null;
	/** Whether extra payments can go to it (a loan that doesn't allow paying ahead: false). */
	prepayable: boolean;
	/** Money already paid into it lately: counts against this month's due date. */
	payments?: readonly { date: string; amountMinor: number }[];
}

export interface PlanPayment {
	date: string;
	debtId: string;
	amountMinor: number;
	/** Beyond the minimum. */
	extra: boolean;
}

export interface PlanMonth {
	month: string;
	minimumMinor: number;
	extraMinor: number;
	interestMinor: number;
	/** Debts paid off that month. */
	paidOff: string[];
	/** Owed at the end of the month, all debts together. */
	owedMinor: number;
}

export interface DebtPlan {
	debts: { id: string; payoffOn: string | null; interestMinor: number }[];
	months: PlanMonth[];
	payments: PlanPayment[];
	/** The day the last debt is paid off; null when it isn't within the horizon. */
	debtFreeOn: string | null;
	interestMinor: number;
	/** The lowest the money available gets along the plan. */
	lowest: { date: string; balanceMinor: number };
}

/** Monthly rate from an effective annual one in ppm (280100 → ≈ 0.0208). */
export const monthlyFromAnnual = (annualRatePpm: number): number =>
	(1 + annualRatePpm / 1_000_000) ** (1 / 12) - 1;

/** How far ahead an extra payment must leave the money above the cushion. */
export const PLAN_LOOKAHEAD_DAYS = 62;

export function debtPlan(input: {
	today: string;
	/** Days to plan; it stops early when every debt is paid off. */
	days: number;
	startMinor: number;
	cushionMinor: number;
	/** In the money available (debts' minimums and charges come apart). */
	flows: readonly RecurringFlow[];
	pending?: readonly CashFlowEvent[];
	/** Other dated movements of the money available, e.g. the budget's day-to-day spending. */
	extra?: readonly DatedCashFlowEvent[];
	/** Recurring charges to a debt (an expense paid with a card): what's owed grows. */
	charges?: readonly { debtId: string; flow: RecurringFlow }[];
	/** In the plan's order: extra money goes to the first one still owing. */
	debts: readonly PlanDebt[];
}): DebtPlan {
	const { today, days, cushionMinor } = input;
	const end = addDays(today, days);

	// Movements of the money available, by day.
	const cash = new Map<string, number>();
	const income = new Set<string>();
	const add = (date: string, amount: number) => {
		cash.set(date, (cash.get(date) ?? 0) + amount);
		if (amount > 0) income.add(date);
	};
	for (const event of input.pending ?? []) add(today, event.amountMinor);
	for (const event of input.extra ?? []) {
		if (event.date >= today && event.date <= end) add(event.date, event.amountMinor);
	}
	const from = addDays(today, 1);
	const to = addDays(end, 1);
	for (const flow of input.flows) {
		for (const date of occurrences(flow.schedule, from, to)) {
			if (!flow.except?.includes(date)) add(date, flow.amountMinor);
		}
	}
	// Charges to debts, by day.
	const charges = new Map<string, { debtId: string; amountMinor: number }[]>();
	for (const { debtId, flow } of input.charges ?? []) {
		for (const date of occurrences(flow.schedule, from, to)) {
			if (flow.except?.includes(date)) continue;
			const list = charges.get(date) ?? [];
			list.push({ debtId, amountMinor: Math.abs(flow.amountMinor) });
			charges.set(date, list);
		}
	}

	const state = input.debts.map((debt) => ({
		...debt,
		owed: Math.max(0, debt.owedMinor),
		interest: 0,
		payoffOn: debt.owedMinor <= 0 ? today : (null as string | null)
	}));
	const dueOn = (debt: PlanDebt, month: string) => dueDate(month, debt.dueDay ?? 1);

	// This month's due date: what was already paid into it counts (a past one is paid today).
	const firstDue = new Map<string, { date: string; leftMinor: number }>();
	const thisMonth = today.slice(0, 7);
	for (const debt of state) {
		if (debt.minimumMinor <= 0 && debt.monthlyRate === 0) continue;
		const due = dueOn(debt, thisMonth);
		const previous = dueOn(debt, shiftMonth(thisMonth, -1));
		const until = due < today ? today : due;
		const paid = (debt.payments ?? [])
			.filter((p) => p.date > previous && p.date <= until)
			.reduce((sum, p) => sum + p.amountMinor, 0);
		firstDue.set(debt.id, {
			date: due < today ? today : due,
			leftMinor: Math.max(0, debt.minimumMinor - paid)
		});
	}
	/** This month's due date is handled through `firstDue`, later ones on their day. */
	const isDue = (debt: (typeof state)[number], date: string) => {
		const first = firstDue.get(debt.id);
		if (date.slice(0, 7) === thisMonth) return first?.date === date;
		return dueOn(debt, date.slice(0, 7)) === date;
	};

	/** The lowest the money gets from tomorrow for `PLAN_LOOKAHEAD_DAYS`, paying only minimums. */
	const lowestAhead = (date: string, balance: number) => {
		const owed = new Map(state.map((d) => [d.id, d.owed]));
		let lowest = balance;
		let running = balance;
		for (let offset = 1; offset <= PLAN_LOOKAHEAD_DAYS; offset++) {
			const day = addDays(date, offset);
			if (day > end) break;
			running += cash.get(day) ?? 0;
			for (const charge of charges.get(day) ?? []) {
				owed.set(charge.debtId, (owed.get(charge.debtId) ?? 0) + charge.amountMinor);
			}
			for (const debt of state) {
				if (!isDue(debt, day)) continue;
				const left = owed.get(debt.id) ?? 0;
				const first = day.slice(0, 7) === thisMonth ? firstDue.get(debt.id)?.leftMinor : undefined;
				const pay = Math.min(first ?? debt.minimumMinor, left);
				running -= pay;
				owed.set(debt.id, left - pay);
			}
			lowest = Math.min(lowest, running);
		}
		return lowest;
	};

	const months = new Map<string, PlanMonth>();
	const monthOf = (date: string) => {
		const key = date.slice(0, 7);
		let month = months.get(key);
		if (!month) {
			month = {
				month: key,
				minimumMinor: 0,
				extraMinor: 0,
				interestMinor: 0,
				paidOff: [],
				owedMinor: 0
			};
			months.set(key, month);
		}
		return month;
	};
	const payments: PlanPayment[] = [];
	const settle = (debt: (typeof state)[number], date: string) => {
		if (debt.owed <= 0 && debt.payoffOn === null) {
			debt.payoffOn = date;
			monthOf(date).paidOff.push(debt.id);
		}
	};

	let balance = input.startMinor;
	let lowest = { date: today, balanceMinor: Number.POSITIVE_INFINITY };
	let last = today;
	for (let offset = 0; offset <= days; offset++) {
		const date = addDays(today, offset);
		last = date;
		const month = monthOf(date);
		balance += cash.get(date) ?? 0;
		for (const charge of charges.get(date) ?? []) {
			// A card still in use after it's paid off: its minimum covers the new charges.
			const debt = state.find((d) => d.id === charge.debtId);
			if (debt) debt.owed += charge.amountMinor;
		}
		// Due today: a month of interest, then the minimum.
		for (const debt of state) {
			if (debt.owed <= 0 || !isDue(debt, date)) continue;
			const firstMonth = date.slice(0, 7) === thisMonth;
			if (!firstMonth && debt.monthlyRate > 0) {
				const interest = Math.round(debt.owed * debt.monthlyRate);
				debt.owed += interest;
				debt.interest += interest;
				month.interestMinor += interest;
			}
			const minimum = firstMonth ? (firstDue.get(debt.id)?.leftMinor ?? 0) : debt.minimumMinor;
			const pay = Math.min(minimum, debt.owed);
			if (pay > 0) {
				balance -= pay;
				debt.owed -= pay;
				month.minimumMinor += pay;
				payments.push({ date, debtId: debt.id, amountMinor: pay, extra: false });
			}
			settle(debt, date);
		}
		// Money came in (or it's today): what's left above the cushion goes to the debts.
		if (offset === 0 || income.has(date)) {
			let free = Math.min(balance, lowestAhead(date, balance)) - cushionMinor;
			for (const debt of state) {
				if (free <= 0) break;
				if (debt.owed <= 0 || !debt.prepayable) continue;
				const pay = Math.min(free, debt.owed);
				balance -= pay;
				debt.owed -= pay;
				free -= pay;
				month.extraMinor += pay;
				payments.push({ date, debtId: debt.id, amountMinor: pay, extra: true });
				settle(debt, date);
			}
		}
		if (balance < lowest.balanceMinor) lowest = { date, balanceMinor: balance };
		month.owedMinor = state.reduce((sum, d) => sum + d.owed, 0);
		if (state.every((d) => d.owed <= 0)) break;
	}

	const allPaid = state.every((d) => d.owed <= 0);
	return {
		debts: state.map((d) => ({ id: d.id, payoffOn: d.payoffOn, interestMinor: d.interest })),
		months: [...months.values()],
		payments,
		debtFreeOn: allPaid
			? state
					.map((d) => d.payoffOn ?? last)
					.sort()
					.at(-1)!
			: null,
		interestMinor: state.reduce((sum, d) => sum + d.interest, 0),
		lowest
	};
}
