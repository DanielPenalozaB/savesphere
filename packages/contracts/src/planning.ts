import { z } from 'zod';
import { currencyCode, id } from './common.js';

const isoDate = z.iso.date();

export const projectionQuerySchema = z.object({
	/** The user's today. Defaults to today in UTC. */
	today: isoDate.optional(),
	/** How many days ahead. */
	days: z.coerce.number().int().min(7).max(120).default(60)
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
	onDebtCount: z.number().int().min(0)
});
export type Projection = z.infer<typeof projectionSchema>;
