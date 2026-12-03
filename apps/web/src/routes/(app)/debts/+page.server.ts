import { fail } from '@sveltejs/kit';
import {
	isDebtKind,
	type Account,
	type DebtPlanDto,
	type UserSettings
} from '@savesphere/contracts';
import { zonedDate, zonedTimeToUtc } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { parseAmount } from '#lib/money.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { settings } = await event.parent();
	const today = zonedDate(new Date(), settings.timezone);
	const plan = await serverApi(event).get<DebtPlanDto>(`/debts/plan?today=${today}`);
	return { plan, today };
};

const field = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim() : '';
};

export type PayError = 'account' | 'amount' | 'date' | 'generic';

export const actions: Actions = {
	/** Moves a debt one place up or down in the plan's order. */
	move: async (event) => {
		const data = await event.request.formData();
		const api = serverApi(event);
		const settings = await api.get<UserSettings>('/me/settings');
		const today = zonedDate(new Date(), settings.timezone);
		const plan = await api.get<DebtPlanDto>(`/debts/plan?today=${today}`);
		const order = plan.debts.map((d) => d.id);
		const index = order.indexOf(field(data, 'id'));
		const target = index + (field(data, 'direction') === 'up' ? -1 : 1);
		if (index < 0 || target < 0 || target >= order.length) return fail(400, { moved: false });
		[order[index], order[target]] = [order[target]!, order[index]!];
		await api.put(`/debts/plan/order?today=${today}`, { order });
		return { moved: true };
	},

	/** This month's payment was made outside the app (or that's taken back). */
	cover: async (event) => {
		const data = await event.request.formData();
		const api = serverApi(event);
		const settings = await api.get<UserSettings>('/me/settings');
		const today = zonedDate(new Date(), settings.timezone);
		const id = field(data, 'id');
		if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(400, { covered: null });
		const covered = field(data, 'covered') === 'true';
		await api.put(`/debts/plan/${id}/covered?today=${today}`, { covered });
		return { covered };
	},

	/** Records a payment to a debt: a transfer from one of the user's accounts. */
	pay: async (event) => {
		const data = await event.request.formData();
		const api = serverApi(event);
		const [settings, accounts] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts')
		]);
		const values = {
			debtId: field(data, 'debtId'),
			fromAccountId: field(data, 'fromAccountId'),
			amount: field(data, 'amount'),
			date: field(data, 'date')
		};
		const debt = accounts.find((a) => a.id === values.debtId && isDebtKind(a.kind));
		const from = accounts.find(
			(a) => a.id === values.fromAccountId && !isDebtKind(a.kind) && !a.archivedAt
		);
		if (!debt || !from) return fail(400, { pay: values, payError: 'account' as PayError });
		const locale = formatLocale(getLocale(), settings.locale);
		const amountMinor = parseAmount(values.amount, from.currency, locale);
		if (amountMinor === null || amountMinor <= 0) {
			return fail(400, { pay: values, payError: 'amount' as PayError });
		}
		const today = zonedDate(new Date(), settings.timezone);
		if (values.date !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(values.date) || values.date > today)) {
			return fail(400, { pay: values, payError: 'date' as PayError });
		}
		const occurredAt =
			values.date === '' || values.date === today
				? new Date().toISOString()
				: zonedTimeToUtc(values.date, '12:00', settings.timezone).toISOString();
		try {
			await api.post('/transactions', {
				kind: 'transfer',
				fromAccountId: from.id,
				toAccountId: debt.id,
				amountMinor,
				// A debt in another currency would need the amount received: not supported here.
				...(debt.currency !== from.currency && { toAmountMinor: amountMinor }),
				occurredAt,
				description: `Pago ${debt.name}`
			});
		} catch {
			return fail(500, { pay: values, payError: 'generic' as PayError });
		}
		return { paid: debt.id };
	}
};
