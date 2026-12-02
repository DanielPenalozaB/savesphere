import type { Budget } from '@savesphere/contracts';
import { describe, expect, it } from 'vitest';
import {
	envelopeFor,
	parseRatePpm,
	toSimulateInput,
	type PurchaseFormValues
} from './purchase-form.ts';

const ctx = { accounts: [{ id: 'nomina', currency: 'COP' }], locale: 'es-CO', today: '2026-11-30' };
const values = (overrides: Partial<PurchaseFormValues>): PurchaseFormValues => ({
	itemName: 'Audífonos',
	price: '550.000',
	accountId: 'nomina',
	categoryId: '',
	on: '',
	installments: '',
	rate: '',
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
				installments: 1,
				commitments: false
			}
		});
		expect(toSimulateInput(values({ on: '2026-12-25', installments: '3' }), ctx)).toMatchObject({
			input: { on: '2026-12-25', installments: 3 }
		});
		// On the chart with card payments and the budget, the simulation uses them too.
		expect(toSimulateInput(values({}), { ...ctx, commitments: true })).toMatchObject({
			input: { commitments: true }
		});
	});

	it("passes a typed card rate, or leaves it to the card's own", () => {
		expect(toSimulateInput(values({ rate: '28,01' }), ctx)).toMatchObject({
			input: { annualRatePpm: 280_100 }
		});
		expect(toSimulateInput(values({ rate: '0' }), ctx)).toMatchObject({
			input: { annualRatePpm: 0 }
		});
		expect(toSimulateInput(values({}), ctx)).not.toHaveProperty('input.annualRatePpm');
		expect(toSimulateInput(values({ rate: 'mucho' }), ctx)).toEqual({ error: 'rate' });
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

describe('parseRatePpm', () => {
	it('reads percentages in the locale, up to 1000 %', () => {
		expect(parseRatePpm('28,01', 'es-CO')).toBe(280_100);
		expect(parseRatePpm('22.27', 'en-US')).toBe(222_700);
		expect(parseRatePpm('0,0', 'es-CO')).toBe(0);
		expect(parseRatePpm('1001', 'es-CO')).toBeNull();
	});
});
