import {
	accountKind,
	SUPPORTED_CURRENCIES,
	type Account,
	type CreateAccountInput,
	type UpdateAccountInput
} from '@savesphere/contracts';
import { parseAmount } from '#lib/money.ts';

export type AccountFormError = 'name' | 'amount' | 'duplicate' | 'generic';

export function toAccountInput(
	data: FormData,
	locale: string
): { input: CreateAccountInput } | { error: AccountFormError } {
	const field = (name: string) => {
		const value = data.get(name);
		return typeof value === 'string' ? value.trim() : '';
	};
	const name = field('name');
	if (!name) return { error: 'name' };
	const kind = accountKind.safeParse(field('kind')).data ?? 'other';
	const currency =
		SUPPORTED_CURRENCIES.find((c) => c.code === field('currency'))?.code ??
		SUPPORTED_CURRENCIES[0].code;

	const opening = field('opening');
	let openingBalanceMinor: number | undefined;
	if (opening && !/^0+([.,]0+)?$/.test(opening)) {
		const parsed = parseAmount(opening, currency, locale);
		if (parsed === null) return { error: 'amount' };
		// Credit cards and loans start owing money.
		openingBalanceMinor = kind === 'credit_card' || kind === 'loan' ? -parsed : parsed;
	}
	return {
		input: { name, kind, currency, includeInTotals: true, gmfExempt: false, openingBalanceMinor }
	};
}

export type AccountEditError = 'name';

/** Name, type and whether the account counts in the totals. */
export function toAccountEdit(
	data: FormData
): { input: UpdateAccountInput } | { error: AccountEditError } {
	const value = data.get('name');
	const name = typeof value === 'string' ? value.trim().slice(0, 80) : '';
	if (!name) return { error: 'name' };
	const kind = accountKind.safeParse(data.get('kind')).data;
	return {
		input: { name, ...(kind && { kind }), includeInTotals: data.get('includeInTotals') === 'on' }
	};
}

export type AdjustmentError = 'amount' | 'same';

/**
 * "What does your bank show?" → the adjustment that brings the balance there. For debts the
 * user types what they owe, as a positive amount.
 */
export function toAdjustment(
	data: FormData,
	account: Pick<Account, 'kind' | 'currency' | 'balanceMinor'>,
	locale: string
): { amountMinor: number } | { error: AdjustmentError } {
	const value = data.get('balance');
	const text = typeof value === 'string' ? value.trim() : '';
	const zero = /^0+([.,]0+)?$/.test(text);
	const parsed = zero ? 0 : parseAmount(text, account.currency, locale);
	if (parsed === null) return { error: 'amount' };
	const debt = account.kind === 'credit_card' || account.kind === 'loan';
	const target = debt ? -parsed : parsed;
	const amountMinor = target - account.balanceMinor;
	return amountMinor === 0 ? { error: 'same' } : { amountMinor };
}
