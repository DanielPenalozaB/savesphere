import { expect, test } from './fixtures';

test('record groceries with what was bought, then add to it', async ({ page, user }) => {
	await user.api.post('/api/accounts', {
		data: { name: 'Nómina', kind: 'savings', currency: 'COP', openingBalanceMinor: 100_000_000 }
	});
	await page.goto('/activity');
	await page.getByRole('link', { name: 'Record movement' }).first().click();
	const sheet = page.getByRole('dialog', { name: 'New movement' });
	await sheet.getByText('Food & groceries', { exact: true }).click();
	await sheet.getByLabel('With detail').check();

	// The amount is the sum of the products.
	await sheet.getByLabel('Product', { exact: true }).nth(0).fill('Rice 5 kg');
	await sheet.getByLabel('Quantity', { exact: true }).nth(0).fill('2');
	await sheet.getByLabel('Unit price', { exact: true }).nth(0).fill('37,800');
	await sheet.getByRole('button', { name: 'Add product' }).click();
	await sheet.getByLabel('Product', { exact: true }).nth(1).fill('Detergent');
	await sheet.getByLabel('Unit price', { exact: true }).nth(1).fill('32,500');
	// 2 × 37,800 + 32,500.
	await expect(sheet.locator('input[name="amount"]')).toHaveValue('108,100');
	await sheet.getByLabel('Description').fill('Market');
	await sheet.getByRole('button', { name: 'Save movement' }).click();
	await expect(sheet).toBeHidden();

	const row = page.getByRole('row').filter({ hasText: 'Market' });
	await expect(row).toContainText('-$108,100');
	await row.getByLabel('Actions for Market').click();
	await row.getByRole('link', { name: 'Detail' }).click();
	await expect(page.getByRole('heading', { name: 'Detail', level: 1 })).toBeVisible();
	await expect(page.getByText('Rice 5 kg')).toBeVisible();
	await expect(page.getByText('Matches the total')).toBeVisible();

	// Adding a line the total doesn't include shows the difference.
	await page.getByRole('button', { name: 'Edit' }).click();
	await page.getByRole('button', { name: 'Add product' }).click();
	await page.getByLabel('Product', { exact: true }).nth(2).fill('Bread');
	await page.getByLabel('Unit price', { exact: true }).nth(2).fill('5,000');
	await expect(page.getByText("Doesn't match")).toBeVisible();
	await page.getByRole('button', { name: 'Save detail' }).click();
	await expect(page.getByText('Bread')).toBeVisible();
});
