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
	// No payslip yet: it starts from an empty one when asked.
	await page.getByRole('button', { name: 'Add payslip' }).click();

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

test('record a salary together with its payslip', async ({ page, user }) => {
	await user.api.post('/api/accounts', {
		data: { name: 'Nómina', kind: 'savings', currency: 'COP' }
	});
	await page.goto('/activity');
	await page.getByRole('link', { name: 'Record movement' }).first().click();
	const sheet = page.getByRole('dialog', { name: 'New movement' });
	await sheet.getByText('Income', { exact: true }).click();
	await sheet.getByText('Salary', { exact: true }).click();
	await sheet.getByLabel('With payslip').check();

	// The amount is the net of the concepts.
	const concepts = sheet.getByLabel('Concept', { exact: true });
	// Each concept's value; the movement's own amount is read-only above.
	const values = sheet.getByRole('textbox', { name: 'Amount', exact: true });
	await concepts.nth(0).fill('Base salary');
	await values.nth(0).fill('9,119,000');
	await concepts.nth(1).fill('Health');
	await values.nth(1).fill('364,760');
	await expect(sheet.locator('input[name="amount"]')).toHaveValue('8,754,240');
	await sheet.getByLabel('Description').fill('Payroll');
	await sheet.getByRole('button', { name: 'Save movement' }).click();
	await expect(sheet).toBeHidden();

	const row = page.getByRole('row').filter({ hasText: 'Payroll' });
	await expect(row).toContainText('+$8,754,240');
	await row.getByLabel('Actions for Payroll').click();
	await row.getByRole('link', { name: 'Payslip' }).click();
	await expect(page.getByText('Matches what arrived')).toBeVisible();
});
