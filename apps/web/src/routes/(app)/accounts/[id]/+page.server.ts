import type { Account, AccountCharge, AccountTerms, UserSettings } from '@savesphere/contracts';
import { error, fail, type RequestEvent } from '@sveltejs/kit';
import { ApiError } from '#lib/api/client.ts';
import { hasGmf } from '#lib/account-terms.ts';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import { toChargeInput, toTermsInput } from '#lib/server/terms-form.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const api = serverApi(event);
	const id = event.params.id;
	try {
		const [account, terms, charges] = await Promise.all([
			api.get<Account>(`/accounts/${id}`),
			api.get<AccountTerms | null>(`/accounts/${id}/terms`),
			api.get<AccountCharge[]>(`/accounts/${id}/charges`)
		]);
		return { account, terms, charges };
	} catch (cause) {
		// Unknown ids and other users' accounts both look like "not found".
		if (cause instanceof ApiError && (cause.status === 404 || cause.status === 400)) error(404);
		throw cause;
	}
};

async function context(event: RequestEvent) {
	const api = serverApi(event);
	const [settings, account] = await Promise.all([
		api.get<UserSettings>('/me/settings'),
		api.get<Account>(`/accounts/${event.params.id}`)
	]);
	return { api, settings, account, locale: formatLocale(getLocale(), settings.locale) };
}

const chargeId = (data: FormData) => {
	const value = data.get('chargeId');
	return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
};

export const actions: Actions = {
	terms: async (event) => {
		const { api, account, locale } = await context(event);
		const data = await event.request.formData();
		const result = toTermsInput(data, account.kind, account.currency, locale);
		if ('error' in result) return fail(400, { action: 'terms' as const, error: result.error });
		try {
			await api.put(`/accounts/${account.id}/terms`, result.input);
			const gmfExempt = data.get('gmfExempt') === 'on';
			if (hasGmf(account.kind) && gmfExempt !== account.gmfExempt) {
				await api.patch(`/accounts/${account.id}`, { gmfExempt });
			}
		} catch {
			return fail(500, { action: 'terms' as const, error: 'generic' as const });
		}
		return { action: 'terms' as const, saved: true };
	},

	addCharge: async (event) => {
		const { api, account, locale } = await context(event);
		const result = toChargeInput(await event.request.formData(), account.currency, locale);
		if ('error' in result) return fail(400, { action: 'charge' as const, error: result.error });
		try {
			await api.post(`/accounts/${account.id}/charges`, result.input);
		} catch {
			return fail(500, { action: 'charge' as const, error: 'generic' as const });
		}
		return { action: 'charge' as const, saved: true };
	},

	/** Marks a charge as cancelled today, or active again. */
	toggleCharge: async (event) => {
		const { api, account, settings } = await context(event);
		const data = await event.request.formData();
		const id = chargeId(data);
		if (!id) return fail(400, { action: 'toggle' as const });
		const cancelledOn =
			data.get('cancel') === 'true' ? zonedDate(new Date(), settings.timezone) : null;
		await api.patch(`/accounts/${account.id}/charges/${id}`, { cancelledOn });
		return { action: 'toggle' as const, saved: true };
	},

	deleteCharge: async (event) => {
		const id = chargeId(await event.request.formData());
		if (!id) return fail(400, { action: 'delete' as const });
		await serverApi(event).delete(`/accounts/${event.params.id}/charges/${id}`);
		return { action: 'delete' as const, saved: true };
	}
};
