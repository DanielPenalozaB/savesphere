import type { PutTransactionItemsInput, TransactionItem } from '@savesphere/contracts';
import type { ItemFormLine } from '#lib/items.ts';
import { parseAmount } from '#lib/money.ts';

export type { ItemFormLine } from '#lib/items.ts';

const text = (value: FormDataEntryValue | null | undefined) =>
	typeof value === 'string' ? value.trim() : '';

/** Reads `item_label` / `item_quantity` / `item_amount` rows in order, skipping empty ones. */
export function readItemsForm(data: FormData): ItemFormLine[] {
	const labels = data.getAll('item_label').map(text);
	const quantities = data.getAll('item_quantity');
	const amounts = data.getAll('item_amount');
	return labels
		.map((label, index) => ({
			label,
			quantity: text(quantities[index]),
			amount: text(amounts[index])
		}))
		.filter((line) => line.label !== '' || line.amount !== '');
}

/**
 * Validates the rows: each needs a name and a unit price above 0; the quantity, a whole number,
 * is one when left empty. Each line is quantity × unit price.
 */
export function toItemsInput(
	lines: ItemFormLine[],
	{ currency, locale }: { currency: string; locale: string }
): { input: PutTransactionItemsInput } | { error: 'items' } {
	const items: TransactionItem[] = [];
	for (const line of lines) {
		const unitPriceMinor = parseAmount(line.amount, currency, locale);
		const quantity = line.quantity === '' ? 1 : Number(line.quantity);
		if (!line.label || unitPriceMinor === null || unitPriceMinor <= 0) return { error: 'items' };
		if (!Number.isInteger(quantity) || quantity < 1 || quantity > 9999) return { error: 'items' };
		items.push({ label: line.label.slice(0, 80), quantity, unitPriceMinor });
	}
	if (items.length === 0) return { error: 'items' };
	return { input: { items } };
}
