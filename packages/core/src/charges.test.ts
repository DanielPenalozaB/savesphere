import { describe, expect, it } from 'vitest';
import { chargeCosts, type ProductCharge } from './charges.js';

/** COP amounts with 2 minor digits. */
const cop = (pesos: number) => pesos * 100;

// Charges found on a real credit card statement (COP, November 2026).
const cardCharges: ProductCharge[] = [
	{ monthlyMinor: cop(39_500), mandatory: false, cancelledOn: null }, // management fee
	{ monthlyMinor: cop(4_390), mandatory: true, cancelledOn: null }, // mandatory life insurance
	{ monthlyMinor: cop(67_800), mandatory: false, cancelledOn: null }, // voluntary insurance, billed twice
	{ monthlyMinor: cop(26_302), mandatory: false, cancelledOn: null } // fraud insurance
];

describe('chargeCosts', () => {
	it('totals what a product costs and how much of it can be cancelled', () => {
		expect(chargeCosts(cardCharges)).toEqual({
			monthlyMinor: cop(137_992),
			annualMinor: cop(1_655_904),
			avoidableMonthlyMinor: cop(133_602),
			avoidableAnnualMinor: cop(1_603_224)
		});
	});

	it('ignores cancelled charges', () => {
		const cancelled = cardCharges.map((charge) =>
			charge.mandatory ? charge : { ...charge, cancelledOn: '2026-12-01' }
		);
		expect(chargeCosts(cancelled)).toEqual({
			monthlyMinor: cop(4_390),
			annualMinor: cop(52_680),
			avoidableMonthlyMinor: 0,
			avoidableAnnualMinor: 0
		});
	});

	it('is zero without charges', () => {
		expect(chargeCosts([]).monthlyMinor).toBe(0);
	});
});
