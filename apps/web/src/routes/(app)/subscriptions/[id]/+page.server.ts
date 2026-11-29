import type { Account, Category, RecurringItem, UserSettings } from '@savesphere/contracts';
import { error, fail, redirect } from '@sveltejs/kit';
import { ApiError } from '#lib/api/client.ts';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import { toRecurringInput } from '#lib/server/recurring-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { settings } = await event.parent();
	const today = zonedDate(new Date(), settings.timezone);
	try {
		const item = await serverApi(event).get<RecurringItem>(
			`/recurring/${event.params.id}?today=${today}`
		);
		return { item, today };
	} catch (cause) {
		if (cause instanceof ApiError && (cause.status === 404 || cause.status === 400)) error(404);
		throw cause;
	}
};

export const actions: Actions = {
	default: async (event) => {
		const api = serverApi(event);
		const [settings, accounts, categories, item] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts'),
			api.get<Category[]>('/categories'),
			api.get<RecurringItem>(`/recurring/${event.params.id}`)
		]);
		const data = await event.request.formData();
		// The kind is fixed once created.
		data.set('kind', item.kind);
		const result = toRecurringInput(
			data,
			accounts,
			categories,
			formatLocale(getLocale(), settings.locale)
		);
		if ('error' in result) return fail(400, { error: result.error });
		const { description, amountMinor, accountId, categoryId, cadence, startsOn, endsOn, autoPost } =
			result.input;
		try {
			await api.patch(`/recurring/${item.id}`, {
				description,
				amountMinor,
				accountId,
				categoryId,
				cadence,
				startsOn,
				endsOn: endsOn ?? null,
				autoPost
			});
		} catch (cause) {
			const invalid = cause instanceof ApiError && cause.code === 'VALIDATION_FAILED';
			return fail(invalid ? 400 : 500, { error: 'generic' as const });
		}
		redirect(303, '/subscriptions');
	}
};
