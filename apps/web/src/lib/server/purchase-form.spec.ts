import type { Budget } from '@savesphere/contracts';
import { describe, expect, it } from 'vitest';
import { envelopeFor, toSimulateInput, type PurchaseFormValues } from './purchase-form.ts';

const ctx = { accounts: [{ id: 'nomina', currency: 'COP' }], locale: 'es-CO', today: '2026-11-30' };
const values = (overrides: Partial<PurchaseFormValues>): PurchaseFormValues => ({
	itemName: 'Audífonos',
	price: '550.000',
	accountId: 'nomina',
	categoryId: '',
	on: '',
	installments: '',
	...overrides
});

describe('toSimulateInput', () => {
	it('reads the price in the account currency, today and one payment by default', () => {
		expect(toSimulateInput(values({}), ctx)).toEqual({
			input: {
				today: '2026-11-30',
				itemName: 'Audífonos',
				priceMinor: 55_000_000,
				accountId: 'nomina',
				on: '2026-11-30',
				installments: 1
			}
		});
		expect(toSimulateInput(values({ on: '2026-12-25', installments: '3' }), ctx)).toMatchObject({
			input: { on: '2026-12-25', installments: 3 }
		});
	});

	it('rejects a missing item, price or account, and past dates', () => {
		expect(toSimulateInput(values({ itemName: '' }), ctx)).toEqual({ error: 'item' });
		expect(toSimulateInput(values({ price: 'abc' }), ctx)).toEqual({ error: 'amount' });
		expect(toSimulateInput(values({ accountId: 'x' }), ctx)).toEqual({ error: 'account' });
		expect(toSimulateInput(values({ on: '2026-11-01' }), ctx)).toEqual({ error: 'date' });
	});
});

describe('envelopeFor', () => {
	const budget = (overrides: Partial<Budget>): Budget => ({
		id: 'b1',
		name: 'Noviembre',
		period: 'monthly',
		currency: 'COP',
		startsOn: '2026-11-01',
		endsOn: null,
		limits: [
			{ categoryId: 'tech', limitMinor: 40_000_000, bucket: 'wants', alertThresholdPct: 80 }
		],
		createdAt: '2026-11-01T00:00:00.000Z',
		...overrides
	});

	it('finds the active budget with an envelope for the category', () => {
		expect(envelopeFor([budget({})], 'tech', 'COP', '2026-11-30')).toMatchObject({
			limitMinor: 40_000_000
		});
	});

	it('skips other categories, currencies, and budgets not running today', () => {
		expect(envelopeFor([budget({})], 'food', 'COP', '2026-11-30')).toBeNull();
		expect(envelopeFor([budget({ currency: 'USD' })], 'tech', 'COP', '2026-11-30')).toBeNull();
		expect(
			envelopeFor([budget({ startsOn: '2026-12-01' })], 'tech', 'COP', '2026-11-30')
		).toBeNull();
		expect(envelopeFor([budget({ endsOn: '2026-11-15' })], 'tech', 'COP', '2026-11-30')).toBeNull();
	});
});
