import { occurrences, type Schedule } from './recurrence.js';

/**
 * Where a month's money goes: recurring income, minus fixed (recurring) expenses, minus the
 * minimum payments of cards and loans, is what's free to spend. The budget's envelopes then take
 * what they need beyond the fixed expenses already in them; the rest is unassigned.
 */

export interface MonthPlanFlow {
	id: string;
	label: string;
	categoryId: string;
	/** Positive, per occurrence. */
	amountMinor: number;
	schedule: Schedule;
}

export interface MonthPlanDebt {
	id: string;
	label: string;
	/** What's owed: positive. */
	owedMinor: number;
	/** The minimum payment saved for it, or null when it isn't saved. */
	minimumMinor: number | null;
	dueDay: number | null;
}

export interface MonthPlanLine {
	id: string;
	label: string;
	categoryId: string;
	/** All its dates in the month together. */
	amountMinor: number;
	dates: string[];
}

export interface MonthPlanEnvelope {
	categoryId: string;
	limitMinor: number;
	/** Fixed expenses of the month in its category. */
	fixedMinor: number;
	/** What it needs beyond them (0 when they already fill it). */
	extraMinor: number;
}

export interface MonthPlan {
	month: string;
	income: MonthPlanLine[];
	incomeMinor: number;
	fixed: MonthPlanLine[];
	fixedMinor: number;
	/** Debts with something owed: the payment is the minimum, capped at what's owed. */
	debts: (MonthPlanDebt & { paymentMinor: number | null })[];
	debtMinor: number;
	/** Income − fixed − debt payments. */
	freeMinor: number;
	envelopes: MonthPlanEnvelope[];
	/** What the envelopes take beyond the fixed expenses. */
	budgetedMinor: number;
	/** Free − budgeted: negative when the budget assigns more than there is. */
	unassignedMinor: number;
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The first day of `month` ("2026-12") and of the month after it. */
export function monthBounds(month: string): { from: string; to: string } {
	const match = MONTH.exec(month);
	if (!match) throw new RangeError(`Invalid month: ${month}`);
	const year = Number(match[1]);
	const index = Number(match[2]);
	const next = index === 12 ? `${year + 1}-01` : `${year}-${String(index + 1).padStart(2, '0')}`;
	return { from: `${month}-01`, to: `${next}-01` };
}

/** The month `count` months after `month` (negative: before). */
export function shiftMonth(month: string, count: number): string {
	monthBounds(month);
	const [year, index] = month.split('-').map(Number) as [number, number];
	const total = year * 12 + (index - 1) + count;
	return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

const sum = (values: readonly number[]) =>
	Number(values.reduce((total, value) => total + BigInt(value), 0n));

function lines(flows: readonly MonthPlanFlow[], from: string, to: string): MonthPlanLine[] {
	return flows
		.map((flow) => {
			const dates = occurrences(flow.schedule, from, to);
			return {
				id: flow.id,
				label: flow.label,
				categoryId: flow.categoryId,
				amountMinor: Number(BigInt(flow.amountMinor) * BigInt(dates.length)),
				dates
			};
		})
		.filter((line) => line.dates.length > 0)
		.sort((a, b) => b.amountMinor - a.amountMinor || a.label.localeCompare(b.label));
}

export function monthPlan(input: {
	month: string;
	income: readonly MonthPlanFlow[];
	expenses: readonly MonthPlanFlow[];
	debts: readonly MonthPlanDebt[];
	/** Each envelope's limit for the month (after moves between envelopes). */
	envelopes: readonly { categoryId: string; limitMinor: number }[];
}): MonthPlan {
	const { from, to } = monthBounds(input.month);
	const income = lines(input.income, from, to);
	const fixed = lines(input.expenses, from, to);
	const debts = input.debts
		.filter((debt) => debt.owedMinor > 0)
		.map((debt) => ({
			...debt,
			paymentMinor: debt.minimumMinor === null ? null : Math.min(debt.minimumMinor, debt.owedMinor)
		}))
		.sort((a, b) => (b.paymentMinor ?? -1) - (a.paymentMinor ?? -1));

	const incomeMinor = sum(income.map((line) => line.amountMinor));
	const fixedMinor = sum(fixed.map((line) => line.amountMinor));
	const debtMinor = sum(debts.map((debt) => debt.paymentMinor ?? 0));
	const freeMinor = incomeMinor - fixedMinor - debtMinor;

	const fixedBy = new Map<string, number>();
	for (const line of fixed) {
		fixedBy.set(line.categoryId, (fixedBy.get(line.categoryId) ?? 0) + line.amountMinor);
	}
	const envelopes = input.envelopes
		.map(({ categoryId, limitMinor }) => {
			const fixedMinor = fixedBy.get(categoryId) ?? 0;
			return {
				categoryId,
				limitMinor,
				fixedMinor,
				extraMinor: Math.max(0, limitMinor - fixedMinor)
			};
		})
		.sort((a, b) => b.extraMinor - a.extraMinor || b.limitMinor - a.limitMinor);
	const budgetedMinor = sum(envelopes.map((envelope) => envelope.extraMinor));

	return {
		month: input.month,
		income,
		incomeMinor,
		fixed,
		fixedMinor,
		debts,
		debtMinor,
		freeMinor,
		envelopes,
		budgetedMinor,
		unassignedMinor: freeMinor - budgetedMinor
	};
}
