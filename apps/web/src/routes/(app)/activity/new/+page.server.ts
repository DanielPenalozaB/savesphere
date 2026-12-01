import { randomUUID } from 'node:crypto';
import type { Account, Category, UserSettings } from '@savesphere/contracts';
import { fail, redirect } from '@sveltejs/kit';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';
import { toItemsInput } from '#lib/server/items-form.ts';
import { toPayslipInput } from '#lib/server/payslip-form.ts';
import { readTransactionForm, toTransactionInput } from '#lib/server/transaction-form.ts';
import type { Actions, PageServerLoad } from './$types';

/** Full-page version of the "Record movement" sheet (used before hydration and by direct links). */
export const load: PageServerLoad = async ({ parent }) => {
	const { settings } = await parent();
	return { clientRef: randomUUID(), today: zonedDate(new Date(), settings.timezone) };
};

export const actions: Actions = {
	default: async (event) => {
		const api = serverApi(event);
		const values = readTransactionForm(await event.request.formData());
		const [settings, accounts, categories] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts'),
			api.get<Category[]>('/categories')
		]);

		const locale = formatLocale(getLocale(), settings.locale);
		const result = toTransactionInput(values, {
			accounts,
			categories,
			locale,
			timeZone: settings.timezone
		});
		if ('error' in result) return fail(400, { values, error: result.error });

		// With a payslip: checked before anything is saved, and its net is the amount.
		let payslip = null;
		if (values.payslip && result.input.kind === 'income') {
			const account = accounts.find((a) => a.id === values.accountId)!;
			const parsed = toPayslipInput(values.payslip, { currency: account.currency, locale });
			if ('error' in parsed) return fail(400, { values, error: 'payslip' as const });
			payslip = parsed.input;
			const net = payslip.lines.reduce(
				(sum, line) => sum + (line.kind === 'earning' ? line.amountMinor : -line.amountMinor),
				0
			);
			if (net <= 0) return fail(400, { values, error: 'payslip' as const });
			result.input.amountMinor = net;
		}

		// With a detail: checked first, and its sum is the amount.
		let items = null;
		if (values.items && result.input.kind === 'expense') {
			const account = accounts.find((a) => a.id === values.accountId)!;
			const parsed = toItemsInput(values.items, { currency: account.currency, locale });
			if ('error' in parsed) return fail(400, { values, error: 'items' as const });
			items = parsed.input;
			result.input.amountMinor = items.items.reduce(
				(sum, item) => sum + item.unitPriceMinor * (item.quantity ?? 1),
				0
			);
		}

		try {
			const created = await api.post<{ id: string }>('/transactions', result.input);
			if (payslip) await api.put(`/transactions/${created.id}/payslip`, payslip);
			if (items) await api.put(`/transactions/${created.id}/items`, items);
		} catch {
			return fail(500, { values, error: 'generic' as const });
		}
		redirect(303, '/activity');
	}
};
