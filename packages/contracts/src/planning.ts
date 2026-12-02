import { z } from 'zod';
import { currencyCode, id } from './common.js';

const isoDate = z.iso.date();

export const projectionQuerySchema = z.object({
	/** The user's today. Defaults to today in UTC. */
	today: isoDate.optional(),
	/** How many days ahead. */
	days: z.coerce.number().int().min(7).max(120).default(60),
	/** Also take out card and loan minimums and the budget's day-to-day spending ("1"). */
	commitments: z.stringbool().default(false)
});
export type ProjectionQuery = z.infer<typeof projectionQuerySchema>;

export const cashFlowEventSchema = z.object({
	/** The recurring item, or the recorded transaction in `history`. */
	id,
	/** Empty for a recorded movement with no description or category. */
	label: z.string(),
	/** Signed: + income, − expense. */
	amountMinor: z.number().int()
});
export type CashFlowEventDto = z.infer<typeof cashFlowEventSchema>;

/**
 * Available money day by day: the balance of the accounts the user has (not cards or loans) in
 * the base currency, moved by recurring income and expenses paid into or from them. Recurring
 * dates already due but not recorded leave on the first day.
 */
const cashFlowPointSchema = z.object({
	date: isoDate,
	/** Balance at the end of the day. */
	balanceMinor: z.number().int(),
	events: z.array(cashFlowEventSchema)
});

export const projectionSchema = z.object({
	currency: currencyCode,
	today: isoDate,
	startMinor: z.number().int(),
	/** The minimum to keep: the user's own, or 10% of the monthly fixed expenses. */
	cushionMinor: z.number().int(),
	cushionIsDefault: z.boolean(),
	/** Recurring items in the base currency, per month, whatever account pays them. */
	monthlyIncomeMinor: z.number().int(),
	monthlyExpensesMinor: z.number().int(),
	points: z.array(cashFlowPointSchema),
	/**
	 * The last day recurring income fell on (in the last 92 days), or null. `history` is what
	 * actually happened from then to yesterday: recorded movements of the same accounts, so the
	 * chart can show the whole pay cycle.
	 */
	lastPayday: isoDate.nullable(),
	history: z.array(cashFlowPointSchema),
	lowest: z.object({ date: isoDate, balanceMinor: z.number().int() }),
	/** Expenses charged to a card or loan: they move its debt, not the money available. */
	onDebtCount: z.number().int().min(0),
	/**
	 * With `commitments`: the events it added. Debt minimums come as the card's or loan's id on its
	 * due day; the budget's day-to-day spending as `budgetId`, spread over the days of each month.
	 */
	commitments: z
		.object({
			debtIds: z.array(id),
			budgetId: id.nullable(),
			/** Cards and loans with debt but no saved minimum or due day: not counted. */
			missing: z.array(z.string())
		})
		.nullable()
});
export type Projection = z.infer<typeof projectionSchema>;

export const purchaseVerdict = z.enum(['affordable', 'wait', 'not_recommended']);
export type PurchaseVerdict = z.infer<typeof purchaseVerdict>;

/** "Can I afford it?": a purchase to try on the projection. Nothing is saved. */
export const simulatePurchaseSchema = z.object({
	/** The user's today. Defaults to today in UTC. */
	today: isoDate.optional(),
	itemName: z.string().trim().min(1).max(80),
	priceMinor: z.number().int().positive(),
	/** The account it's paid from (a card: paid on the next paydays). Base currency only. */
	accountId: id,
	/** The day it would be bought: today or later. */
	on: isoDate,
	/** 1 = one payment; more = equal payments without interest on the next paydays. */
	installments: z.number().int().min(1).max(24).default(1),
	/**
	 * Interest on several payments, E.A. in ppm (28.01 % = 280100). Defaults to the card's rate
	 * from its terms (0 for other accounts); 0 for an interest-free promotion.
	 */
	annualRatePpm: z.number().int().min(0).max(10_000_000).optional(),
	/** On the projection with card minimums and the budget's spending, as the chart can show. */
	commitments: z.boolean().default(false)
});
export type SimulatePurchaseInput = z.infer<typeof simulatePurchaseSchema>;

export const purchaseSimulationSchema = z.object({
	currency: currencyCode,
	today: isoDate,
	cushionMinor: z.number().int(),
	onCredit: z.boolean(),
	/**
	 * Rules, no AI: `affordable` when the money available stays above the cushion from the first
	 * payment on; `wait` when a later day in the next 60 works (`recommendedOn`); otherwise
	 * `not_recommended`.
	 */
	verdict: purchaseVerdict,
	recommendedOn: isoDate.nullable(),
	/** The fewest payments (up to 6) that would make it fit on the chosen day, when it doesn't. */
	alternativeInstallments: z.number().int().nullable(),
	/** The rate used for the payments (0: no interest). */
	annualRatePpm: z.number().int(),
	payments: z.array(
		z.object({
			date: isoDate,
			/** Interest included. */
			amountMinor: z.number().int(),
			interestMinor: z.number().int()
		})
	),
	/** All the interest the payments add. */
	interestMinor: z.number().int(),
	/** The projection with the purchase. */
	points: z.array(cashFlowPointSchema),
	lowest: z.object({ date: isoDate, balanceMinor: z.number().int() })
});
export type PurchaseSimulation = z.infer<typeof purchaseSimulationSchema>;

export const monthPlanQuerySchema = z.object({
	/** The user's today. Defaults to today in UTC. */
	today: isoDate.optional(),
	/** "2026-12". Defaults to the month of `today`. */
	month: z
		.string()
		.regex(/^\d{4}-(0[1-9]|1[0-2])$/)
		.optional()
});
export type MonthPlanQuery = z.infer<typeof monthPlanQuerySchema>;

const monthPlanLineSchema = z.object({
	/** The recurring item. */
	id,
	label: z.string(),
	categoryId: id,
	/** All its dates in the month together. */
	amountMinor: z.number().int(),
	dates: z.array(isoDate)
});

/**
 * Where a month's money goes, in the base currency: recurring income, minus fixed (recurring)
 * expenses whatever account pays them, minus the minimum payments of cards and loans, is what's
 * free. The budget's monthly envelopes take what they need beyond the fixed expenses already in
 * them; the rest is unassigned. Recurring items only: one-off income isn't counted.
 */
export const monthPlanSchema = z.object({
	currency: currencyCode,
	month: z.string(),
	today: isoDate,
	income: z.array(monthPlanLineSchema),
	incomeMinor: z.number().int(),
	fixed: z.array(monthPlanLineSchema),
	fixedMinor: z.number().int(),
	debts: z.array(
		z.object({
			/** The card or loan account. */
			id,
			label: z.string(),
			kind: z.enum(['credit_card', 'loan']),
			/** What's owed today: positive. */
			owedMinor: z.number().int(),
			/** The saved minimum payment, or null when it isn't saved. */
			minimumMinor: z.number().int().nullable(),
			/** What this month counts: the minimum, capped at what's owed. */
			paymentMinor: z.number().int().nullable(),
			dueDay: z.number().int().nullable()
		})
	),
	debtMinor: z.number().int(),
	freeMinor: z.number().int(),
	/** Monthly budgets active in the month, by name (their envelopes are added together). */
	budgets: z.array(z.string()),
	envelopes: z.array(
		z.object({
			categoryId: id,
			/** After moves between envelopes that month. */
			limitMinor: z.number().int(),
			fixedMinor: z.number().int(),
			extraMinor: z.number().int()
		})
	),
	budgetedMinor: z.number().int(),
	unassignedMinor: z.number().int()
});
export type MonthPlan = z.infer<typeof monthPlanSchema>;
