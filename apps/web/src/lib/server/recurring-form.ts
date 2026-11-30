import type {
	Account,
	CadenceInput,
	Category,
	CreateRecurringInput,
	RecurringKind
} from '@savesphere/contracts';
import { parseAmount } from '#lib/money.ts';

export type RecurringFormError =
	'description' | 'amount' | 'account' | 'category' | 'cadence' | 'date' | 'generic';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

function integer(value: string, min: number, max: number): number | null {
	if (!/^\d{1,2}$/.test(value)) return null;
	const number = Number(value);
	return number >= min && number <= max ? number : null;
}

/**
 * Reads the recurring item form. The amount is parsed in the chosen account's currency, and the
 * category must match the kind.
 */
export function toRecurringInput(
	data: FormData,
	accounts: readonly Account[],
	categories: readonly Category[],
	locale: string
): { input: CreateRecurringInput } | { error: RecurringFormError } {
	const text = (name: string) => {
		const value = data.get(name);
		return typeof value === 'string' ? value.trim() : '';
	};
	const kind: RecurringKind = text('kind') === 'income' ? 'income' : 'expense';
	const description = text('description').slice(0, 80);
	if (!description) return { error: 'description' };

	const account = accounts.find((a) => a.id === text('accountId') && !a.archivedAt);
	if (!account) return { error: 'account' };
	const amountMinor = parseAmount(text('amount'), account.currency, locale);
	if (amountMinor === null) return { error: 'amount' };
	const category = categories.find((c) => c.id === text('categoryId') && c.kind === kind);
	if (!category) return { error: 'category' };

	const interval = integer(text('interval') || '1', 1, 99);
	if (interval === null) return { error: 'cadence' };
	let cadence: CadenceInput;
	const frequency = text('frequency');
	if (frequency === 'weekly') {
		const weekday = integer(text('weekday'), 0, 6);
		if (weekday === null) return { error: 'cadence' };
		cadence = { frequency, interval, weekday };
	} else if (frequency === 'monthly' && text('monthlyBy') === 'weekday') {
		const weekday = integer(text('weekday'), 0, 6);
		const week = Number(text('weekOfMonth'));
		if (weekday === null || ![1, 2, 3, 4, -1].includes(week)) return { error: 'cadence' };
		cadence = { frequency, interval, weekday, weekOfMonth: week as 1 | 2 | 3 | 4 | -1 };
	} else {
		const dayOfMonth = integer(text('dayOfMonth'), 1, 31);
		if (dayOfMonth === null) return { error: 'cadence' };
		if (frequency === 'yearly') {
			const months = [
				...new Set(data.getAll('months').map((value) => integer(String(value), 1, 12)))
			].filter((month): month is number => month !== null);
			if (months.length === 0) return { error: 'cadence' };
			cadence = { frequency, interval, dayOfMonth, months: months.sort((a, b) => a - b) };
		} else {
			cadence = { frequency: 'monthly', interval, dayOfMonth };
		}
	}

	const startsOn = text('startsOn');
	const endsOn = text('endsOn');
	if (!DATE.test(startsOn) || (endsOn && (!DATE.test(endsOn) || endsOn < startsOn))) {
		return { error: 'date' };
	}

	const websiteUrl = text('websiteUrl');
	return {
		input: {
			kind,
			description,
			amountMinor,
			accountId: account.id,
			categoryId: category.id,
			cadence,
			startsOn,
			...(endsOn && { endsOn }),
			...(/^https?:\/\/\S+$/.test(websiteUrl) && { websiteUrl }),
			autoPost: data.get('autoPost') === 'on'
		}
	};
}
