import { describe, expect, it } from 'vitest';
import { readPayslipForm, toPayslipInput } from './payslip-form.ts';

const form = (entries: [string, string][]) => {
	const data = new FormData();
	for (const [key, value] of entries) data.append(key, value);
	return data;
};
const ctx = { currency: 'COP', locale: 'es-CO' };

describe('payslip form', () => {
	it('reads earnings and deductions in order, skipping empty rows', () => {
		const values = readPayslipForm(
			form([
				['employer', ' Sistemas Colombia SAS '],
				['period', '2026-11'],
				['earning_label', 'Sueldo básico'],
				['earning_amount', '9.119.000'],
				['earning_label', ''],
				['earning_amount', ''],
				['deduction_label', 'Descuento salud'],
				['deduction_amount', '364.760']
			])
		);
		expect(values).toEqual({
			employer: 'Sistemas Colombia SAS',
			period: '2026-11',
			lines: [
				{ kind: 'earning', label: 'Sueldo básico', amount: '9.119.000' },
				{ kind: 'deduction', label: 'Descuento salud', amount: '364.760' }
			]
		});
		expect(toPayslipInput(values, ctx)).toEqual({
			input: {
				employer: 'Sistemas Colombia SAS',
				period: '2026-11',
				lines: [
					{ kind: 'earning', label: 'Sueldo básico', amountMinor: 911_900_000 },
					{ kind: 'deduction', label: 'Descuento salud', amountMinor: 36_476_000 }
				]
			}
		});
	});

	it('needs a period, an earning, and a name and amount on every line', () => {
		const ok = { employer: '', period: '2026-11', lines: [] };
		const earning = { kind: 'earning' as const, label: 'Sueldo', amount: '1.000' };
		expect(toPayslipInput({ ...ok, period: '2026-13', lines: [earning] }, ctx)).toEqual({
			error: 'period'
		});
		expect(toPayslipInput(ok, ctx)).toEqual({ error: 'lines' });
		expect(
			toPayslipInput(
				{ ...ok, lines: [earning, { kind: 'deduction', label: '', amount: '5' }] },
				ctx
			)
		).toEqual({ error: 'lines' });
		expect(toPayslipInput({ ...ok, lines: [{ ...earning, amount: 'mucho' }] }, ctx)).toEqual({
			error: 'lines'
		});
		expect(toPayslipInput({ ...ok, lines: [earning] }, ctx)).toMatchObject({
			input: { employer: null }
		});
	});
});
