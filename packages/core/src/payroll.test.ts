import { describe, expect, it } from 'vitest';
import { payslipTotals, sumByLabel, type PayslipLine } from './payroll.js';

const earning = (label: string, amountMinor: number): PayslipLine => ({
	kind: 'earning',
	label,
	amountMinor
});
const deduction = (label: string, amountMinor: number): PayslipLine => ({
	kind: 'deduction',
	label,
	amountMinor
});

// The November 2026 payslip from the reference case, in centavos.
const november = [
	earning('Sueldo básico', 911_900_000),
	earning('Reintegro guardería', 50_000_000),
	earning('Medicina prepagada Colsanitas', 70_500_000),
	earning('Seguro de vida Bolívar', 500_000),
	deduction('Seguro de vida Bolívar', 500_000),
	deduction('Colsanitas', 70_500_000),
	deduction('Descuento salud', 36_476_000),
	deduction('Descuento pensión', 36_476_000),
	deduction('Descuento solidaridad', 9_119_000),
	deduction('Retención en la fuente', 26_200_000)
];

describe('payslipTotals', () => {
	it('nets earnings against deductions', () => {
		expect(payslipTotals(november)).toEqual({
			earningsMinor: 1_032_900_000,
			deductionsMinor: 179_271_000,
			netMinor: 853_629_000
		});
		expect(payslipTotals([])).toEqual({ earningsMinor: 0, deductionsMinor: 0, netMinor: 0 });
	});

	it('rejects lines that are not positive whole amounts', () => {
		expect(() => payslipTotals([earning('Sueldo', 0)])).toThrow(RangeError);
		expect(() => payslipTotals([deduction('Salud', 1.5)])).toThrow(RangeError);
	});
});

describe('sumByLabel', () => {
	it('adds up the same concept across payslips, largest first', () => {
		const totals = sumByLabel([
			deduction('Descuento salud', 36_476_000),
			deduction('descuento salud ', 36_476_000),
			deduction('Retención en la fuente', 26_200_000),
			earning('Sueldo básico', 911_900_000)
		]);
		expect(totals).toEqual([
			{ kind: 'earning', label: 'Sueldo básico', amountMinor: 911_900_000 },
			{ kind: 'deduction', label: 'Descuento salud', amountMinor: 72_952_000 },
			{ kind: 'deduction', label: 'Retención en la fuente', amountMinor: 26_200_000 }
		]);
	});
});
