import { fail, type RequestEvent } from '@sveltejs/kit';
import type { Account, AutomaticRecord, DueRecurring, UserSettings } from '@savesphere/contracts';
import { ApiError } from '#lib/api/client.ts';
import { zonedDate, zonedTimeToUtc } from '#lib/dates.ts';
import { formatLocale } from '#lib/locale.ts';
import { parseAmount } from '#lib/money.ts';
import { getLocale } from '#lib/paraglide/runtime.js';
import { serverApi } from '#lib/server/api.ts';

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f-]{36}$/i;

/** How long the "recorded automatically" list keeps an item, in days. */
const RECORDED_DAYS = 3;
/** How many days ahead upcoming dates can be recorded early. */
const AHEAD_DAYS = 7;

/**
 * For the "Pending" card: dates due today or earlier (plus the next week's, to record early),
 * and what was recorded automatically in the
 * last few days. Due first: asking for it records automatic items that are due.
 */
export async function loadDue(event: Pick<RequestEvent, 'fetch'>, today: string) {
	const api = serverApi(event);
	const due = await api.get<DueRecurring[]>(`/recurring/due?today=${today}&ahead=${AHEAD_DAYS}`);
	const since = new Date(Date.parse(`${today}T00:00:00Z`) - (RECORDED_DAYS - 1) * 86_400_000)
		.toISOString()
		.slice(0, 10);
	const recorded = await api.get<AutomaticRecord[]>(`/recurring/recent-automatic?since=${since}`);
	return { due, recorded };
}

const field = (data: FormData, key: string) => {
	const value = data.get(key);
	return typeof value === 'string' ? value.trim() : '';
};

export type DueActionError = 'invalid' | 'amount' | 'handled' | 'generic';

/**
 * Form actions behind the "Pending" card, shared by every page that shows it: record a due date
 * as a movement (amount, account and date can be changed) or skip it.
 */
export const dueActions = {
	postDue: async (event: RequestEvent) => {
		const data = await event.request.formData();
		const id = field(data, 'id');
		const dueOn = field(data, 'dueOn');
		const accountId = field(data, 'accountId');
		const date = field(data, 'date') || dueOn;
		if (!UUID.test(id) || !ISO_DATE.test(dueOn) || !ISO_DATE.test(date)) {
			return fail(400, {
				action: 'postDue' as const,
				id,
				dueOn,
				error: 'invalid' as DueActionError
			});
		}
		const api = serverApi(event);
		const [settings, accounts] = await Promise.all([
			api.get<UserSettings>('/me/settings'),
			api.get<Account[]>('/accounts')
		]);
		const account = accounts.find((a) => a.id === accountId);
		const amountMinor = account
			? parseAmount(
					field(data, 'amount'),
					account.currency,
					formatLocale(getLocale(), settings.locale)
				)
			: null;
		if (!account || amountMinor === null) {
			return fail(400, {
				action: 'postDue' as const,
				id,
				dueOn,
				error: 'amount' as DueActionError
			});
		}
		const now = new Date();
		const occurredAt =
			date === zonedDate(now, settings.timezone)
				? now.toISOString()
				: zonedTimeToUtc(date, '12:00', settings.timezone).toISOString();
		return handle(event, id, dueOn, 'postDue', {
			action: 'post',
			dueOn,
			amountMinor,
			accountId,
			occurredAt
		});
	},

	skipDue: async (event: RequestEvent) => {
		const data = await event.request.formData();
		const id = field(data, 'id');
		const dueOn = field(data, 'dueOn');
		if (!UUID.test(id) || !ISO_DATE.test(dueOn)) {
			return fail(400, {
				action: 'skipDue' as const,
				id,
				dueOn,
				error: 'invalid' as DueActionError
			});
		}
		return handle(event, id, dueOn, 'skipDue', { action: 'skip', dueOn });
	}
};

async function handle<A extends 'postDue' | 'skipDue'>(
	event: RequestEvent,
	id: string,
	dueOn: string,
	action: A,
	body: unknown
) {
	try {
		await serverApi(event).post(`/recurring/${id}/occurrences`, body);
	} catch (error) {
		const handled = error instanceof ApiError && error.status === 409;
		return fail(handled ? 409 : 500, {
			action,
			id,
			dueOn,
			error: (handled ? 'handled' : 'generic') as DueActionError
		});
	}
	return { action, id, dueOn, saved: true as const };
}
