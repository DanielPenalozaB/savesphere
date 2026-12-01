import { z } from 'zod';
import { currencyCode, id, isoDateTime, positiveAmountMinor } from './common.js';

export const payslipLineKind = z.enum(['earning', 'deduction']);
export type PayslipLineKind = z.infer<typeof payslipLineKind>;

/** One line: an earning (what the employer paid) or a deduction (what it withheld). */
export const payslipLineSchema = z.object({
	kind: payslipLineKind,
	label: z.string().trim().min(1).max(80),
	amountMinor: positiveAmountMinor
});
export type PayslipLine = z.infer<typeof payslipLineSchema>;

/** The month a payslip pays, "2026-11". */
const period = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Use YYYY-MM');

/**
 * Sets the payslip ("desprendible") of an income movement, replacing any previous one. In the
 * currency of the account the money arrived in.
 */
export const putPayslipSchema = z.object({
	employer: z.string().trim().max(80).nullish(),
	period,
	lines: z
		.array(payslipLineSchema)
		.min(1)
		.max(50)
		.refine((lines) => lines.some((line) => line.kind === 'earning'), {
			message: 'A payslip needs at least one earning'
		})
});
export type PutPayslipInput = z.infer<typeof putPayslipSchema>;

export const payslipSchema = z.object({
	transactionId: id,
	employer: z.string().nullable(),
	period,
	currency: currencyCode,
	/** Earnings first, then deductions, each in the order they were given. */
	lines: z.array(payslipLineSchema),
	earningsMinor: z.number().int(),
	deductionsMinor: z.number().int(),
	/** Earnings minus deductions: what should have arrived. */
	netMinor: z.number().int(),
	/** What the movement says did arrive. */
	depositMinor: z.number().int(),
	/** netMinor − depositMinor: 0 when it matches. */
	differenceMinor: z.number().int(),
	updatedAt: isoDateTime
});
export type Payslip = z.infer<typeof payslipSchema>;

/** Only the newest payslip of an income in this category (to copy it onto a similar one). */
export const latestPayslipQuerySchema = z.object({ categoryId: id.optional() });
export type LatestPayslipQuery = z.infer<typeof latestPayslipQuerySchema>;

export const payslipYearQuerySchema = z.object({
	year: z.coerce.number().int().min(2000).max(2100)
});
export type PayslipYearQuery = z.infer<typeof payslipYearQuerySchema>;

/** A year of payslips added up, per currency: totals and each concept (largest first). */
export const payslipYearSchema = z.object({
	year: z.number().int(),
	totals: z.array(
		z.object({
			currency: currencyCode,
			count: z.number().int(),
			earningsMinor: z.number().int(),
			deductionsMinor: z.number().int(),
			netMinor: z.number().int(),
			concepts: z.array(payslipLineSchema)
		})
	)
});
export type PayslipYear = z.infer<typeof payslipYearSchema>;
