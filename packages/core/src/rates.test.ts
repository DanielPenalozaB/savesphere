import { describe, expect, it } from 'vitest';
import { annualFromMonthlyPpm, monthlyFromAnnualPpm, RateError } from './rates.js';

describe('monthlyFromAnnualPpm', () => {
	it('converts an effective annual rate to its monthly equivalent', () => {
		// A consumer loan at 22.27 % E.A. is 1.69 % M.V.
		expect(monthlyFromAnnualPpm(222_700)).toBe(16_896);
		// A credit card at 28.01 % E.A. is 2.08 % M.V.
		expect(monthlyFromAnnualPpm(280_100)).toBe(20_791);
		expect(monthlyFromAnnualPpm(0)).toBe(0);
	});

	it('rejects negative and fractional rates', () => {
		expect(() => monthlyFromAnnualPpm(-1)).toThrow(RateError);
		expect(() => monthlyFromAnnualPpm(1.5)).toThrow(RateError);
	});
});

describe('annualFromMonthlyPpm', () => {
	it('compounds a monthly rate into an effective annual rate', () => {
		expect(annualFromMonthlyPpm(16_900)).toBe(222_754);
		expect(annualFromMonthlyPpm(20_700)).toBe(278_726);
		expect(annualFromMonthlyPpm(0)).toBe(0);
	});

	it('round-trips within a few ppm', () => {
		const back = annualFromMonthlyPpm(monthlyFromAnnualPpm(222_700));
		expect(Math.abs(back - 222_700)).toBeLessThan(10);
	});

	it('rejects invalid rates', () => {
		expect(() => annualFromMonthlyPpm(Number.NaN)).toThrow(RateError);
	});
});
