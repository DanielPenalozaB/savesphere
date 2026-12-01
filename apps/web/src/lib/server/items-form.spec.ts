import { describe, expect, it } from 'vitest';
import { lineTotal } from '#lib/items.ts';
import { readItemsForm, toItemsInput } from './items-form.ts';

const ctx = { currency: 'COP', locale: 'es-CO' };

describe('items form', () => {
	it('reads rows in order, skipping empty ones', () => {
		const data = new FormData();
		const entries: [string, string][] = [
			['item_label', 'Arroz 5 kg'],
			['item_quantity', '2'],
			['item_amount', '37.800'],
			['item_label', ''],
			['item_quantity', ''],
			['item_amount', ''],
			['item_label', 'Detergente'],
			['item_quantity', ''],
			['item_amount', '32.500']
		];
		for (const [key, value] of entries) data.append(key, value);
		const lines = readItemsForm(data);
		expect(lines).toEqual([
			{ label: 'Arroz 5 kg', quantity: '2', amount: '37.800' },
			{ label: 'Detergente', quantity: '', amount: '32.500' }
		]);
		expect(toItemsInput(lines, ctx)).toEqual({
			input: {
				items: [
					{ label: 'Arroz 5 kg', quantity: 2, unitPriceMinor: 3_780_000 },
					{ label: 'Detergente', quantity: 1, unitPriceMinor: 3_250_000 }
				]
			}
		});
	});

	it('needs a name and an amount on each row, and a whole quantity', () => {
		const line = { label: 'Pan', quantity: '', amount: '5.000' };
		expect(toItemsInput([], ctx)).toEqual({ error: 'items' });
		expect(toItemsInput([{ ...line, label: '' }], ctx)).toEqual({ error: 'items' });
		expect(toItemsInput([{ ...line, amount: 'x' }], ctx)).toEqual({ error: 'items' });
		expect(toItemsInput([{ ...line, quantity: '1.5' }], ctx)).toEqual({ error: 'items' });
	});
});

describe('lineTotal', () => {
	it('is quantity × unit price, one when no quantity', () => {
		const line = { label: 'Pañal', quantity: '4', amount: '96.500' };
		expect(lineTotal(line, 'COP', 'es-CO')).toBe(38_600_000);
		expect(lineTotal({ ...line, quantity: '' }, 'COP', 'es-CO')).toBe(9_650_000);
		expect(lineTotal({ ...line, quantity: 'dos' }, 'COP', 'es-CO')).toBe(0);
	});
});
