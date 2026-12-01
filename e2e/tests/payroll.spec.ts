import { expect, test } from './fixtures';

test('break a salary down with its payslip', async ({ page, user }) => {
	const account = await user.api.post('/api/accounts', {
		data: { name: 'Nómina', kind: 'savings', currency: 'COP' }
	});
	const categories = (await (await user.api.get('/api/categories')).json()).data as {
		id: string;
		kind: string;
	}[];
	const income = await user.api.post('/api/transactions', {
		data: {
			kind: 'income',
			accountId: (await account.json()).data.id,
			categoryId: categories.find((c) => c.kind === 'income')!.id,
			amountMinor: 853_629_000,
			occurredAt: new Date().toISOString(),
			description: 'Salary'
		}
	});
	expect(income.ok()).toBe(true);

	await page.goto('/activity');
	const row = page.getByRole('row').filter({ hasText: 'Salary' });
	await row.getByLabel('Actions for Salary').click();
	await row.getByRole('link', { name: 'Payslip' }).click();
	await expect(page.getByRole('heading', { name: 'Payslip', level: 1 })).toBeVisible();

	const concepts = page.getByLabel('Concept');
	const amounts = page.getByLabel('Amount');
	await concepts.nth(0).fill('Base salary');
	await amounts.nth(0).fill('9,119,000');
	await concepts.nth(1).fill('Health');
	await amounts.nth(1).fill('364,760');
	await expect(page.getByText("Doesn't match")).toBeVisible();
	await page.getByRole('button', { name: 'Add deduction' }).click();
	await concepts.nth(2).fill('Everything else');
	await amounts.nth(2).fill('217,950');
	await expect(page.getByText('Matches what arrived')).toBeVisible();
	await page.getByRole('button', { name: 'Save payslip' }).click();

	// Saved: the breakdown, and the year adds it up.
	await expect(page.getByRole('button', { name: 'Edit' })).toBeVisible();
	await expect(page.getByText('Matches what arrived')).toBeVisible();
	await expect(page.getByRole('heading', { name: /Your payroll in/ })).toBeVisible();
});
