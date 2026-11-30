import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import { describe, expect, it } from 'vitest';
import type { Account, Category, DueRecurring } from '@savesphere/contracts';
import DueCard from './due-card.svelte';

const account = {
	id: '00000000-0000-7000-8000-000000000001',
	name: 'Davibank',
	currency: 'COP',
	archivedAt: null
} as unknown as Account;
const category = {
	id: '00000000-0000-7000-8000-000000000002',
	name: 'Utilities',
	icon: 'zap',
	systemKey: 'utilities'
} as unknown as Category;
const item = (dueOn: string, description = 'Energy bill'): DueRecurring => ({
	recurringId: '00000000-0000-7000-8000-000000000003',
	dueOn,
	kind: 'expense',
	description,
	amountMinor: 18_500_000,
	currency: 'COP',
	accountId: account.id,
	categoryId: category.id,
	isSubscription: false
});

const renderCard = (due: DueRecurring[]) =>
	render(DueCard, {
		due,
		accounts: [account],
		categories: [category],
		locale: 'en-US',
		today: '2026-11-29'
	});

describe('DueCard', () => {
	it('lists what is due with how long ago and the amount', async () => {
		await renderCard([item('2026-11-26'), item('2026-11-29', 'Netflix')]);
		await expect.element(page.getByRole('heading', { name: /Pending/ })).toBeVisible();
		await expect.element(page.getByText('3 days ago · Nov 26 · Davibank')).toBeVisible();
		await expect.element(page.getByText('today · Nov 29 · Davibank')).toBeVisible();
		await expect.element(page.getByText('-$185,000').first()).toBeVisible();
	});

	it('opens a prefilled form to record a date, which can be cancelled', async () => {
		await renderCard([item('2026-11-26')]);
		await page.getByRole('button', { name: 'Record' }).click();
		await expect.element(page.getByLabelText('Amount')).toHaveValue('185,000');
		await expect.element(page.getByRole('button', { name: 'Save movement' })).toBeVisible();
		await page.getByRole('button', { name: 'Cancel' }).click();
		await expect.element(page.getByRole('button', { name: 'Record' })).toBeVisible();
	});

	it("offers to record next days' dates early, from today", async () => {
		await renderCard([item('2026-12-04', 'Salary')]);
		await expect.element(page.getByRole('heading', { name: 'Coming up' })).toBeVisible();
		// Folded into one line until opened; no "Skip" for dates that haven't come.
		await expect.element(page.getByText('in 5 days')).not.toBeInTheDocument();
		await page.getByRole('button', { name: 'Next 7 days (1)' }).click();
		await expect.element(page.getByText('in 5 days · Dec 4')).toBeVisible();
		await expect.element(page.getByRole('button', { name: 'Skip' })).not.toBeInTheDocument();
		await page.getByRole('button', { name: 'Record now' }).click();
		await expect.element(page.getByRole('button', { name: 'Save movement' })).toBeVisible();
	});

	it('leaves upcoming dates out where the page lists them itself', async () => {
		const { container } = await render(DueCard, {
			due: [item('2026-12-04', 'Salary')],
			accounts: [account],
			categories: [category],
			locale: 'en-US',
			today: '2026-11-29',
			upcoming: false
		});
		expect(container.textContent?.trim()).toBe('');
	});

	it('shows nothing when nothing is due', async () => {
		const { container } = await renderCard([]);
		expect(container.textContent?.trim()).toBe('');
	});
});
