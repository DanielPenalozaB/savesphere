import { fail, redirect } from '@sveltejs/kit';
import { serverApi } from '#lib/server/api.ts';
import { rememberLanguage } from '#lib/server/language.ts';
import { toLocaleSettings, toMoneySettings } from '#lib/server/settings-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	locale: async (event) => {
		const result = toLocaleSettings(await event.request.formData());
		if (!result) return fail(400, { action: 'locale' as const, error: 'invalid' as const });
		try {
			await serverApi(event).patch('/me/settings', { locale: result.locale });
		} catch {
			return fail(500, { action: 'locale' as const, error: 'generic' as const });
		}
		rememberLanguage(event.cookies, result.language);
		// A full page load, so everything renders in the new language.
		redirect(303, '/settings?saved');
	},

	money: async (event) => {
		const result = toMoneySettings(await event.request.formData());
		if (!result) return fail(400, { action: 'money' as const, error: 'invalid' as const });
		try {
			await serverApi(event).patch('/me/settings', result);
		} catch {
			return fail(500, { action: 'money' as const, error: 'generic' as const });
		}
		// Every page's totals depend on the currency, so reload them all.
		redirect(303, '/settings?saved');
	}
};
