import type { Account, Category, CreateTransactionInput, Transaction } from '@savesphere/contracts';
import { zonedDate, zonedTimeToUtc } from '#lib/dates.ts';
import { formatMoney, parseAmount } from '#lib/money.ts';
import { readItemsForm, type ItemFormLine } from '#lib/server/items-form.ts';
import { readPayslipForm, type PayslipFormValues } from '#lib/server/payslip-form.ts';

export type TransactionFormError =
	'amount' | 'account' | 'category' | 'same_account' | 'amount_received' | 'payslip' | 'items';

/** What the form sends back after a failed submit, so nothing the user typed is lost. */
export interface TransactionFormValues {
	kind: 'expense' | 'income' | 'transfer';
	amount: string;
	amountReceived: string;
	accountId: string;
	toAccountId: string;
	categoryId: string;
	date: string;
	description: string;
	clientRef: string;
	/** An income recorded with its payslip: its amount is the payslip's net. */
	payslip?: PayslipFormValues | null;
	/** An expense recorded with its detail: its amount is the sum. */
	items?: ItemFormLine[] | null;
}

interface Context {
	accounts: Pick<Account, 'id' | 'currency'>[];
	categories: Pick<Category, 'id' | 'kind'>[];
	locale: string;
	timeZone: string;
	now?: Date;
	/** When editing: the movement's day and time, kept if the day doesn't change. */
	original?: { date: string; occurredAt: string };
}

const text = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim() : '';
};

export function readTransactionForm(data: FormData): TransactionFormValues {
	const kind = text(data, 'kind');
	return {
		kind: kind === 'income' || kind === 'transfer' ? kind : 'expense',
		amount: text(data, 'amount'),
		amountReceived: text(data, 'amountReceived'),
		accountId: text(data, 'accountId'),
		toAccountId: text(data, 'toAccountId'),
		categoryId: text(data, 'categoryId'),
		date: text(data, 'date'),
		description: text(data, 'description'),
		clientRef: text(data, 'clientRef'),
		payslip: kind === 'income' && data.get('withPayslip') === 'on' ? readPayslipForm(data) : null,
		items: kind === 'expense' && data.get('withItems') === 'on' ? readItemsForm(data) : null
	};
}

/**
 * Validates the "Record movement" form and turns it into an API request. Amounts are parsed with
 * the user's locale and the account's currency; dates are calendar days in the user's time zone
 * (today keeps the current time, so the newest movement sorts first).
 */
export function toTransactionInput(
	values: TransactionFormValues,
	{ accounts, categories, locale, timeZone, now = new Date(), original }: Context
): { input: CreateTransactionInput } | { error: TransactionFormError } {
	const account = accounts.find((candidate) => candidate.id === values.accountId);
	if (!account) return { error: 'account' };
	const amountMinor = parseAmount(values.amount, account.currency, locale);
	if (amountMinor === null) return { error: 'amount' };

	const today = zonedDate(now, timeZone);
	const occurredAt =
		original && (values.date === original.date || values.date === '')
			? original.occurredAt
			: !/^\d{4}-\d{2}-\d{2}$/.test(values.date) || values.date === today
				? now.toISOString()
				: zonedTimeToUtc(values.date, '12:00', timeZone).toISOString();
	const common = {
		occurredAt,
		description: values.description || undefined,
		clientRef: /^[0-9a-f-]{36}$/i.test(values.clientRef) ? values.clientRef : undefined
	};

	if (values.kind === 'transfer') {
		const to = accounts.find((candidate) => candidate.id === values.toAccountId);
		if (!to) return { error: 'account' };
		if (to.id === account.id) return { error: 'same_account' };
		let toAmountMinor: number | undefined;
		if (to.currency !== account.currency) {
			toAmountMinor = parseAmount(values.amountReceived, to.currency, locale) ?? undefined;
			if (toAmountMinor === undefined) return { error: 'amount_received' };
		}
		return {
			input: {
				kind: 'transfer',
				fromAccountId: account.id,
				toAccountId: to.id,
				amountMinor,
				toAmountMinor,
				...common
			}
		};
	}

	const category = categories.find((candidate) => candidate.id === values.categoryId);
	if (!category || category.kind !== values.kind) return { error: 'category' };
	return {
		input: {
			kind: values.kind,
			accountId: account.id,
			categoryId: category.id,
			amountMinor,
			...common
		}
	};
}

/**
 * A saved movement as form values, to edit it: amounts as the user would type them, the day in
 * their time zone. Balance adjustments aren't edited with this form (null).
 */
export function toFormValues(
	tx: Transaction,
	{ accounts, locale, timeZone }: Pick<Context, 'accounts' | 'locale' | 'timeZone'>
): TransactionFormValues | null {
	if (tx.kind === 'adjustment') return null;
	const plain = (amountMinor: number, accountId: string | undefined) => {
		const currency = accounts.find((a) => a.id === accountId)?.currency ?? 'USD';
		return formatMoney(Math.abs(amountMinor), currency, locale, { plain: true });
	};
	const from = tx.entries.find((e) => e.amountMinor < 0) ?? tx.entries[0];
	const to = tx.entries.find((e) => e.amountMinor > 0);
	const transfer = tx.kind === 'transfer';
	const crossCurrency =
		transfer &&
		accounts.find((a) => a.id === from?.accountId)?.currency !==
			accounts.find((a) => a.id === to?.accountId)?.currency;
	return {
		kind: tx.kind,
		amount: plain(from?.amountMinor ?? 0, from?.accountId),
		amountReceived: crossCurrency && to ? plain(to.amountMinor, to.accountId) : '',
		accountId: (transfer ? from?.accountId : tx.entries[0]?.accountId) ?? '',
		toAccountId: transfer ? (to?.accountId ?? '') : '',
		categoryId: tx.categoryId ?? '',
		date: zonedDate(new Date(tx.occurredAt), timeZone),
		description: tx.description ?? '',
		clientRef: ''
	};
}
