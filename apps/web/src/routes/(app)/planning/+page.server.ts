import { fail } from '@sveltejs/kit';
import type { Projection, UserSettings } from '@savesphere/contracts';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { parseAmount } from '#lib/money.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

/** How far the projection looks ahead, in days. */
const HORIZON = 60;

export const load: PageServerLoad = async (event) => {
	const { settings } = await event.parent();
	const today = zonedDate(new Date(), settings.timezone);
	const projection = await serverApi(event).get<Projection>(
		`/planning/projection?today=${today}&days=${HORIZON}`
	);
	return { projection };
};

export const actions: Actions = {
	/** Sets the cushion, or goes back to the suggested one when `reset` is sent. */
	cushion: async (event) => {
		const data = await event.request.formData();
		const api = serverApi(event);
		let cushionMinor: number | null = null;
		if (!data.has('reset')) {
			const settings = await api.get<UserSettings>('/me/settings');
			const text = String(data.get('cushion') ?? '').trim();
			cushionMinor =
				text === '' || /^0+$/.test(text)
					? 0
					: parseAmount(text, settings.baseCurrency, formatLocale(getLocale(), settings.locale));
			if (cushionMinor === null) return fail(400, { error: 'amount' as const });
		}
		try {
			await api.patch('/me/settings', { cushionMinor });
		} catch {
			return fail(500, { error: 'generic' as const });
		}
		return { saved: true };
	}
};
