import { z } from 'zod';
import { currencyCode, id } from './common.js';

const isoDate = z.iso.date();

export const debtPlanQuerySchema = z.object({
	/** The user's today. Defaults to today in UTC. */
	today: isoDate.optional()
});
export type DebtPlanQuery = z.infer<typeof debtPlanQuerySchema>;

/** The plan's order: the cards and loans in it, first the one extra money goes to first. */
export const reorderDebtsSchema = z.object({
	order: z
		.array(id)
		.min(1)
		.refine((ids) => new Set(ids).size === ids.length, 'Each debt once')
});
export type ReorderDebtsInput = z.infer<typeof reorderDebtsSchema>;

/** This month's payment was made outside the app (true), or that's taken back (false). */
export const coverDebtSchema = z.object({ covered: z.boolean() });
export type CoverDebtInput = z.infer<typeof coverDebtSchema>;

export const planDebtSchema = z.object({
	/** The card or loan account. */
	id,
	name: z.string(),
	kind: z.enum(['credit_card', 'loan']),
	institution: z.string().nullable(),
	/** 0 first. */
	position: z.number().int(),
	/** What's owed today (0 when paid off). */
	owedMinor: z.number().int(),
	/** What it owed when it joined the plan, and since when. */
	startMinor: z.number().int(),
	startedOn: isoDate,
	/** The last due date paid outside the app: the plan doesn't ask for it again. */
	coveredThrough: isoDate.nullable(),
	/** Start − owed (never below 0) and its share of the start, 0–100. */
	paidMinor: z.number().int(),
	progressPct: z.number().int().min(0).max(100),
	annualRatePpm: z.number().int().nullable(),
	/** The minimum or agreed monthly payment; null when there's none. */
	minimumMinor: z.number().int().nullable(),
	dueDay: z.number().int().nullable(),
	prepayable: z.boolean(),
	/** The day its balance reached 0; null while it still owes. */
	paidOffOn: isoDate.nullable(),
	/** When the plan pays it off; null when it doesn't within the horizon. */
	projectedPayoffOn: isoDate.nullable(),
	/** Interest the plan expects it to charge from now on. */
	interestMinor: z.number().int(),
	/** Recurring expenses still charged to it: they keep it in use after it's paid off. */
	charges: z.array(z.object({ label: z.string(), amountMinor: z.number().int() }))
});
export type PlanDebtDto = z.infer<typeof planDebtSchema>;

/**
 * Getting out of debt: every card and loan in the plan with its progress, and a projection that
 * pays minimums on their due days and, whenever money comes in, what stays above the cushion for
 * the next two months to the debts in order. Calculations from the user's data, not advice.
 */
export const debtPlanSchema = z.object({
	currency: currencyCode,
	today: isoDate,
	cushionMinor: z.number().int(),
	totalOwedMinor: z.number().int(),
	totalStartMinor: z.number().int(),
	totalPaidMinor: z.number().int(),
	/** The monthly payments of the debts still owing. */
	monthlyMinimumMinor: z.number().int(),
	debtFreeOn: isoDate.nullable(),
	interestMinor: z.number().int(),
	debts: z.array(planDebtSchema),
	months: z.array(
		z.object({
			month: z.string(),
			minimumMinor: z.number().int(),
			extraMinor: z.number().int(),
			interestMinor: z.number().int(),
			paidOff: z.array(id),
			owedMinor: z.number().int()
		})
	),
	/** Every payment of the plan, by date: minimums on their due days and extra ones. */
	payments: z.array(
		z.object({ date: isoDate, debtId: id, amountMinor: z.number().int(), extra: z.boolean() })
	),
	/** Cards and loans with debt but no saved minimum and no rate: they only get extra money. */
	missingTerms: z.array(z.string())
});
export type DebtPlanDto = z.infer<typeof debtPlanSchema>;
