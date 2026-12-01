import type { Payslip, PayslipYear, Transaction, UserSettings } from '@savesphere/contracts';
import { error, fail } from '@sveltejs/kit';
import { ApiError } from '#lib/api/client.ts';
import { zonedDate } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { blankPayslip, payslipToValues } from '#lib/payroll.ts';
import { serverApi } from '#lib/server/api.ts';
import {
	readPayslipForm,
	toPayslipInput,
	type PayslipFormValues
} from '#lib/server/payslip-form.ts';
import type { Actions, PageServerLoad } from './$types';

type Event = Pick<Parameters<PageServerLoad>[0], 'fetch' | 'params'>;

/** The income movement, or a 404 when it's someone else's, deleted or not an income. */
async function income(event: Event): Promise<Transaction> {
	try {
		const tx = await serverApi(event).get<Transaction>(`/transactions/${event.params.id}`);
		if (tx.kind !== 'income') error(404);
		return tx;
	} catch (cause) {
		if (cause instanceof ApiError && (cause.status === 404 || cause.status === 422)) error(404);
		throw cause;
	}
}

export const load: PageServerLoad = async (event) => {
	const { settings, locale } = await event.parent();
	const api = serverApi(event);
	const tx = await income(event);
	const payslip = await api.get<Payslip | null>(`/transactions/${tx.id}/payslip`);
	const month = zonedDate(new Date(tx.occurredAt), settings.timezone).slice(0, 7);
	// A copy is offered only from an income in the same category (salary onto salary).
	const latest =
		payslip || !tx.categoryId
			? null
			: await api.get<Payslip | null>(`/payslips/latest?categoryId=${tx.categoryId}`);
	const year = await api.get<PayslipYear>(
		`/payslips/year?year=${(payslip?.period ?? month).slice(0, 4)}`
	);
	const values: PayslipFormValues = payslip
		? payslipToValues(payslip, locale)
		: blankPayslip(month);
	const copy = latest ? payslipToValues(latest, locale, month) : null;
	return { tx, payslip, values, copy, copiedFrom: latest?.period ?? null, year };
};

export const actions: Actions = {
	save: async (event) => {
		const values = readPayslipForm(await event.request.formData());
		const api = serverApi(event);
		const [tx, settings] = await Promise.all([
			income(event),
			api.get<UserSettings>('/me/settings')
		]);
		const currency = (await api.get<{ currency: string }>(`/accounts/${tx.entries[0]!.accountId}`))
			.currency;
		const result = toPayslipInput(values, {
			currency,
			locale: formatLocale(getLocale(), settings.locale)
		});
		if ('error' in result) return fail(400, { values, error: result.error });
		try {
			await api.put(`/transactions/${tx.id}/payslip`, result.input);
		} catch {
			return fail(500, { values, error: 'generic' as const });
		}
		return { saved: true as const };
	},

	delete: async (event) => {
		const tx = await income(event);
		try {
			await serverApi(event).delete(`/transactions/${tx.id}/payslip`);
		} catch {
			return fail(500, { error: 'generic' as const });
		}
		return { deleted: true as const };
	}
};
