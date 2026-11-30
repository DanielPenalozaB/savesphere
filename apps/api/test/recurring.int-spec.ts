import { recurringRules } from '@savesphere/db';
import { eq } from 'drizzle-orm';
import { RecurringScheduler } from '../src/recurring/recurring.scheduler.js';
import { createTestApp, signUp, type TestApp } from './helpers/app.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];

async function setup(agent: Agent) {
	const account = await agent
		.post('/api/accounts')
		.send({ name: 'Nómina', kind: 'checking', currency: 'COP' })
		.expect(201);
	const categories = (await agent.get('/api/categories').expect(200)).body.data as {
		id: string;
		kind: string;
		name: string;
	}[];
	return {
		accountId: account.body.data.id as string,
		expense: categories.find((c) => c.kind === 'expense' && c.name !== 'Subscriptions')!.id,
		subscriptions: categories.find((c) => c.name === 'Subscriptions')!.id,
		income: categories.find((c) => c.kind === 'income')!.id
	};
}

describe('recurring items', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('creates bills, bonuses and subscriptions with their next date and monthly cost', async () => {
		const { agent } = await signUp(t.app);
		const { accountId, expense, income, subscriptions } = await setup(agent);

		const rent = await agent
			.post('/api/recurring')
			.send({
				kind: 'expense',
				description: 'Arriendo',
				amountMinor: 220_000_000,
				accountId,
				categoryId: expense,
				cadence: { frequency: 'monthly', dayOfMonth: 5 },
				startsOn: '2026-01-05'
			})
			.expect(201);
		expect(rent.body.data).toMatchObject({
			cadence: { frequency: 'monthly', interval: 1, dayOfMonth: 5 },
			currency: 'COP',
			isSubscription: false,
			paused: false,
			monthlyEquivalentMinor: 220_000_000
		});

		await agent
			.post('/api/recurring')
			.send({
				kind: 'income',
				description: 'Prima',
				amountMinor: 415_000_000,
				accountId,
				categoryId: income,
				cadence: { frequency: 'yearly', months: [6, 12], dayOfMonth: 20 },
				startsOn: '2026-06-01'
			})
			.expect(201);
		await agent
			.post('/api/recurring')
			.send({
				kind: 'expense',
				description: 'YouTube Premium',
				amountMinor: 2_390_000,
				accountId,
				categoryId: subscriptions,
				cadence: { frequency: 'monthly', dayOfMonth: 31 },
				startsOn: '2026-01-31',
				endsOn: '2028-07-31',
				websiteUrl: 'https://youtube.com'
			})
			.expect(201);

		const list = (await agent.get('/api/recurring?today=2026-11-28').expect(200)).body.data;
		expect(
			list.map((item: { description: string; nextOn: string; monthlyEquivalentMinor: number }) => [
				item.description,
				item.nextOn,
				item.monthlyEquivalentMinor
			])
		).toEqual([
			['Arriendo', '2026-12-05', 220_000_000],
			['Prima', '2026-12-20', 69_166_667],
			['YouTube Premium', '2026-11-30', 2_390_000]
		]);
		expect(list[2]).toMatchObject({ isSubscription: true, websiteUrl: 'https://youtube.com' });
	});

	it('repeats on a weekday by its position in the month', async () => {
		const { agent } = await signUp(t.app);
		const { accountId, income } = await setup(agent);
		const salary = await agent
			.post('/api/recurring')
			.send({
				kind: 'income',
				description: 'Nómina',
				amountMinor: 803_629_000,
				accountId,
				categoryId: income,
				cadence: { frequency: 'monthly', weekday: 5, weekOfMonth: -1 },
				startsOn: '2026-11-01'
			})
			.expect(201);
		expect(salary.body.data).toMatchObject({
			cadence: { frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: -1 },
			monthlyEquivalentMinor: 803_629_000
		});
		const id = salary.body.data.id as string;
		const [row] = await t.db.db.select().from(recurringRules).where(eq(recurringRules.id, id));
		expect(row!.rrule).toBe('FREQ=MONTHLY;INTERVAL=1;BYDAY=-1FR');

		const list = (await agent.get('/api/recurring?today=2026-11-30').expect(200)).body.data;
		expect(list[0].nextOn).toBe('2026-12-25');

		// Back to a day of the month.
		const edited = await agent
			.patch(`/api/recurring/${id}`)
			.send({ cadence: { frequency: 'monthly', dayOfMonth: 28 } })
			.expect(200);
		expect(edited.body.data.cadence).toEqual({ frequency: 'monthly', interval: 1, dayOfMonth: 28 });

		await agent
			.post('/api/recurring')
			.send({
				kind: 'income',
				description: 'Bad',
				amountMinor: 1,
				accountId,
				categoryId: income,
				cadence: { frequency: 'monthly', weekday: 5, weekOfMonth: 5 },
				startsOn: '2026-11-01'
			})
			.expect(422);
	});

	it('edits, pauses, unsubscribes and deletes items', async () => {
		const { agent } = await signUp(t.app);
		const { accountId, expense, subscriptions } = await setup(agent);
		const created = await agent
			.post('/api/recurring')
			.send({
				kind: 'expense',
				description: 'Netflix',
				amountMinor: 5_190_000,
				accountId,
				categoryId: subscriptions,
				cadence: { frequency: 'monthly', dayOfMonth: 2 },
				startsOn: '2026-01-02'
			})
			.expect(201);
		expect(created.body.data.isSubscription).toBe(true);
		const id = created.body.data.id as string;

		const paused = await agent
			.patch(`/api/recurring/${id}`)
			.send({ paused: true, amountMinor: 5_490_000 })
			.expect(200);
		expect(paused.body.data).toMatchObject({ paused: true, nextOn: null, amountMinor: 5_490_000 });

		const yearly = await agent
			.patch(`/api/recurring/${id}`)
			.send({
				paused: false,
				cadence: { frequency: 'yearly', months: [3], dayOfMonth: 1 },
				endsOn: '2026-01-01'
			})
			.expect(422);
		expect(yearly.body.success).toBe(false);

		const changed = await agent
			.patch(`/api/recurring/${id}`)
			.send({
				paused: false,
				// Moving it out of the Subscriptions category makes it a plain fixed expense.
				categoryId: expense,
				cadence: { frequency: 'yearly', months: [3], dayOfMonth: 1 }
			})
			.expect(200);
		expect(changed.body.data).toMatchObject({
			paused: false,
			isSubscription: false,
			monthlyEquivalentMinor: 457_500
		});

		await agent.delete(`/api/recurring/${id}`).expect(200);
		await agent.get(`/api/recurring/${id}`).expect(404);
		await agent.delete(`/api/recurring/${id}`).expect(404);
	});

	it('validates the cadence, dates, links and category kind', async () => {
		const { agent } = await signUp(t.app);
		const { accountId, expense, income } = await setup(agent);
		const base = {
			kind: 'expense',
			description: 'Gimnasio',
			amountMinor: 9_900_000,
			accountId,
			categoryId: expense,
			cadence: { frequency: 'monthly', dayOfMonth: 10 },
			startsOn: '2026-11-10'
		};
		await agent.post('/api/recurring').send(base).expect(201);
		for (const body of [
			{ ...base, cadence: { frequency: 'monthly', dayOfMonth: 32 } },
			{ ...base, cadence: { frequency: 'yearly', dayOfMonth: 1, months: [] } },
			{ ...base, cadence: { frequency: 'daily' } },
			{ ...base, endsOn: '2026-01-01' },
			{ ...base, amountMinor: 0 },
			{ ...base, categoryId: income },
			{ ...base, kind: 'income' }
		]) {
			await agent.post('/api/recurring').send(body).expect(422);
		}
	});

	it("keeps other users' items out of reach", async () => {
		const owner = await signUp(t.app);
		const other = await signUp(t.app);
		const mine = await setup(owner.agent);
		const theirs = await setup(other.agent);
		const created = await owner.agent
			.post('/api/recurring')
			.send({
				kind: 'expense',
				description: 'Arriendo',
				amountMinor: 1,
				accountId: mine.accountId,
				categoryId: mine.expense,
				cadence: { frequency: 'monthly', dayOfMonth: 5 },
				startsOn: '2026-01-05'
			})
			.expect(201);
		const id = created.body.data.id as string;

		expect((await other.agent.get('/api/recurring').expect(200)).body.data).toEqual([]);
		await other.agent.get(`/api/recurring/${id}`).expect(404);
		await other.agent.patch(`/api/recurring/${id}`).send({ paused: true }).expect(404);
		await other.agent.delete(`/api/recurring/${id}`).expect(404);
		// Using someone else's account or category is rejected.
		await other.agent
			.post('/api/recurring')
			.send({
				kind: 'expense',
				description: 'X',
				amountMinor: 1,
				accountId: mine.accountId,
				categoryId: theirs.expense,
				cadence: { frequency: 'monthly', dayOfMonth: 5 },
				startsOn: '2026-01-05'
			})
			.expect(422);
	});

	describe('due dates', () => {
		const today = new Date().toISOString().slice(0, 10);
		const addDays = (date: string, days: number) =>
			new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
		const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

		async function weeklyItem(agent: Agent) {
			const ids = await setup(agent);
			const item = await agent
				.post('/api/recurring')
				.send({
					kind: 'expense',
					description: 'Gym',
					amountMinor: 9_000_000,
					accountId: ids.accountId,
					categoryId: ids.expense,
					cadence: { frequency: 'weekly', weekday },
					startsOn: today
				})
				.expect(201);
			return { ...ids, id: item.body.data.id as string };
		}
		const due = async (agent: Agent, on: string) =>
			(await agent.get(`/api/recurring/due?today=${on}`).expect(200)).body.data as {
				recurringId: string;
				dueOn: string;
				amountMinor: number;
			}[];

		it('lists the dates since the item was created, up to today', async () => {
			const { agent } = await signUp(t.app);
			const { id } = await weeklyItem(agent);
			expect((await due(agent, addDays(today, 14))).map((d) => d.dueOn)).toEqual([
				today,
				addDays(today, 7),
				addDays(today, 14)
			]);
			expect((await due(agent, addDays(today, 14)))[0]).toMatchObject({
				recurringId: id,
				amountMinor: 9_000_000
			});
			expect(await due(agent, addDays(today, -1))).toEqual([]);
		});

		it('records a date as a movement, skips another, and never handles one twice', async () => {
			const { agent } = await signUp(t.app);
			const { id, accountId } = await weeklyItem(agent);

			const posted = await agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'post', dueOn: today, amountMinor: 9_500_000 })
				.expect(201);
			expect(posted.body.data).toMatchObject({ status: 'posted', dueOn: today });
			const movement = await agent
				.get(`/api/transactions/${posted.body.data.transactionId}`)
				.expect(200);
			expect(movement.body.data).toMatchObject({ kind: 'expense', source: 'recurring' });
			expect(movement.body.data.entries).toEqual([
				expect.objectContaining({ accountId, amountMinor: -9_500_000 })
			]);

			await agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'skip', dueOn: addDays(today, 7) })
				.expect(201);
			expect((await due(agent, addDays(today, 14))).map((d) => d.dueOn)).toEqual([
				addDays(today, 14)
			]);

			await agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'post', dueOn: today })
				.expect(409);
			await agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'skip', dueOn: addDays(today, 1) })
				.expect(422);
		});

		it('makes a date pending again when its movement is deleted', async () => {
			const { agent } = await signUp(t.app);
			const { id } = await weeklyItem(agent);
			const posted = await agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'post', dueOn: today })
				.expect(201);
			expect(await due(agent, today)).toEqual([]);

			await agent.delete(`/api/transactions/${posted.body.data.transactionId}`).expect(200);
			expect((await due(agent, today)).map((d) => d.dueOn)).toEqual([today]);
			await agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'post', dueOn: today })
				.expect(201);
		});

		it('leaves paused items and other users out', async () => {
			const { agent } = await signUp(t.app);
			const { id } = await weeklyItem(agent);
			await agent.patch(`/api/recurring/${id}`).send({ paused: true }).expect(200);
			expect(await due(agent, today)).toEqual([]);

			const other = await signUp(t.app);
			await other.agent
				.post(`/api/recurring/${id}/occurrences`)
				.send({ action: 'skip', dueOn: today })
				.expect(404);
		});
	});

	describe('automatic recording', () => {
		const today = new Date().toISOString().slice(0, 10);
		const addDays = (date: string, days: number) =>
			new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
		const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

		async function item(agent: Agent, autoPost: boolean) {
			const ids = await setup(agent);
			const res = await agent
				.post('/api/recurring')
				.send({
					kind: 'income',
					description: 'Salary',
					amountMinor: 450_000_000,
					accountId: ids.accountId,
					categoryId: ids.income,
					cadence: { frequency: 'weekly', weekday },
					startsOn: today,
					autoPost
				})
				.expect(201);
			return res.body.data as { id: string; autoPost: boolean; autoPostFrom: string | null };
		}

		it('records automatic items on their dates, so none of them waits in pending', async () => {
			const { agent } = await signUp(t.app);
			const salary = await item(agent, true);
			expect(salary).toMatchObject({ autoPost: true, autoPostFrom: today });

			const due = await agent.get(`/api/recurring/due?today=${addDays(today, 7)}`).expect(200);
			expect(due.body.data).toEqual([]);
			const recent = await agent.get(`/api/recurring/recent-automatic?since=${today}`).expect(200);
			expect(recent.body.data.map((r: { dueOn: string }) => r.dueOn)).toEqual([
				addDays(today, 7),
				today
			]);
			const movement = await agent
				.get(`/api/transactions/${recent.body.data[0].transactionId}`)
				.expect(200);
			expect(movement.body.data).toMatchObject({ kind: 'income', source: 'recurring' });
		});

		it('leaves dates before it was turned on for the user', async () => {
			const { agent } = await signUp(t.app);
			const { id } = await item(agent, false);
			await agent.patch(`/api/recurring/${id}`).send({ autoPost: true }).expect(200);
			// As if it had been turned on a week after the first date.
			await t.db.db
				.update(recurringRules)
				.set({ autoPostFrom: addDays(today, 7) })
				.where(eq(recurringRules.id, id));

			const due = await agent.get(`/api/recurring/due?today=${addDays(today, 14)}`).expect(200);
			expect(due.body.data.map((d: { dueOn: string }) => d.dueOn)).toEqual([today]);

			await agent.patch(`/api/recurring/${id}`).send({ autoPost: false }).expect(200);
			const off = await agent.get(`/api/recurring/${id}`).expect(200);
			expect(off.body.data).toMatchObject({ autoPost: false, autoPostFrom: null });
		});

		it('records a date early, so the automatic pass and the upcoming dates skip it', async () => {
			const { agent } = await signUp(t.app);
			const salary = await item(agent, true);
			const next = addDays(today, 7);
			// Pending only covers today; with `ahead`, next week's date shows up to record early.
			expect(
				(await agent.get(`/api/recurring/due?today=${today}&ahead=7`).expect(200)).body.data.map(
					(d: { dueOn: string }) => d.dueOn
				)
			).toEqual([next]);

			// Paid a day early.
			await agent
				.post(`/api/recurring/${salary.id}/occurrences`)
				.send({ action: 'post', dueOn: next, occurredAt: `${addDays(next, -1)}T15:00:00.000Z` })
				.expect(201);
			const listed = (await agent.get(`/api/recurring?today=${today}`).expect(200)).body.data[0];
			// Today's date was recorded automatically when pending was asked for.
			expect(listed).toMatchObject({ handledAhead: [today, next], nextOn: addDays(today, 14) });

			// On its date, nothing is recorded twice.
			await agent.get(`/api/recurring/due?today=${next}`).expect(200);
			const incomes = (await agent.get('/api/transactions?kind=income').expect(200)).body.data;
			expect(incomes.items).toHaveLength(2);
		});

		it("runs as a scheduled pass in each user's time zone", async () => {
			const { agent } = await signUp(t.app);
			await item(agent, true);
			await t.app.get(RecurringScheduler).run(new Date(`${addDays(today, 7)}T15:00:00Z`));
			const recent = await agent.get(`/api/recurring/recent-automatic?since=${today}`).expect(200);
			expect(recent.body.data).toHaveLength(2);
			// A second pass finds nothing left to record for this user.
			await t.app.get(RecurringScheduler).run(new Date(`${addDays(today, 7)}T15:00:00Z`));
			expect(
				(await agent.get(`/api/recurring/recent-automatic?since=${today}`).expect(200)).body.data
			).toHaveLength(2);
		});
	});
});
