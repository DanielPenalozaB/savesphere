import {
	SUPPORTED_CURRENCIES,
	type CreateGoalAllocationInput,
	type CreateGoalInput
} from '@savesphere/contracts';
import { parseAmount } from '#lib/money.ts';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** An account id picked in a select, or undefined for "none". */
function accountField(data: FormData, name: string): string | undefined {
	const value = data.get(name);
	return typeof value === 'string' && UUID.test(value) ? value : undefined;
}

export type GoalFormError = 'name' | 'amount' | 'date' | 'account' | 'generic';

export function toGoalInput(
	data: FormData,
	locale: string,
	today: string
): { input: CreateGoalInput } | { error: GoalFormError } {
	const field = (name: string) => {
		const value = data.get(name);
		return typeof value === 'string' ? value.trim() : '';
	};
	const name = field('name');
	if (!name) return { error: 'name' };
	const currency =
		SUPPORTED_CURRENCIES.find((c) => c.code === field('currency'))?.code ??
		SUPPORTED_CURRENCIES[0].code;
	const targetMinor = parseAmount(field('target'), currency, locale);
	if (targetMinor === null) return { error: 'amount' };
	const targetDate = field('targetDate');
	if (targetDate && (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate) || targetDate <= today)) {
		return { error: 'date' };
	}
	return {
		input: {
			name,
			currency,
			targetMinor,
			targetDate: targetDate || undefined,
			accountId: accountField(data, 'accountId')
		}
	};
}

export type AllocationFormError = 'amount';

/**
 * "Add money" / "Take money out": a positive amount and a direction, in the goal's currency, and
 * optionally the account the money comes from or goes back to.
 */
export function toAllocationInput(
	data: FormData,
	currency: string,
	locale: string
): { input: CreateGoalAllocationInput } | { error: AllocationFormError } {
	const text = (name: string) => {
		const value = data.get(name);
		return typeof value === 'string' ? value.trim() : '';
	};
	const amount = parseAmount(text('amount'), currency, locale);
	if (amount === null) return { error: 'amount' };
	const note = text('note');
	const counterAccountId = accountField(data, 'counterAccountId');
	return {
		input: {
			amountMinor: text('direction') === 'withdraw' ? -amount : amount,
			...(counterAccountId && { counterAccountId }),
			...(note && { note: note.slice(0, 200) })
		}
	};
}
