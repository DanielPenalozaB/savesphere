import type { Account, Category, Transaction, UserSettings } from '@savesphere/contracts';
import { error, fail, redirect } from '@sveltejs/kit';
import { ApiError } from '#lib/api/client.ts';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import {
	readTransactionForm,
	toFormValues,
	toTransactionInput
} from '#lib/server/transaction-form.ts';
import type { Actions, PageServerLoad } from './$types';

/** Loads the movement, or a 404 when it's someone else's, deleted, or a balance adjustment. */
async function movement(
	event: Pick<Parameters<PageServerLoad>[0], 'fetch' | 'params'>
): Promise<Transaction> {
	try {
		const tx = await serverApi(event).get<Transaction>(`/transactions/${event.params.id}`);
		if (tx.kind === 'adjustment') error(404);
		return tx;
	} catch (cause) {
		if (cause instanceof ApiError && (cause.status === 404 || cause.status === 422)) error(404);
		throw cause;
	}
}

export const load: PageServerLoad = async (event) => {
	const { settings, accounts } = await event.parent();
	const tx = await movement(event);
	return {
		tx,
		today: zonedDate(new Date(), settings.timezone),
		values: toFormValues(tx, {
			accounts,
			locale: formatLocale(getLocale(), settings.locale),
			timeZone: settings.timezone
		})
	};
};

export const actions: Actions = {
	default: async (event) => {
		const api = serverApi(event);
		const values = readTransactionForm(await event.request.formData());
		const [tx, settings, accounts, categories] = await Promise.all([
			movement(event),
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts'),
			api.get<Category[]>('/categories')
		]);

		const result = toTransactionInput(values, {
			accounts,
			categories,
			locale: formatLocale(getLocale(), settings.locale),
			timeZone: settings.timezone,
			original: {
				date: zonedDate(new Date(tx.occurredAt), settings.timezone),
				occurredAt: tx.occurredAt
			}
		});
		if ('error' in result) return fail(400, { values, error: result.error });

		try {
			await api.put(`/transactions/${tx.id}`, {
				...result.input,
				clientRef: undefined,
				note: tx.note ?? undefined
			});
		} catch {
			return fail(500, { values, error: 'generic' as const });
		}
		redirect(303, '/activity');
	}
};
