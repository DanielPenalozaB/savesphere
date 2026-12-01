import { fail } from '@sveltejs/kit';
import type {
	Account,
	Budget,
	BudgetSpending,
	Projection,
	PurchaseSimulation,
	UserSettings
} from '@savesphere/contracts';
import { monthRange, zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { parseAmount } from '#lib/money.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import { envelopeFor, readPurchaseForm, toSimulateInput } from '#lib/server/purchase-form.ts';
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
	},

	/**
	 * "Can I afford it?": simulates a purchase on the projection (nothing is saved). With a
	 * category, also what it does to that envelope of this month's budget.
	 */
	simulate: async (event) => {
		const api = serverApi(event);
		const values = readPurchaseForm(await event.request.formData());
		const [settings, accounts] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts')
		]);
		const today = zonedDate(new Date(), settings.timezone);
		const result = toSimulateInput(values, {
			accounts: accounts.filter((a) => !a.archivedAt),
			locale: formatLocale(getLocale(), settings.locale),
			today
		});
		if ('error' in result) return fail(400, { purchase: values, purchaseError: result.error });

		let simulation: PurchaseSimulation;
		try {
			simulation = await api.post<PurchaseSimulation>('/planning/simulate', result.input);
		} catch {
			return fail(500, { purchase: values, purchaseError: 'generic' as const });
		}

		let envelope: { limitMinor: number; spentMinor: number } | null = null;
		// Only this month's purchases count against this month's envelope.
		if (values.categoryId && result.input.on.slice(0, 7) === today.slice(0, 7)) {
			const found = envelopeFor(
				await api.get<Budget[]>('/budgets'),
				values.categoryId,
				simulation.currency,
				today
			);
			if (found) {
				const [year, month] = today.split('-').map(Number) as [number, number];
				const { from, to } = monthRange(year, month, settings.timezone);
				const spending = await api.get<BudgetSpending>(
					`/budgets/${found.budget.id}/spending?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
				);
				envelope = {
					limitMinor: found.limitMinor,
					spentMinor:
						spending.envelopes.find((e) => e.categoryId === values.categoryId)?.spentMinor ?? 0
				};
			}
		}
		return { purchase: values, simulation, envelope, priceMinor: result.input.priceMinor };
	}
};
