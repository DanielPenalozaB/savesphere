import { z } from 'zod';
import { currencyCode, id, positiveAmountMinor } from './common.js';

/** One line of what an expense bought: how many, at what unit price (the line is both). */
export const transactionItemSchema = z.object({
	label: z.string().trim().min(1).max(80),
	/** One when not given. */
	quantity: z.number().int().min(1).max(9999).default(1),
	unitPriceMinor: positiveAmountMinor
});
/** A line as a client sends it (the quantity may be left out). */
export type TransactionItem = z.input<typeof transactionItemSchema>;

/** Sets an expense's detail ("what did I buy?"), replacing any previous one. */
export const putTransactionItemsSchema = z.object({
	items: z.array(transactionItemSchema).min(1).max(200)
});
export type PutTransactionItemsInput = z.input<typeof putTransactionItemsSchema>;
/** After validation: every quantity set. */
export type PutTransactionItems = z.output<typeof putTransactionItemsSchema>;

export const transactionItemsSchema = z.object({
	transactionId: id,
	currency: currencyCode,
	items: z.array(
		z.object({
			label: z.string(),
			quantity: z.number().int(),
			unitPriceMinor: z.number().int(),
			/** quantity × unit price. */
			amountMinor: z.number().int()
		})
	),
	/** The lines added up. */
	itemsMinor: z.number().int(),
	/** What the movement says was paid. */
	totalMinor: z.number().int(),
	/** itemsMinor − totalMinor: 0 when the detail matches. */
	differenceMinor: z.number().int()
});
export type TransactionItems = z.infer<typeof transactionItemsSchema>;
