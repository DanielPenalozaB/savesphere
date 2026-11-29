import { describe, expect, it } from 'vitest';
import { toAccountEdit, toAccountInput, toAdjustment } from './account-form.ts';

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
};

describe('toAccountInput', () => {
	it('parses the opening balance in the account currency and locale', () => {
		expect(
			toAccountInput(
				form({ name: ' Bancolombia ', kind: 'savings', currency: 'COP', opening: '1.500.000' }),
				'es-CO'
			)
		).toEqual({
			input: {
				name: 'Bancolombia',
				kind: 'savings',
				currency: 'COP',
				includeInTotals: true,
				gmfExempt: false,
				openingBalanceMinor: 150_000_000
			}
		});
	});

	it('records card debt as a negative opening balance and treats 0 as none', () => {
		expect(
			toAccountInput(
				form({ name: 'Visa', kind: 'credit_card', currency: 'USD', opening: '200' }),
				'en'
			)
		).toMatchObject({ input: { openingBalanceMinor: -20_000 } });
		expect(
			toAccountInput(form({ name: 'Wallet', kind: 'cash', currency: 'USD', opening: '0' }), 'en')
		).toMatchObject({ input: { openingBalanceMinor: undefined } });
	});

	it('requires a name and a valid amount, and falls back on unknown kinds/currencies', () => {
		expect(toAccountInput(form({ name: '' }), 'en')).toEqual({ error: 'name' });
		expect(toAccountInput(form({ name: 'A', opening: 'abc' }), 'en')).toEqual({ error: 'amount' });
		expect(toAccountInput(form({ name: 'A', kind: 'boat', currency: 'XXX' }), 'en')).toMatchObject({
			input: { kind: 'other', currency: 'USD' }
		});
	});
});

describe('toAccountEdit', () => {
	const form = (fields: Record<string, string>) => {
		const data = new FormData();
		for (const [key, value] of Object.entries(fields)) data.set(key, value);
		return data;
	};

	it('reads the name, type and totals flag', () => {
		expect(
			toAccountEdit(form({ name: ' Nu tarjeta ', kind: 'credit_card', includeInTotals: 'on' }))
		).toEqual({ input: { name: 'Nu tarjeta', kind: 'credit_card', includeInTotals: true } });
		expect(toAccountEdit(form({ name: 'Nu', kind: 'weird' }))).toEqual({
			input: { name: 'Nu', includeInTotals: false }
		});
		expect(toAccountEdit(form({ name: ' ' }))).toEqual({ error: 'name' });
	});
});

describe('toAdjustment', () => {
	const form = (balance: string) => {
		const data = new FormData();
		data.set('balance', balance);
		return data;
	};
	const savings = { kind: 'savings' as const, currency: 'COP', balanceMinor: 610_000_000 };
	const card = { kind: 'credit_card' as const, currency: 'COP', balanceMinor: -387_545_570 };

	it('records the difference to what the bank shows', () => {
		expect(toAdjustment(form('8.599.000'), savings, 'es-CO')).toEqual({ amountMinor: 249_900_000 });
		expect(toAdjustment(form('0'), savings, 'es-CO')).toEqual({ amountMinor: -610_000_000 });
	});

	it('reads debts as the amount owed', () => {
		expect(toAdjustment(form('3.875.455,70'), card, 'es-CO')).toEqual({ error: 'same' });
		expect(toAdjustment(form('4.000.000'), card, 'es-CO')).toEqual({ amountMinor: -12_454_430 });
	});

	it('rejects text', () => {
		expect(toAdjustment(form('lots'), savings, 'en-US')).toEqual({ error: 'amount' });
	});
});
