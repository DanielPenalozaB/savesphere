import { z } from 'zod';
import { currencyCode, id, isoDateTime, positiveAmountMinor } from './common.js';

/** Calendar date, e.g. "2026-12-20". */
const isoDate = z.iso.date();
const interval = z.number().int().min(1).max(99).default(1);
const dayOfMonth = z.number().int().min(1).max(31);

const weekday = z.number().int().min(0).max(6);

/**
 * How often an item repeats. Monthly items fall on a day of the month or on a weekday by its
 * position ("last Friday"). A day that doesn't exist in a month (31 in April) falls on the
 * month's last day.
 */
export const cadenceSchema = z.union([
	z.object({
		frequency: z.literal('weekly'),
		interval,
		/** 0 = Sunday … 6 = Saturday. */
		weekday
	}),
	z.object({ frequency: z.literal('monthly'), interval, dayOfMonth }),
	z.object({
		frequency: z.literal('monthly'),
		interval,
		/** 0 = Sunday … 6 = Saturday. */
		weekday,
		/** Which one in the month: 1–4, or -1 for the last (a salary on the last Friday). */
		weekOfMonth: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(-1)])
	}),
	z.object({
		frequency: z.literal('yearly'),
		interval,
		dayOfMonth,
		/** e.g. [6, 12] for a bonus paid in June and December. */
		months: z.array(z.number().int().min(1).max(12)).min(1).max(12)
	})
]);
export type CadenceInput = z.infer<typeof cadenceSchema>;

export const recurringKind = z.enum(['expense', 'income']);
export type RecurringKind = z.infer<typeof recurringKind>;

const datesInOrder = (value: { startsOn?: string; endsOn?: string | null }) =>
	!value.startsOn || !value.endsOn || value.endsOn >= value.startsOn;

/**
 * A fixed income or expense that repeats: salary, rent, a bonus twice a year, or a
 * subscription. Amounts are in the account's currency. An expense in the built-in
 * "Subscriptions" category is a subscription.
 */
export const createRecurringSchema = z
	.object({
		kind: recurringKind,
		description: z.string().trim().min(1).max(80),
		amountMinor: positiveAmountMinor,
		accountId: id,
		categoryId: id,
		cadence: cadenceSchema,
		startsOn: isoDate,
		/** Last possible date, e.g. when diapers stop. */
		endsOn: isoDate.optional(),
		websiteUrl: z.url().max(300).optional(),
		/** Record it on its date without asking (from today on); otherwise it waits in "Pending". */
		autoPost: z.boolean().default(false)
	})
	.refine(datesInOrder, { message: 'endsOn must not be before startsOn', path: ['endsOn'] });
export type CreateRecurringInput = z.infer<typeof createRecurringSchema>;

export const updateRecurringSchema = z
	.object({
		description: z.string().trim().min(1).max(80),
		amountMinor: positiveAmountMinor,
		accountId: id,
		categoryId: id,
		cadence: cadenceSchema,
		startsOn: isoDate,
		endsOn: isoDate.nullable(),
		websiteUrl: z.url().max(300).nullable(),
		/** A paused item is left out of totals and projections until resumed. */
		paused: z.boolean(),
		autoPost: z.boolean()
	})
	.partial()
	.refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' })
	.refine(datesInOrder, { message: 'endsOn must not be before startsOn', path: ['endsOn'] });
export type UpdateRecurringInput = z.infer<typeof updateRecurringSchema>;

export const listRecurringQuerySchema = z.object({
	/** The user's today, for the next dates. Defaults to today in UTC. */
	today: isoDate.optional()
});
export type ListRecurringQuery = z.infer<typeof listRecurringQuerySchema>;

export const recurringItemSchema = z.object({
	id,
	kind: recurringKind,
	description: z.string(),
	amountMinor: z.number().int(),
	currency: currencyCode,
	accountId: id,
	categoryId: id,
	cadence: cadenceSchema,
	startsOn: isoDate,
	endsOn: isoDate.nullable(),
	paused: z.boolean(),
	/** Recorded on its date by the scheduler, from `autoPostFrom` on. */
	autoPost: z.boolean(),
	autoPostFrom: isoDate.nullable(),
	/** In the built-in "Subscriptions" category. */
	isSubscription: z.boolean(),
	websiteUrl: z.string().nullable(),
	/** Next date it's due from `today`; null once it has ended. */
	nextOn: isoDate.nullable(),
	/** Dates from today on already recorded or skipped (paid early): not upcoming anymore. */
	handledAhead: z.array(isoDate),
	/** Average cost or income per month, whatever the cadence. */
	monthlyEquivalentMinor: z.number().int(),
	createdAt: isoDateTime
});
export type RecurringItem = z.infer<typeof recurringItemSchema>;

export const dueRecurringQuerySchema = z.object({
	/** The user's today: dates up to it are due. Defaults to today in UTC. */
	today: isoDate.optional(),
	/** Also list the dates of the next days, to record one early (a salary paid ahead). */
	ahead: z.coerce.number().int().min(0).max(31).default(0)
});
export type DueRecurringQuery = z.infer<typeof dueRecurringQuerySchema>;

/**
 * A date a recurring item fell on that hasn't been recorded or skipped yet. Only dates since the
 * item was created (and at most 90 days back) are listed: older ones were recorded by hand.
 */
export const dueRecurringSchema = z.object({
	recurringId: id,
	dueOn: isoDate,
	kind: recurringKind,
	description: z.string(),
	amountMinor: z.number().int(),
	currency: currencyCode,
	accountId: id,
	categoryId: id,
	isSubscription: z.boolean()
});
export type DueRecurring = z.infer<typeof dueRecurringSchema>;

/**
 * Deals with one due date: `post` records it as a movement (amount and account can differ from
 * the item's, e.g. a utility bill), `skip` drops it (a month that wasn't paid).
 */
export const handleOccurrenceSchema = z.discriminatedUnion('action', [
	z.object({
		action: z.literal('post'),
		dueOn: isoDate,
		amountMinor: positiveAmountMinor.optional(),
		accountId: id.optional(),
		/** When it was actually paid; defaults to noon UTC on the due date. */
		occurredAt: isoDateTime.optional()
	}),
	z.object({ action: z.literal('skip'), dueOn: isoDate })
]);
export type HandleOccurrenceInput = z.infer<typeof handleOccurrenceSchema>;

export const occurrenceSchema = z.object({
	recurringId: id,
	dueOn: isoDate,
	status: z.enum(['posted', 'skipped']),
	/** The movement recorded for it, when posted. */
	transactionId: id.nullable()
});
export type Occurrence = z.infer<typeof occurrenceSchema>;

export const recentAutomaticQuerySchema = z.object({
	/** Records made on or after this date. */
	since: isoDate
});
export type RecentAutomaticQuery = z.infer<typeof recentAutomaticQuerySchema>;

/** A due date the scheduler recorded on its own, for the "recorded automatically" note. */
export const automaticRecordSchema = dueRecurringSchema.extend({
	transactionId: id,
	recordedAt: isoDateTime
});
export type AutomaticRecord = z.infer<typeof automaticRecordSchema>;
