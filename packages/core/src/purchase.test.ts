import { describe, expect, it } from 'vitest';
import type { RecurringFlow } from './cash-flow.js';
import { purchasePayments, simulatePurchase, type PurchaseInput } from './purchase.js';

// Salary on the last Friday, rent on the 5th: like the reference case, in whole pesos.
const salary: RecurringFlow = {
	id: 'salary',
	label: 'Nómina',
	amountMinor: 8_000_000,
	schedule: {
		cadence: { frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: -1 },
		startsOn: '2026-01-01'
	}
};
const rent: RecurringFlow = {
	id: 'rent',
	label: 'Arriendo',
	amountMinor: -2_200_000,
	schedule: {
		cadence: { frequency: 'monthly', interval: 1, dayOfMonth: 5 },
		startsOn: '2026-01-01'
	}
};

const base = (overrides: Partial<PurchaseInput>): PurchaseInput => ({
	today: '2026-11-30',
	days: 90,
	searchDays: 60,
	startMinor: 4_000_000,
	flows: [salary, rent],
	cushionMinor: 500_000,
	priceMinor: 550_000,
	on: '2026-11-30',
	installments: 1,
	onCredit: false,
	label: 'Audífonos',
	...overrides
});

describe('purchasePayments', () => {
	it('pays at once, or the first on the day and the rest on the next paydays', () => {
		expect(purchasePayments(base({}))).toEqual([
			{ date: '2026-11-30', amountMinor: 550_000, interestMinor: 0 }
		]);
		expect(purchasePayments(base({ priceMinor: 1_000_001, installments: 3 }))).toEqual([
			{ date: '2026-11-30', amountMinor: 333_335, interestMinor: 0 },
			{ date: '2026-12-25', amountMinor: 333_333, interestMinor: 0 },
			{ date: '2027-01-29', amountMinor: 333_333, interestMinor: 0 }
		]);
	});

	it('on credit, leaves on the paydays after it; without income, monthly', () => {
		expect(purchasePayments(base({ onCredit: true, installments: 2 })).map((p) => p.date)).toEqual([
			'2026-12-25',
			'2027-01-29'
		]);
		expect(
			purchasePayments(base({ flows: [rent], on: '2027-01-31', installments: 3 })).map(
				(p) => p.date
			)
		).toEqual(['2027-01-31', '2027-02-28', '2027-03-31']);
		expect(() => purchasePayments(base({ installments: 0 }))).toThrow(RangeError);
	});
});

describe('card payments with interest', () => {
	// 28.01 % E.A. ≈ 2.0791 % a month, like DAVIbank Gold; due on the 2nd.
	const card = (overrides: Partial<PurchaseInput>) =>
		base({
			onCredit: true,
			annualRatePpm: 280_100,
			dueDay: 2,
			priceMinor: 1_200_000,
			...overrides
		});

	it('falls on the card payment day each month', () => {
		expect(purchasePayments(card({ installments: 3 })).map((p) => p.date)).toEqual([
			'2026-12-02',
			'2027-01-02',
			'2027-02-02'
		]);
		// Bought on the 2nd itself: the first payment is next month's.
		expect(purchasePayments(card({ on: '2026-12-02' }))[0]!.date).toBe('2027-01-02');
	});

	it('adds interest as fixed installments, settling the exact price', () => {
		const payments = purchasePayments(card({ installments: 3 }));
		expect(payments.map((p) => p.interestMinor)).toEqual([24_949, 16_803, 8_488]);
		const interest = payments.reduce((sum, p) => sum + p.interestMinor, 0);
		const total = payments.reduce((sum, p) => sum + p.amountMinor, 0);
		expect(total - interest).toBe(1_200_000);
		// Equal installments, give or take the last one's rounding.
		expect(Math.abs(payments[0]!.amountMinor - payments[2]!.amountMinor)).toBeLessThanOrEqual(2);
	});

	it('charges no interest in one payment or at 0 %', () => {
		expect(purchasePayments(card({}))).toEqual([
			{ date: '2026-12-02', amountMinor: 1_200_000, interestMinor: 0 }
		]);
		expect(
			purchasePayments(card({ installments: 2, annualRatePpm: 0 })).every(
				(p) => p.interestMinor === 0
			)
		).toBe(true);
		expect(simulatePurchase(card({ installments: 3 })).interestMinor).toBe(50_240);
	});
});

describe('simulatePurchase', () => {
	it('is affordable when the money never drops below the cushion', () => {
		const result = simulatePurchase(base({}));
		expect(result).toMatchObject({
			verdict: 'affordable',
			recommendedOn: null,
			alternativeInstallments: null
		});
		expect(result.points[0]).toMatchObject({ date: '2026-11-30', balanceMinor: 3_450_000 });
		// Rent on Dec 5 is the lowest point, still above the cushion.
		expect(result.lowest).toEqual({ date: '2026-12-05', balanceMinor: 1_250_000 });
	});

	it('says to wait for payday when buying today would break the cushion', () => {
		const result = simulatePurchase(base({ priceMinor: 2_000_000 }));
		expect(result.verdict).toBe('wait');
		// Rent leaves on the 5th; after payday on the 25th it fits.
		expect(result.recommendedOn).toBe('2026-12-25');
	});

	it('suggests payments when they make it fit on the same day', () => {
		// 1.000.000 today and 1.000.000 on payday: rent still leaves 800.000.
		const result = simulatePurchase(base({ priceMinor: 2_000_000 }));
		expect(result.alternativeInstallments).toBe(2);
		expect(simulatePurchase(base({ priceMinor: 2_000_000, installments: 2 })).verdict).toBe(
			'affordable'
		);
	});

	it('is not recommended when no day in the search window works', () => {
		const result = simulatePurchase(base({ priceMinor: 90_000_000 }));
		expect(result).toMatchObject({
			verdict: 'not_recommended',
			recommendedOn: null,
			alternativeInstallments: null
		});
	});
});
