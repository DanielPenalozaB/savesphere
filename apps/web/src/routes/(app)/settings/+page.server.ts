import { fail, redirect } from '@sveltejs/kit';
import { serverApi } from '#lib/server/api.ts';
import { rememberLanguage } from '#lib/server/language.ts';
import { toLocaleSettings } from '#lib/server/settings-form.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	locale: async (event) => {
		const result = toLocaleSettings(await event.request.formData());
		if (!result) return fail(400, { error: 'invalid' as const });
		try {
			await serverApi(event).patch('/me/settings', { locale: result.locale });
		} catch {
			return fail(500, { error: 'generic' as const });
		}
		rememberLanguage(event.cookies, result.language);
		// A full page load, so everything renders in the new language.
		redirect(303, '/settings?saved');
	}
};
