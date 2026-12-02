import { expect, test } from './fixtures';

test('pay a card off from the debts plan and see it done', async ({ page, user }) => {
	await user.api.patch('/api/me/settings', { data: { baseCurrency: 'COP' } });
	const account = async (data: Record<string, unknown>) => {
		const res = await user.api.post('/api/accounts', { data: { currency: 'COP', ...data } });
		expect(res.ok()).toBe(true);
		return (await res.json()).data.id as string;
	};
	await account({ name: 'Nómina', kind: 'checking', openingBalanceMinor: 500_000_000 });
	const card = await account({
		name: 'Visa',
		kind: 'credit_card',
		openingBalanceMinor: -80_000_000
	});
	await account({ name: 'Family loan', kind: 'loan', openingBalanceMinor: -150_000_000 });
	expect(
		(
			await user.api.put(`/api/accounts/${card}/terms`, {
				data: { minimumPaymentMinor: 10_000_000, paymentDueDay: 10, annualRatePpm: 280_000 }
			})
		).ok()
	).toBe(true);

	await page.goto('/debts');
	await expect(page.getByRole('heading', { name: 'Debts', level: 1 })).toBeVisible();
	// Both debts are in the plan, the smaller one first.
	const plan = page.getByRole('region', { name: "Your plan's order" });
	await expect(plan.getByRole('heading', { level: 3 })).toHaveText(['Visa', 'Family loan']);

	// The calendar lists the plan's payments, to which debt each one goes.
	const calendar = page.getByRole('region', { name: 'Payment calendar' });
	const agenda = calendar.getByRole('list', { name: 'Day by day' });
	await expect(agenda.getByText('Extra payment', { exact: true }).first()).toBeVisible();
	await expect(agenda.getByText('Visa').first()).toBeVisible();

	// The user's order: the loan first.
	await page.getByRole('button', { name: 'Move Family loan up' }).click();
	await expect(plan.getByRole('heading', { level: 3 })).toHaveText(['Family loan', 'Visa']);

	// Pay the card off.
	await plan
		.getByRole('listitem')
		.filter({ hasText: 'Visa' })
		.getByRole('button', { name: 'Record payment' })
		.click();
	const dialog = page.getByRole('dialog', { name: 'Pay Visa' });
	await dialog.getByRole('button', { name: /Pay it all/ }).click();
	await dialog.getByRole('button', { name: 'Record payment' }).click();
	await expect(dialog).toBeHidden();

	const paid = page.getByRole('region', { name: 'Paid off' });
	await expect(paid.getByText('Visa')).toBeVisible();
	await expect(
		paid.getByText('Nothing else comes from it: no more payments or interest.')
	).toBeVisible();
	await expect(plan.getByRole('heading', { level: 3 })).toHaveText(['Family loan']);
});
