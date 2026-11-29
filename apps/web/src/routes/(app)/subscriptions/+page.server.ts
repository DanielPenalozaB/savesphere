import type { RecurringItem } from '@savesphere/contracts';
import { fail } from '@sveltejs/kit';
import { zonedDate } from '#lib/dates.ts';
import { serverApi } from '#lib/server/api.ts';
import { dueActions, loadDue } from '#lib/server/due-actions.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const { settings } = await event.parent();
	const today = zonedDate(new Date(), settings.timezone);
	const [items, { due, recorded }] = await Promise.all([
		serverApi(event).get<RecurringItem[]>(`/recurring?today=${today}`),
		loadDue(event, today)
	]);
	return { items, today, due, recorded };
};

const itemId = (data: FormData) => {
	const value = data.get('id');
	return typeof value === 'string' && /^[0-9a-f-]{36}$/i.test(value) ? value : null;
};

export const actions: Actions = {
	...dueActions,
	/** Pauses or resumes an item. */
	pause: async (event) => {
		const data = await event.request.formData();
		const id = itemId(data);
		if (!id) return fail(400, { action: 'pause' as const });
		await serverApi(event).patch(`/recurring/${id}`, { paused: data.get('paused') === 'true' });
		return { action: 'pause' as const, saved: true };
	},

	delete: async (event) => {
		const id = itemId(await event.request.formData());
		if (!id) return fail(400, { action: 'delete' as const });
		await serverApi(event).delete(`/recurring/${id}`);
		return { action: 'delete' as const, saved: true };
	}
};
