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
	// The verdict shows in the dialog, beside the inputs: 1,000,000 − 300,000 stays above the
	// 500,000 cushion. Closed, it stays above the chart, with the purchase on it.
	await expect(dialog.getByText('You can afford it')).toBeVisible();
	await dialog.getByRole('button', { name: 'Close' }).click();
	await expect(dialog).toBeHidden();
	// The closed dialog keeps its copy: only the one above the chart is visible.
	await expect(page.getByText('You can afford it').filter({ visible: true })).toBeVisible();
	await expect(page.getByText('With the purchase')).toBeVisible();

	await page.getByRole('button', { name: 'Can I afford it?' }).click();
	await dialog.getByLabel('Price').fill('900,000');
	await dialog.getByRole('button', { name: 'Calculate' }).click();
	// No income coming: no later day helps.
	await expect(dialog.getByText('Not recommended')).toBeVisible();
	await dialog.getByRole('button', { name: 'Close' }).click();

	await page.getByRole('button', { name: 'Clear simulation' }).click();
	await expect(page.getByText('With the purchase')).toBeHidden();
});

test('see where a month of income goes, without losing the projection', async ({ page, user }) => {
	await user.api.patch('/api/me/settings', { data: { baseCurrency: 'COP' } });
	const account = await user.api.post('/api/accounts', {
		data: { name: 'Nómina', kind: 'checking', currency: 'COP', openingBalanceMinor: 100_000_000 }
	});
	expect(account.ok()).toBe(true);

	await page.goto('/planning');
	await expect(page.getByRole('tab', { name: 'Projection' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
	await page.getByRole('tab', { name: 'Month breakdown' }).click();
	await expect(page).toHaveURL(/view=month/);
	const panel = page.getByRole('tabpanel', { name: 'Month breakdown' });
	await expect(panel.getByText('Free to spend')).toBeVisible();
	await expect(panel.getByText('No monthly budget this month')).toBeVisible();

	// "Can I afford it?" goes back to the projection.
	await page.getByRole('button', { name: 'Can I afford it?' }).click();
	await expect(page.getByRole('dialog', { name: 'Can I afford it?' })).toBeVisible();
	await expect(page.getByRole('tab', { name: 'Projection' })).toHaveAttribute(
		'aria-selected',
		'true'
	);
});
