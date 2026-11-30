import { z } from 'zod';
import { amountMinor, currencyCode, id, isoDateTime, positiveAmountMinor } from './common.js';

export const accountKind = z.enum([
	'cash',
	'checking',
	'savings',
	'credit_card',
	'investment',
	'loan',
	'other'
]);
export type AccountKind = z.infer<typeof accountKind>;

export const createAccountSchema = z.object({
	name: z.string().trim().min(1).max(80),
	kind: accountKind,
	currency: currencyCode,
	includeInTotals: z.boolean().default(true),
	/** Colombia's 4x1000 (GMF) exemption. */
	gmfExempt: z.boolean().default(false),
	/** Optional opening balance, recorded as an adjustment transaction. */
	openingBalanceMinor: amountMinor.optional()
});
export type CreateAccountInput = z.infer<typeof createAccountSchema>;

export const updateAccountSchema = z
	.object({
		name: z.string().trim().min(1).max(80),
		/** Only while the account has no income, expense or transfer movements. */
		kind: accountKind,
		includeInTotals: z.boolean(),
		gmfExempt: z.boolean(),
		archived: z.boolean()
	})
	.partial();
export type UpdateAccountInput = z.infer<typeof updateAccountSchema>;

export const accountSchema = z.object({
	id,
	name: z.string(),
	kind: accountKind,
	currency: currencyCode,
	includeInTotals: z.boolean(),
	gmfExempt: z.boolean(),
	balanceMinor: amountMinor,
	archivedAt: isoDateTime.nullable(),
	createdAt: isoDateTime
});
export type Account = z.infer<typeof accountSchema>;

/** Cards and loans hold what the user owes, not money they have. */
export const isDebtKind = (kind: AccountKind): boolean => kind === 'credit_card' || kind === 'loan';

/** Calendar date, e.g. "2026-05-14". */
const isoDate = z.iso.date();
const dayOfMonth = z.number().int().min(1).max(31);

/**
 * A product's conditions. Every field is optional because each account kind uses a subset; a
 * PUT replaces the whole set, so omitted or null fields are cleared.
 */
export const accountTermsInputSchema = z.object({
	institution: z.string().trim().min(1).max(80).nullish(),
	/** Effective annual rate (E.A.) in ppm: 22.27 % = 222700. Charged on debts, earned on savings. */
	annualRatePpm: z.number().int().min(0).max(10_000_000).nullish(),
	creditLimitMinor: positiveAmountMinor.nullish(),
	cutoffDay: dayOfMonth.nullish(),
	paymentDueDay: dayOfMonth.nullish(),
	/** Minimum payment (cards) or fixed installment (loans). */
	minimumPaymentMinor: positiveAmountMinor.nullish(),
	originalPrincipalMinor: positiveAmountMinor.nullish(),
	termMonths: z.number().int().min(1).max(600).nullish(),
	disbursedOn: isoDate.nullish(),
	allowsPrepayment: z.boolean().nullish()
});
export type AccountTermsInput = z.infer<typeof accountTermsInputSchema>;

export const accountTermsSchema = z.object({
	accountId: id,
	institution: z.string().nullable(),
	annualRatePpm: z.number().int().nullable(),
	creditLimitMinor: z.number().int().nullable(),
	cutoffDay: z.number().int().nullable(),
	paymentDueDay: z.number().int().nullable(),
	minimumPaymentMinor: z.number().int().nullable(),
	originalPrincipalMinor: z.number().int().nullable(),
	termMonths: z.number().int().nullable(),
	disbursedOn: isoDate.nullable(),
	allowsPrepayment: z.boolean().nullable(),
	updatedAt: isoDateTime
});
export type AccountTerms = z.infer<typeof accountTermsSchema>;

export const chargeKind = z.enum(['fee', 'insurance', 'other']);
export type ChargeKind = z.infer<typeof chargeKind>;

/** A fee or insurance the product bills every month (e.g. a management fee). */
export const createAccountChargeSchema = z.object({
	name: z.string().trim().min(1).max(80),
	kind: chargeKind,
	monthlyMinor: positiveAmountMinor,
	mandatory: z.boolean().default(false)
});
export type CreateAccountChargeInput = z.infer<typeof createAccountChargeSchema>;

/** `cancelledOn` records the day the user stopped paying it; null re-activates the charge. */
export const updateAccountChargeSchema = z
	.object({
		name: z.string().trim().min(1).max(80),
		kind: chargeKind,
		monthlyMinor: positiveAmountMinor,
		mandatory: z.boolean(),
		cancelledOn: isoDate.nullable()
	})
	.partial()
	.refine((value) => Object.keys(value).length > 0, { message: 'Nothing to update' });
export type UpdateAccountChargeInput = z.infer<typeof updateAccountChargeSchema>;

export const accountChargeSchema = z.object({
	id,
	accountId: id,
	name: z.string(),
	kind: chargeKind,
	monthlyMinor: z.number().int(),
	mandatory: z.boolean(),
	cancelledOn: isoDate.nullable(),
	createdAt: isoDateTime
});
export type AccountCharge = z.infer<typeof accountChargeSchema>;
