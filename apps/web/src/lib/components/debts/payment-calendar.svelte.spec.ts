import type { PlanDebtDto } from '@savesphere/contracts';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it, vi } from 'vitest';
import PaymentCalendar from './payment-calendar.svelte';

const debt = (id: string, name: string, over: Partial<PlanDebtDto> = {}): PlanDebtDto => ({
	id,
	name,
	kind: 'credit_card',
	institution: null,
	position: 0,
	owedMinor: 1_000_000,
	startMinor: 1_000_000,
	startedOn: '2026-12-01',
	paidMinor: 0,
	progressPct: 0,
	annualRatePpm: null,
	minimumMinor: 100_000,
	dueDay: 10,
	prepayable: true,
	coveredThrough: null,
	paidOffOn: null,
	projectedPayoffOn: null,
	interestMinor: 0,
	charges: [],
	...over
});

const gold = '00000000-0000-4000-8000-000000000001';
const loan = '00000000-0000-4000-8000-000000000002';
const debts = [
	debt(gold, 'Gold', { projectedPayoffOn: '2026-12-15' }),
	debt(loan, 'Family loan', { kind: 'loan' })
];
const payments = [
	{ date: '2026-12-01', debtId: loan, amountMinor: 50_000, extra: false },
	{ date: '2026-12-10', debtId: gold, amountMinor: 100_000, extra: false },
	{ date: '2026-12-15', debtId: gold, amountMinor: 900_000, extra: true },
	{ date: '2027-01-15', debtId: loan, amountMinor: 300_000, extra: true }
];

describe('PaymentCalendar', () => {
	it('shows each month, what goes to each debt, and one day when picked', async () => {
		const onpay = vi.fn();
		const oncover = vi.fn();
		render(PaymentCalendar, {
			payments,
			debts,
			today: '2026-12-01',
			locale: 'en',
			currency: 'COP',
			onpay,
			oncover
		});

		await expect.element(page.getByRole('heading', { name: 'December 2026' })).toBeVisible();
		const agenda = page.getByRole('list', { name: 'Day by day' });
		await expect.element(agenda.getByText('Extra payment', { exact: true })).toBeVisible();
		await expect.element(agenda.getByText('· pays it off')).toBeVisible();
		await expect
			.element(page.getByRole('row', { name: /Gold/ }).getByRole('cell').first())
			.toBeVisible();

		// Pick Dec 15: only that day is listed.
		await page.getByRole('button', { name: /December 15: / }).click();
		await expect.element(agenda.getByText('Family loan')).not.toBeInTheDocument();
		await page.getByRole('button', { name: 'Show the whole month' }).click();
		await expect.element(agenda.getByText('Family loan')).toBeVisible();

		// Today's payment can be recorded from here.
		await page.getByRole('button', { name: 'Record a payment to Family loan' }).click();
		expect(onpay).toHaveBeenCalledWith(debts[1], 50_000);
		// Or marked as paid outside the app (only a minimum due by today).
		await expect
			.element(agenda.getByRole('button', { name: 'I already paid it outside the app' }))
			.toBeVisible();
		await agenda.getByRole('button', { name: 'I already paid it outside the app' }).click();
		expect(oncover).toHaveBeenCalledWith(debts[1]);

		// January: only the loan.
		await page.getByRole('button', { name: 'Next month' }).click();
		await expect.element(page.getByRole('heading', { name: 'January 2027' })).toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Next month' })).toBeDisabled();
		await expect.element(agenda.getByText('Gold')).not.toBeInTheDocument();
	});
});
