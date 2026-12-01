import { describe, expect, it } from 'vitest';
import type { Transaction } from '@savesphere/contracts';
import {
	readTransactionForm,
	toFormValues,
	toTransactionInput,
	type TransactionFormValues
} from './transaction-form.ts';

const ctx = {
	accounts: [
		{ id: 'cop-1', currency: 'COP' },
		{ id: 'cop-2', currency: 'COP' },
		{ id: 'usd-1', currency: 'USD' }
	],
	categories: [
		{ id: 'food', kind: 'expense' as const },
		{ id: 'salary', kind: 'income' as const }
	],
	locale: 'es-CO',
	timeZone: 'America/Bogota',
	// 22:00 in Bogotá on Oct 23, already Oct 24 in UTC.
	now: new Date('2026-10-24T03:00:00Z')
};

const values = (overrides: Partial<TransactionFormValues>): TransactionFormValues => ({
	kind: 'expense',
	amount: '28.500',
	amountReceived: '',
	accountId: 'cop-1',
	toAccountId: '',
	categoryId: 'food',
	date: '2026-10-23',
	description: 'Café',
	clientRef: '',
	...overrides
});

describe('toTransactionInput', () => {
	it('builds an expense in minor units, keeping "now" for today in the user time zone', () => {
		expect(toTransactionInput(values({}), ctx)).toEqual({
			input: {
				kind: 'expense',
				accountId: 'cop-1',
				categoryId: 'food',
				amountMinor: 2_850_000,
				occurredAt: '2026-10-24T03:00:00.000Z',
				description: 'Café',
				clientRef: undefined
			}
		});
	});

	it('places past days at local noon', () => {
		const result = toTransactionInput(values({ date: '2026-10-01' }), ctx);
		expect('input' in result && result.input.occurredAt).toBe('2026-10-01T17:00:00.000Z');
	});

	it('requires a category of the matching kind', () => {
		expect(toTransactionInput(values({ kind: 'income', categoryId: 'food' }), ctx)).toEqual({
			error: 'category'
		});
		expect(toTransactionInput(values({ kind: 'income', categoryId: 'salary' }), ctx)).toMatchObject(
			{ input: { kind: 'income', categoryId: 'salary' } }
		);
	});

	it('rejects bad amounts and unknown accounts', () => {
		expect(toTransactionInput(values({ amount: '0' }), ctx)).toEqual({ error: 'amount' });
		expect(toTransactionInput(values({ accountId: 'nope' }), ctx)).toEqual({ error: 'account' });
	});

	it('builds transfers, asking for the received amount across currencies', () => {
		expect(
			toTransactionInput(values({ kind: 'transfer', toAccountId: 'cop-2' }), ctx)
		).toMatchObject({
			input: {
				kind: 'transfer',
				fromAccountId: 'cop-1',
				toAccountId: 'cop-2',
				amountMinor: 2_850_000
			}
		});
		expect(toTransactionInput(values({ kind: 'transfer', toAccountId: 'cop-1' }), ctx)).toEqual({
			error: 'same_account'
		});
		expect(toTransactionInput(values({ kind: 'transfer', toAccountId: 'usd-1' }), ctx)).toEqual({
			error: 'amount_received'
		});
		expect(
			toTransactionInput(
				values({ kind: 'transfer', toAccountId: 'usd-1', amountReceived: '7,10' }),
				ctx
			)
		).toMatchObject({ input: { toAmountMinor: 710 } });
	});

	it('keeps a well-formed idempotency key', () => {
		const clientRef = '0192f0c4-7d3e-7a2b-9c1d-4e5f6a7b8c9d';
		expect(toTransactionInput(values({ clientRef }), ctx)).toMatchObject({ input: { clientRef } });
	});
});

describe('editing', () => {
	const tx = (overrides: Partial<Transaction>): Transaction => ({
		id: '00000000-0000-7000-8000-000000000009',
		kind: 'expense',
		categoryId: 'food',
		occurredAt: '2026-10-23T18:30:00.000Z',
		description: 'Café',
		note: null,
		source: 'app',
		hasPayslip: false,
		hasItems: false,
		entries: [{ accountId: 'cop-1', amountMinor: -2_850_000 }],
		createdAt: '2026-10-23T18:30:00.000Z',
		...overrides
	});

	it('turns a movement back into form values, in the user time zone', () => {
		expect(toFormValues(tx({}), ctx)).toEqual(values({}));
		expect(
			toFormValues(
				tx({
					kind: 'transfer',
					categoryId: null,
					entries: [
						{ accountId: 'cop-1', amountMinor: -400_000_000 },
						{ accountId: 'usd-1', amountMinor: 10_000 }
					]
				}),
				ctx
			)
		).toMatchObject({
			kind: 'transfer',
			amount: '4.000.000',
			amountReceived: '100',
			accountId: 'cop-1',
			toAccountId: 'usd-1'
		});
		expect(toFormValues(tx({ kind: 'adjustment' }), ctx)).toBeNull();
	});

	it('keeps the original time when the day stays the same', () => {
		const original = { date: '2026-10-23', occurredAt: '2026-10-23T18:30:00.000Z' };
		const same = toTransactionInput(values({ amount: '30.000' }), { ...ctx, original });
		expect(same).toMatchObject({
			input: { amountMinor: 3_000_000, occurredAt: original.occurredAt }
		});
		const moved = toTransactionInput(values({ date: '2026-10-20' }), { ...ctx, original });
		expect(moved).toMatchObject({ input: { occurredAt: '2026-10-20T17:00:00.000Z' } });
	});
});

describe('readTransactionForm with a payslip', () => {
	const form = (entries: [string, string][]) => {
		const data = new FormData();
		for (const [key, value] of entries) data.append(key, value);
		return data;
	};

	it('reads the payslip of an income when it was asked for', () => {
		const values = readTransactionForm(
			form([
				['kind', 'income'],
				['withPayslip', 'on'],
				['period', '2026-11'],
				['earning_label', 'Sueldo básico'],
				['earning_amount', '9.119.000']
			])
		);
		expect(values.payslip).toEqual({
			employer: '',
			period: '2026-11',
			lines: [{ kind: 'earning', label: 'Sueldo básico', amount: '9.119.000' }]
		});
	});

	it('ignores it for other kinds, or when the box is off', () => {
		expect(
			readTransactionForm(
				form([
					['kind', 'expense'],
					['withPayslip', 'on']
				])
			).payslip
		).toBeNull();
		expect(readTransactionForm(form([['kind', 'income']])).payslip).toBeNull();
	});
});
