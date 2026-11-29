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
});
