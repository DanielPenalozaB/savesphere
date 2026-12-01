import type { Account, Budget, SimulatePurchaseInput } from '@savesphere/contracts';
import { parseAmount } from '#lib/money.ts';

export type PurchaseFormError = 'item' | 'amount' | 'account' | 'date';

/** What the "Can I afford it?" form sends back, so nothing typed is lost. */
export interface PurchaseFormValues {
	itemName: string;
	price: string;
	accountId: string;
	categoryId: string;
	on: string;
	installments: string;
}

const text = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim() : '';
};

export function readPurchaseForm(data: FormData): PurchaseFormValues {
	return {
		itemName: text(data, 'itemName'),
		price: text(data, 'price'),
		accountId: text(data, 'accountId'),
		categoryId: text(data, 'categoryId'),
		on: text(data, 'on'),
		installments: text(data, 'installments')
	};
}

/** Validates the form and turns it into a simulation request (price in the account's currency). */
export function toSimulateInput(
	values: PurchaseFormValues,
	{
		accounts,
		locale,
		today
	}: { accounts: Pick<Account, 'id' | 'currency'>[]; locale: string; today: string }
): { input: SimulatePurchaseInput } | { error: PurchaseFormError } {
	const itemName = values.itemName.slice(0, 80);
	if (!itemName) return { error: 'item' };
	const account = accounts.find((a) => a.id === values.accountId);
	if (!account) return { error: 'account' };
	const priceMinor = parseAmount(values.price, account.currency, locale);
	if (priceMinor === null) return { error: 'amount' };
	const on = values.on || today;
	if (!/^\d{4}-\d{2}-\d{2}$/.test(on) || on < today) return { error: 'date' };
	const installments = Math.min(24, Math.max(1, Number.parseInt(values.installments, 10) || 1));
	return { input: { today, itemName, priceMinor, accountId: account.id, on, installments } };
}

/** The envelope a purchase would land in: the active budget that has a limit for its category. */
export function envelopeFor(
	budgets: Budget[],
	categoryId: string,
	currency: string,
	today: string
): { budget: Budget; limitMinor: number } | null {
	for (const budget of budgets) {
		if (budget.currency !== currency || budget.startsOn > today) continue;
		if (budget.endsOn !== null && budget.endsOn < today) continue;
		const limit = budget.limits.find((l) => l.categoryId === categoryId);
		if (limit) return { budget, limitMinor: limit.limitMinor };
	}
	return null;
}
