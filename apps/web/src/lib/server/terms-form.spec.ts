import { describe, expect, it } from 'vitest';
import { parseRatePercent } from '#lib/rates.ts';
import { toChargeInput, toTermsInput } from './terms-form.ts';

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
};

describe('parseRatePercent', () => {
	it('parses percentages into ppm with the locale decimal separator', () => {
		expect(parseRatePercent('22,27', 'es-CO')).toBe(222_700);
		expect(parseRatePercent('22.27 %', 'en-US')).toBe(222_700);
		expect(parseRatePercent('9', 'en-US')).toBe(90_000);
		expect(parseRatePercent('1.6896', 'en-US')).toBe(16_896);
	});

	it('rejects text, negatives and more than four decimals', () => {
		expect(parseRatePercent('abc', 'en-US')).toBeNull();
		expect(parseRatePercent('-3', 'en-US')).toBeNull();
		expect(parseRatePercent('1.23456', 'en-US')).toBeNull();
	});
});

describe('toTermsInput', () => {
	it("reads a loan's conditions in the account currency", () => {
		expect(
			toTermsInput(
				form({
					institution: 'Banco A',
					rate: '22,27',
					rateType: 'ea',
					originalPrincipal: '20.000.000',
					disbursedOn: '2026-05-14',
					termMonths: '72',
					minimumPayment: '526.862,54',
					cutoffDay: '20',
					paymentDueDay: '7',
					allowsPrepayment: 'on',
					// Not a loan field: ignored.
					creditLimit: '5.000.000'
				}),
				'loan',
				'COP',
				'es-CO'
			)
		).toEqual({
			input: {
				institution: 'Banco A',
				annualRatePpm: 222_700,
				creditLimitMinor: null,
				minimumPaymentMinor: 52_686_254,
				originalPrincipalMinor: 2_000_000_000,
				cutoffDay: 20,
				paymentDueDay: 7,
				termMonths: 72,
				disbursedOn: '2026-05-14',
				allowsPrepayment: true
			}
		});
	});

	it('stores a monthly (M.V.) rate as its annual equivalent', () => {
		const result = toTermsInput(
			form({ rate: '2.07', rateType: 'mv' }),
			'credit_card',
			'COP',
			'en-US'
		);
		expect(result).toMatchObject({ input: { annualRatePpm: 278_726 } });
	});

	it('clears empty fields and skips the ones the kind does not have', () => {
		expect(toTermsInput(form({ rate: '', institution: '' }), 'savings', 'COP', 'en-US')).toEqual({
			input: {
				institution: null,
				annualRatePpm: null,
				creditLimitMinor: null,
				minimumPaymentMinor: null,
				originalPrincipalMinor: null,
				cutoffDay: null,
				paymentDueDay: null,
				termMonths: null,
				disbursedOn: null,
				allowsPrepayment: null
			}
		});
	});

	it('rejects bad rates, amounts, days and terms', () => {
		const card = (fields: Record<string, string>) =>
			toTermsInput(form(fields), 'credit_card', 'COP', 'en-US');
		const loan = (fields: Record<string, string>) =>
			toTermsInput(form(fields), 'loan', 'COP', 'en-US');
		expect(card({ rate: 'high' })).toEqual({ error: 'rate' });
		expect(card({ rate: '5000' })).toEqual({ error: 'rate' });
		expect(card({ creditLimit: '-5' })).toEqual({ error: 'amount' });
		expect(card({ cutoffDay: '32' })).toEqual({ error: 'day' });
		expect(card({ paymentDueDay: '0' })).toEqual({ error: 'day' });
		expect(loan({ termMonths: '0' })).toEqual({ error: 'term' });
		expect(loan({ termMonths: '601' })).toEqual({ error: 'term' });
		expect(loan({ disbursedOn: '14/05/2026' })).toEqual({ error: 'date' });
	});
});

describe('toChargeInput', () => {
	it('reads a charge and whether it is mandatory', () => {
		expect(
			toChargeInput(
				form({ name: 'Cuota de manejo', kind: 'fee', amount: '39.500' }),
				'COP',
				'es-CO'
			)
		).toEqual({
			input: { name: 'Cuota de manejo', kind: 'fee', monthlyMinor: 3_950_000, mandatory: false }
		});
		expect(
			toChargeInput(
				form({ name: 'Seguro de vida', kind: 'weird', amount: '4390', mandatory: 'on' }),
				'COP',
				'en-US'
			)
		).toMatchObject({ input: { kind: 'other', mandatory: true } });
	});

	it('requires a name and a positive amount', () => {
		expect(toChargeInput(form({ amount: '10' }), 'COP', 'en-US')).toEqual({ error: 'name' });
		expect(toChargeInput(form({ name: 'X', amount: '0' }), 'COP', 'en-US')).toEqual({
			error: 'amount'
		});
	});
});
