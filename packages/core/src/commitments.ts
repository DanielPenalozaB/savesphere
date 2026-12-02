import { addDays, type DatedCashFlowEvent } from './cash-flow.js';
import { monthBounds, shiftMonth } from './month-plan.js';
import { occurrences, type Schedule } from './recurrence.js';

/**
 * Money the projection leaves out by default, as dated outflows: the minimum payments of cards and
 * loans on their due days, and the budget's day-to-day spending spread over the days of each
 * month. Amounts come out negative, ready for `projectCashFlow`'s `extra`.
 */

export interface CommitmentDebt {
	/** The card or loan account. */
	id: string;
	label: string;
	/** What's owed today: positive. */
	owedMinor: number;
	minimumMinor: number;
	/** 1–31: a short month uses its last day. */
	dueDay: number;
	/** Money paid into it (transfers in), by day: counts against the due date it falls before. */
	payments: readonly { date: string; amountMinor: number }[];
}

export interface CommitmentFlow {
	categoryId: string;
	/** Positive, per occurrence. */
	amountMinor: number;
	schedule: Schedule;
	/** Dates already recorded or skipped ahead of time. */
	except?: readonly string[];
}

export interface CommitmentBudget {
	/** For the events' id. */
	id: string;
	label: string;
	/** Each envelope's limit, by month ("2026-12"); a month left out has no budget. */
	limits: (month: string) => readonly { categoryId: string; limitMinor: number }[];
	/** Spent so far this month per category (positive), fixed expenses already recorded included. */
	spentThisMonth: ReadonlyMap<string, number>;
	/** Recurring expenses: they're in the envelopes, but the projection already has them. */
	fixed: readonly CommitmentFlow[];
}

const daysInMonth = (month: string) => {
	const [year, index] = month.split('-').map(Number) as [number, number];
	return new Date(Date.UTC(year, index, 0)).getUTCDate();
};

/** The due date of `month` for `dueDay`, on the month's last day when it's shorter. */
export function dueDate(month: string, dueDay: number): string {
	const day = Math.min(dueDay, daysInMonth(month));
	return `${month}-${String(day).padStart(2, '0')}`;
}

/** `total` over `count` days as whole minor units, the remainder on the first days. */
function spread(total: number, count: number): number[] {
	if (count <= 0 || total <= 0) return [];
	const base = Math.floor(total / count);
	const rest = total - base * count;
	return Array.from({ length: count }, (_, index) => base + (index < rest ? 1 : 0));
}

/**
 * Each debt's minimum on its due days from this month to the horizon (`today` + `days`): what was
 * paid into it since the due date before counts against it, and one not paid in time leaves
 * today. Never more than what's still owed.
 */
export function debtPayments(
	debts: readonly CommitmentDebt[],
	today: string,
	days: number
): DatedCashFlowEvent[] {
	const end = addDays(today, days);
	const events: DatedCashFlowEvent[] = [];
	for (const debt of debts) {
		let owed = debt.owedMinor;
		for (let month = today.slice(0, 7); ; month = shiftMonth(month, 1)) {
			const due = dueDate(month, debt.dueDay);
			if (due > end || owed <= 0) break;
			const previous = dueDate(shiftMonth(month, -1), debt.dueDay);
			// A due date already past counts what was paid late too (up to today).
			const until = due < today ? today : due;
			const paid = debt.payments
				.filter((p) => p.date > previous && p.date <= until)
				.reduce((sum, p) => sum + p.amountMinor, 0);
			const left = Math.max(0, Math.min(debt.minimumMinor, owed) - paid);
			if (left === 0) continue;
			events.push({
				id: debt.id,
				label: debt.label,
				date: due < today ? today : due,
				amountMinor: -left
			});
			owed -= left;
		}
	}
	return events;
}

/**
 * The budget's day-to-day spending: in each envelope, its limit minus what's already spent and
 * minus the fixed expenses still to come (the projection has those). This month's rest spreads
 * from today to the month's end; later months spread over all their days.
 */
export function budgetSpending(
	budget: CommitmentBudget,
	today: string,
	days: number
): DatedCashFlowEvent[] {
	const end = addDays(today, days);
	const thisMonth = today.slice(0, 7);
	const events: DatedCashFlowEvent[] = [];
	for (let month = thisMonth; `${month}-01` <= end; month = shiftMonth(month, 1)) {
		const limits = budget.limits(month);
		if (limits.length === 0) continue;
		const { from, to } = monthBounds(month);
		const current = month === thisMonth;
		const start = current ? today : from;
		const fixedBy = new Map<string, number>();
		for (const flow of budget.fixed) {
			const dates = occurrences(flow.schedule, start, to).filter(
				(date) => !flow.except?.includes(date)
			);
			fixedBy.set(
				flow.categoryId,
				(fixedBy.get(flow.categoryId) ?? 0) + flow.amountMinor * dates.length
			);
		}
		const total = limits.reduce((sum, { categoryId, limitMinor }) => {
			const spent = current ? (budget.spentThisMonth.get(categoryId) ?? 0) : 0;
			return sum + Math.max(0, limitMinor - spent - (fixedBy.get(categoryId) ?? 0));
		}, 0);

		const count = current ? daysInMonth(month) - Number(today.slice(8)) + 1 : daysInMonth(month);
		spread(total, count).forEach((amount, index) => {
			const date = addDays(start, index);
			if (date <= end && amount > 0) {
				events.push({ id: budget.id, label: budget.label, date, amountMinor: -amount });
			}
		});
	}
	return events;
}
