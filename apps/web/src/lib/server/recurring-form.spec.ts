import type { Account, Category } from '@savesphere/contracts';
import { describe, expect, it } from 'vitest';
import { toRecurringInput } from './recurring-form.ts';

const accountId = '00000000-0000-7000-8000-00000000000a';
const rentId = '00000000-0000-7000-8000-00000000000b';
const salaryId = '00000000-0000-7000-8000-00000000000c';

const accounts = [{ id: accountId, name: 'Nómina', currency: 'COP', archivedAt: null } as Account];
const categories = [
	{ id: rentId, name: 'Vivienda', kind: 'expense' } as Category,
	{ id: salaryId, name: 'Salario', kind: 'income' } as Category
];

const form = (fields: Record<string, string | string[]>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) {
		for (const item of Array.isArray(value) ? value : [value]) data.append(key, item);
	}
	return data;
};

const parse = (fields: Record<string, string | string[]>) =>
	toRecurringInput(form(fields), accounts, categories, 'es-CO');

const base = {
	kind: 'expense',
	description: 'Arriendo',
	amount: '2.200.000',
	accountId,
	categoryId: rentId,
	frequency: 'monthly',
	interval: '1',
	dayOfMonth: '5',
	startsOn: '2026-12-05'
};

describe('toRecurringInput', () => {
	it('reads a monthly bill in the account currency', () => {
		expect(parse(base)).toEqual({
			input: {
				kind: 'expense',
				description: 'Arriendo',
				amountMinor: 220_000_000,
				accountId,
				categoryId: rentId,
				cadence: { frequency: 'monthly', interval: 1, dayOfMonth: 5 },
				startsOn: '2026-12-05',
				autoPost: false
			}
		});
	});

	it('reads the automatic recording choice', () => {
		const result = parse({ ...base, autoPost: 'on' });
		expect('input' in result && result.input.autoPost).toBe(true);
	});

	it('reads a twice-yearly bonus and a weekly item', () => {
		expect(
			parse({
				...base,
				kind: 'income',
				description: 'Prima',
				categoryId: salaryId,
				frequency: 'yearly',
				months: ['12', '6', '6'],
				dayOfMonth: '20'
			})
		).toMatchObject({
			input: {
				kind: 'income',
				cadence: { frequency: 'yearly', interval: 1, dayOfMonth: 20, months: [6, 12] }
			}
		});
		expect(parse({ ...base, frequency: 'weekly', weekday: '5', interval: '2' })).toMatchObject({
			input: { cadence: { frequency: 'weekly', interval: 2, weekday: 5 } }
		});
		expect(
			parse({ ...base, monthlyBy: 'weekday', weekday: '5', weekOfMonth: '-1', dayOfMonth: '' })
		).toMatchObject({
			input: { cadence: { frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: -1 } }
		});
	});

	it('keeps an end date', () => {
		expect(parse({ ...base, description: 'Pañales', endsOn: '2028-07-31' })).toMatchObject({
			input: { endsOn: '2028-07-31' }
		});
	});

	it('rejects missing or inconsistent fields', () => {
		expect(parse({ ...base, description: '' })).toEqual({ error: 'description' });
		expect(parse({ ...base, accountId: 'x' })).toEqual({ error: 'account' });
		expect(parse({ ...base, amount: '0' })).toEqual({ error: 'amount' });
		expect(parse({ ...base, categoryId: salaryId })).toEqual({ error: 'category' });
		expect(parse({ ...base, dayOfMonth: '32' })).toEqual({ error: 'cadence' });
		expect(parse({ ...base, interval: '0' })).toEqual({ error: 'cadence' });
		expect(parse({ ...base, frequency: 'yearly' })).toEqual({ error: 'cadence' });
		expect(parse({ ...base, frequency: 'weekly', weekday: '9' })).toEqual({ error: 'cadence' });
		expect(parse({ ...base, monthlyBy: 'weekday', weekday: '5', weekOfMonth: '5' })).toEqual({
			error: 'cadence'
		});
		expect(parse({ ...base, endsOn: '2026-01-01' })).toEqual({ error: 'date' });
	});
});
