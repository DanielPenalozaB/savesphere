import { expect, test } from './fixtures';

test('try a purchase on the projection before making it', async ({ page, user }) => {
	await user.api.patch('/api/me/settings', {
		data: { baseCurrency: 'COP', cushionMinor: 50_000_000 }
	});
	const account = await user.api.post('/api/accounts', {
		data: { name: 'Nómina', kind: 'checking', currency: 'COP', openingBalanceMinor: 100_000_000 }
	});
	expect(account.ok()).toBe(true);

	await page.goto('/planning');
	const dialog = page.getByRole('dialog', { name: 'Can I afford it?' });
	await page.getByRole('button', { name: 'Can I afford it?' }).click();
	await dialog.getByLabel('What do you want to buy?').fill('Headphones');
	await dialog.getByLabel('Price').fill('300,000');
	await dialog.getByRole('button', { name: 'Calculate' }).click();
	// The dialog closes and the verdict sits above the chart: 1,000,000 − 300,000 stays above
	// the 500,000 cushion.
	await expect(dialog).toBeHidden();
	await expect(page.getByText('You can afford it')).toBeVisible();
	await expect(page.getByText('With the purchase')).toBeVisible();

	await page.getByRole('button', { name: 'Can I afford it?' }).click();
	await dialog.getByLabel('Price').fill('900,000');
	await dialog.getByRole('button', { name: 'Calculate' }).click();
	// No income coming: no later day helps.
	await expect(page.getByText('Not recommended')).toBeVisible();

	await page.getByRole('button', { name: 'Clear simulation' }).click();
	await expect(page.getByText('With the purchase')).toBeHidden();
});
