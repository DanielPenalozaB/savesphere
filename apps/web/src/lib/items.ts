import { parseAmount } from '#lib/money.ts';

/** A line as typed, kept to show the form again after an error. */
export interface ItemFormLine {
	label: string;
	/** Empty: one. */
	quantity: string;
	/** The unit price. */
	amount: string;
}

/** What a line comes to: quantity × unit price (0 while it can't be read). */
export function lineTotal(line: ItemFormLine, currency: string, locale: string): number {
	const unit = parseAmount(line.amount, currency, locale) ?? 0;
	const quantity = line.quantity === '' ? 1 : Number(line.quantity);
	return Number.isInteger(quantity) && quantity > 0 ? unit * quantity : 0;
}
