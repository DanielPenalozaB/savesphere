import type { Transaction, TransactionItems, UserSettings } from '@savesphere/contracts';
import { error, fail } from '@sveltejs/kit';
import { ApiError } from '#lib/api/client.ts';
import { formatLocale } from '#lib/locale.ts';
import { formatMoney } from '#lib/money.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import { readItemsForm, toItemsInput, type ItemFormLine } from '#lib/server/items-form.ts';
import type { Actions, PageServerLoad } from './$types';

type Event = Pick<Parameters<PageServerLoad>[0], 'fetch' | 'params'>;

/** The expense, or a 404 when it's someone else's, deleted or not an expense. */
async function expense(event: Event): Promise<Transaction> {
	try {
		const tx = await serverApi(event).get<Transaction>(`/transactions/${event.params.id}`);
		if (tx.kind !== 'expense') error(404);
		return tx;
	} catch (cause) {
		if (cause instanceof ApiError && (cause.status === 404 || cause.status === 422)) error(404);
		throw cause;
	}
}

export const load: PageServerLoad = async (event) => {
	const { locale } = await event.parent();
	const tx = await expense(event);
	const detail = await serverApi(event).get<TransactionItems | null>(
		`/transactions/${tx.id}/items`
	);
	const lines: ItemFormLine[] = detail
		? detail.items.map((item) => ({
				label: item.label,
				quantity: item.quantity === 1 ? '' : String(item.quantity),
				amount: formatMoney(item.unitPriceMinor, detail.currency, locale, { plain: true })
			}))
		: [];
	return { tx, detail, lines };
};

export const actions: Actions = {
	save: async (event) => {
		const lines = readItemsForm(await event.request.formData());
		const api = serverApi(event);
		const [tx, settings] = await Promise.all([
			expense(event),
			api.get<UserSettings>('/me/settings')
		]);
		const { currency } = await api.get<{ currency: string }>(
			`/accounts/${tx.entries[0]!.accountId}`
		);
		const result = toItemsInput(lines, {
			currency,
			locale: formatLocale(getLocale(), settings.locale)
		});
		if ('error' in result) return fail(400, { lines, error: result.error });
		try {
			await api.put(`/transactions/${tx.id}/items`, result.input);
		} catch {
			return fail(500, { lines, error: 'generic' as const });
		}
		return { saved: true as const };
	},

	delete: async (event) => {
		const tx = await expense(event);
		try {
			await serverApi(event).delete(`/transactions/${tx.id}/items`);
		} catch {
			return fail(500, { error: 'generic' as const });
		}
		return { deleted: true as const };
	}
};
