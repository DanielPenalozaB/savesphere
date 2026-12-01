import type { Budget, BudgetSpending, BudgetTransfer, UserSettings } from '@savesphere/contracts';
import { fail } from '@sveltejs/kit';
import { monthRange, zonedDate, zonedYearMonth } from '#lib/dates.ts';
import { serverApi } from '#lib/server/api.ts';
import { formatLocale } from '#lib/locale.ts';
import { parseAmount } from '#lib/money.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { settings } = await event.parent();
	const api = serverApi(event);
	// One monthly budget per user for now; the API already supports several.
	const [budget] = await api.get<Budget[]>('/budgets');
	if (!budget) return { budget: null, spending: null, today: null };

	const tz = settings.timezone;
	const month = zonedYearMonth(new Date(), tz);
	const range = monthRange(month.year, month.month, tz);
	const today = zonedDate(new Date(), tz);
	const [spending, transfers] = await Promise.all([
		api.get<BudgetSpending>(`/budgets/${budget.id}/spending?${new URLSearchParams(range)}`),
		api.get<BudgetTransfer[]>(`/budgets/${budget.id}/transfers?month=${today.slice(0, 7)}`)
	]);
	return { budget, spending, transfers, today };
};

const field = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim() : '';
};

export type MoveError = 'envelopes' | 'amount' | 'too_much' | 'generic';

export const actions: Actions = {
	/** Moves part of an envelope's limit to another, for this month. */
	move: async (event) => {
		const data = await event.request.formData();
		const api = serverApi(event);
		const [settings, [budget]] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Budget[]>('/budgets')
		]);
		const fromCategoryId = field(data, 'from');
		const toCategoryId = field(data, 'to');
		if (!budget || !fromCategoryId || !toCategoryId || fromCategoryId === toCategoryId) {
			return fail(400, { move: true, error: 'envelopes' as MoveError });
		}
		const amountMinor = parseAmount(
			field(data, 'amount'),
			budget.currency,
			formatLocale(getLocale(), settings.locale)
		);
		if (amountMinor === null || amountMinor <= 0) {
			return fail(400, { move: true, error: 'amount' as MoveError });
		}
		try {
			await api.post(`/budgets/${budget.id}/transfers`, {
				fromCategoryId,
				toCategoryId,
				amountMinor,
				month: zonedDate(new Date(), settings.timezone).slice(0, 7),
				note: field(data, 'note') || undefined
			});
		} catch (error) {
			const status = (error as { status?: number }).status;
			return fail(status ?? 500, {
				move: true,
				error: (status === 422 ? 'too_much' : 'generic') as MoveError
			});
		}
		return { moved: true as const };
	},

	/** Undoes a move. */
	undoMove: async (event) => {
		const id = field(await event.request.formData(), 'id');
		const api = serverApi(event);
		const [budget] = await api.get<Budget[]>('/budgets');
		try {
			if (!budget || !/^[0-9a-f-]{36}$/i.test(id)) throw new Error('invalid');
			await api.delete(`/budgets/${budget.id}/transfers/${id}`);
		} catch {
			return fail(400, { undo: true });
		}
		return { undone: true as const };
	}
};
