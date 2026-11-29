import type { Account, Category, UserSettings } from '@savesphere/contracts';
import { fail, redirect } from '@sveltejs/kit';
import { ApiError } from '#lib/api/client.ts';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import { toRecurringInput } from '#lib/server/recurring-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ parent }) => {
	const { settings } = await parent();
	return { today: zonedDate(new Date(), settings.timezone) };
};

export const actions: Actions = {
	default: async (event) => {
		const api = serverApi(event);
		const [settings, accounts, categories] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts'),
			api.get<Category[]>('/categories')
		]);
		const result = toRecurringInput(
			await event.request.formData(),
			accounts,
			categories,
			formatLocale(getLocale(), settings.locale)
		);
		if ('error' in result) return fail(400, { error: result.error });
		try {
			await api.post('/recurring', result.input);
		} catch (cause) {
			const invalid = cause instanceof ApiError && cause.code === 'VALIDATION_FAILED';
			return fail(invalid ? 400 : 500, { error: 'generic' as const });
		}
		redirect(303, '/subscriptions');
	}
};
