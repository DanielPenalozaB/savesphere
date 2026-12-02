import { fail } from '@sveltejs/kit';
import type {
	Account,
	AccountTerms,
	Budget,
	BudgetSpending,
	MonthPlan,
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
	const { settings, accounts } = await event.parent();
	const today = zonedDate(new Date(), settings.timezone);
	const api = serverApi(event);
	// The month breakdown's month (`?month=2027-01`), this one by default.
	const asked = event.url.searchParams.get('month') ?? '';
	const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : today.slice(0, 7);
	const [projection, monthPlan, cardTerms] = await Promise.all([
		api.get<Projection>(
			`/planning/projection?today=${today}&days=${HORIZON}&commitments=${event.url.searchParams.get('commitments') === '1'}`
		),
		api.get<MonthPlan>(`/planning/month?today=${today}&month=${month}`),
		// Each card's E.A. rate, to show and use for purchases in several payments.
		Promise.all(
			accounts
				.filter((a) => a.kind === 'credit_card')
				.map(async (a) => {
					const terms = await api.get<AccountTerms | null>(`/accounts/${a.id}/terms`);
					return [a.id, terms?.annualRatePpm ?? null] as const;
				})
		)
	]);
	return {
		projection,
		monthPlan,
		cardRates: Object.fromEntries(cardTerms) as Record<string, number | null>
	};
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
			today,
			// On the same projection as the chart.
			commitments: event.url.searchParams.get('commitments') === '1'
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
