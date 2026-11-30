import { goalAllocations } from '@savesphere/db';
import { eq } from 'drizzle-orm';
import { createTestApp, signUp, type TestApp } from './helpers/app.js';

describe('goals', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('creates goals and derives progress from allocations', async () => {
		const { agent, userId } = await signUp(t.app);
		const created = await agent
			.post('/api/goals')
			.send({
				name: 'Fondo de emergencia',
				targetMinor: 3_000_000_000,
				currency: 'COP',
				targetDate: '2027-06-30'
			})
			.expect(201);
		expect(created.body.data).toMatchObject({
			savedMinor: 0,
			status: 'active',
			targetDate: '2027-06-30'
		});
		await agent
			.post('/api/goals')
			.send({ name: 'Viajes', targetMinor: 500_000, currency: 'USD' })
			.expect(201);

		const goalId = created.body.data.id as string;
		await t.db.db.insert(goalAllocations).values([
			{ userId, goalId, amountMinor: 2_600_000_000n, allocatedOn: '2026-10-01' },
			{ userId, goalId, amountMinor: -50_000_000n, allocatedOn: '2026-10-15' }
		]);

		const list = await agent.get('/api/goals').expect(200);
		expect(
			list.body.data.map((g: { name: string; savedMinor: number }) => [g.name, g.savedMinor])
		).toEqual([
			['Fondo de emergencia', 2_550_000_000],
			['Viajes', 0]
		]);
	});

	it('validates input and keeps goals private', async () => {
		const { agent } = await signUp(t.app);
		await agent.post('/api/goals').send({ name: '', targetMinor: 0, currency: 'COP' }).expect(422);
		await agent
			.post('/api/goals')
			.send({ name: 'X', targetMinor: 100, currency: 'ZZZ' })
			.expect(422);
		expect((await agent.get('/api/goals').expect(200)).body.data).toEqual([]);
	});
});

describe('goal updates and allocations', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	async function newGoal(agent: Awaited<ReturnType<typeof signUp>>['agent']) {
		const response = await agent
			.post('/api/goals')
			.send({ name: 'Viaje a Kioto', targetMinor: 700_000_000, currency: 'COP' })
			.expect(201);
		return response.body.data.id as string;
	}

	it('edits a goal, clears its date and stamps achievedAt on completion', async () => {
		const { agent } = await signUp(t.app);
		const id = await newGoal(agent);

		const edited = await agent
			.patch(`/api/goals/${id}`)
			.send({ name: 'Kioto 2027', targetMinor: 800_000_000, targetDate: '2027-07-31' })
			.expect(200);
		expect(edited.body.data).toMatchObject({
			name: 'Kioto 2027',
			targetMinor: 800_000_000,
			targetDate: '2027-07-31',
			status: 'active',
			achievedAt: null
		});

		await agent.patch(`/api/goals/${id}`).send({ targetDate: null }).expect(200);
		const achieved = await agent.patch(`/api/goals/${id}`).send({ status: 'achieved' }).expect(200);
		expect(achieved.body.data.targetDate).toBeNull();
		expect(achieved.body.data.achievedAt).toEqual(expect.any(String));

		const reopened = await agent.patch(`/api/goals/${id}`).send({ status: 'active' }).expect(200);
		expect(reopened.body.data.achievedAt).toBeNull();

		await agent.patch(`/api/goals/${id}`).send({}).expect(422);
		await agent.patch(`/api/goals/${id}`).send({ status: 'done' }).expect(422);
	});

	it('adds and withdraws money, never below zero', async () => {
		const { agent } = await signUp(t.app);
		const id = await newGoal(agent);

		const deposit = await agent
			.post(`/api/goals/${id}/allocations`)
			.send({ amountMinor: 50_000_000, note: 'Prima' })
			.expect(201);
		expect(deposit.body.data.savedMinor).toBe(50_000_000);

		const withdrawal = await agent
			.post(`/api/goals/${id}/allocations`)
			.send({ amountMinor: -20_000_000, allocatedOn: '2026-11-04' })
			.expect(201);
		expect(withdrawal.body.data.savedMinor).toBe(30_000_000);

		await agent.post(`/api/goals/${id}/allocations`).send({ amountMinor: -30_000_001 }).expect(422);
		await agent.post(`/api/goals/${id}/allocations`).send({ amountMinor: 0 }).expect(422);
		expect((await agent.get(`/api/goals/${id}`).expect(200)).body.data.savedMinor).toBe(30_000_000);

		await agent.patch(`/api/goals/${id}`).send({ status: 'abandoned' }).expect(200);
		await agent.post(`/api/goals/${id}/allocations`).send({ amountMinor: 1_000 }).expect(409);
	});

	it("keeps other users' goals out of reach", async () => {
		const owner = await signUp(t.app);
		const id = await newGoal(owner.agent);
		const other = await signUp(t.app);
		await other.agent.get(`/api/goals/${id}`).expect(404);
		await other.agent.patch(`/api/goals/${id}`).send({ name: 'Mine' }).expect(404);
		await other.agent.post(`/api/goals/${id}/allocations`).send({ amountMinor: 1_000 }).expect(404);
		expect((await owner.agent.get(`/api/goals/${id}`).expect(200)).body.data.name).toBe(
			'Viaje a Kioto'
		);
	});
});

describe('goals funded from accounts', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	type Agent = Awaited<ReturnType<typeof signUp>>['agent'];

	async function account(agent: Agent, name: string, kind = 'savings', currency = 'COP') {
		const response = await agent
			.post('/api/accounts')
			.send({ name, kind, currency, openingBalanceMinor: kind === 'loan' ? -100 : 500_000_000 })
			.expect(201);
		return response.body.data.id as string;
	}
	const balance = async (agent: Agent, id: string) =>
		(await agent.get(`/api/accounts/${id}`).expect(200)).body.data.balanceMinor as number;

	it('links a goal to a savings account in its currency', async () => {
		const { agent } = await signUp(t.app);
		const pocket = await account(agent, 'Bolsillo');
		const usd = await account(agent, 'Dólares', 'savings', 'USD');
		const loan = await account(agent, 'Crédito', 'loan');

		const goal = await agent
			.post('/api/goals')
			.send({ name: 'Emergencias', targetMinor: 1_000_000_000, currency: 'COP', accountId: pocket })
			.expect(201);
		expect(goal.body.data.accountId).toBe(pocket);
		const id = goal.body.data.id as string;

		await agent.patch(`/api/goals/${id}`).send({ accountId: usd }).expect(422);
		await agent.patch(`/api/goals/${id}`).send({ accountId: loan }).expect(422);
		const unlinked = await agent.patch(`/api/goals/${id}`).send({ accountId: null }).expect(200);
		expect(unlinked.body.data.accountId).toBeNull();
	});

	it('moves money for real when a source account is given', async () => {
		const { agent, userId } = await signUp(t.app);
		const payroll = await account(agent, 'Nómina', 'checking');
		const pocket = await account(agent, 'Bolsillo');
		const goal = await agent
			.post('/api/goals')
			.send({ name: 'Emergencias', targetMinor: 1_000_000_000, currency: 'COP', accountId: pocket })
			.expect(201);
		const id = goal.body.data.id as string;

		const deposit = await agent
			.post(`/api/goals/${id}/allocations`)
			.send({ amountMinor: 160_000_000, counterAccountId: payroll })
			.expect(201);
		expect(deposit.body.data.savedMinor).toBe(160_000_000);
		expect(await balance(agent, payroll)).toBe(340_000_000);
		expect(await balance(agent, pocket)).toBe(660_000_000);

		await agent
			.post(`/api/goals/${id}/allocations`)
			.send({ amountMinor: -60_000_000, counterAccountId: payroll })
			.expect(201);
		expect(await balance(agent, payroll)).toBe(400_000_000);
		expect(await balance(agent, pocket)).toBe(600_000_000);

		// Each funded allocation points at its transfer.
		const rows = await t.db.db
			.select()
			.from(goalAllocations)
			.where(eq(goalAllocations.userId, userId));
		expect(rows.every((row) => row.transactionId !== null)).toBe(true);
		const transfers = (await agent.get('/api/transactions?kind=transfer').expect(200)).body.data;
		expect(transfers.items).toHaveLength(2);

		// Deleting a funding transfer takes its allocation with it.
		const [latest] = transfers.items as { id: string }[];
		const before = (await agent.get(`/api/goals/${id}`).expect(200)).body.data.savedMinor as number;
		await agent.delete(`/api/transactions/${latest!.id}`).expect(200);
		const after = (await agent.get(`/api/goals/${id}`).expect(200)).body.data.savedMinor as number;
		expect(Math.abs(after - before)).toBe(60_000_000);
		await agent
			.post(`/api/goals/${id}/allocations`)
			.send({ amountMinor: -60_000_000, counterAccountId: payroll })
			.expect(201);

		// Editing a funding transfer: the goal follows the amount; its accounts stay put.
		const [funding] = (await agent.get('/api/transactions?kind=transfer').expect(200)).body.data
			.items as { id: string }[];
		const saved = (await agent.get(`/api/goals/${id}`).expect(200)).body.data.savedMinor as number;
		const edit = (body: Record<string, unknown>) =>
			agent.put(`/api/transactions/${funding!.id}`).send({
				kind: 'transfer',
				fromAccountId: pocket,
				toAccountId: payroll,
				amountMinor: 50_000_000,
				occurredAt: new Date().toISOString(),
				...body
			});
		await edit({}).expect(200);
		expect((await agent.get(`/api/goals/${id}`).expect(200)).body.data.savedMinor).toBe(
			saved + 10_000_000
		);
		expect(await balance(agent, pocket)).toBe(610_000_000);
		await edit({ fromAccountId: payroll, toAccountId: pocket }).expect(422);
		await edit({ amountMinor: 999_000_000 }).expect(422);

		// An earmark (no source) still leaves balances alone.
		await agent.post(`/api/goals/${id}/allocations`).send({ amountMinor: 1_000 }).expect(201);
		expect(await balance(agent, pocket)).toBe(610_000_000);
	});

	it('rejects funding that cannot be a valid transfer', async () => {
		const owner = await signUp(t.app);
		const payroll = await account(owner.agent, 'Nómina', 'checking');
		const pocket = await account(owner.agent, 'Bolsillo');
		const usd = await account(owner.agent, 'Dólares', 'savings', 'USD');
		const unlinked = await owner.agent
			.post('/api/goals')
			.send({ name: 'Viaje', targetMinor: 1_000_000, currency: 'COP' })
			.expect(201);
		const linked = await owner.agent
			.post('/api/goals')
			.send({ name: 'Carro', targetMinor: 1_000_000, currency: 'COP', accountId: pocket })
			.expect(201);
		const fund = (goalId: string, counterAccountId: string) =>
			owner.agent
				.post(`/api/goals/${goalId}/allocations`)
				.send({ amountMinor: 1_000, counterAccountId });

		await fund(unlinked.body.data.id, payroll).expect(422);
		await fund(linked.body.data.id, pocket).expect(422);
		await fund(linked.body.data.id, usd).expect(422);

		const other = await signUp(t.app);
		const foreign = await account(other.agent, 'Ajena');
		await fund(linked.body.data.id, foreign).expect(422);
		await owner.agent
			.post('/api/goals')
			.send({ name: 'X', targetMinor: 1, currency: 'COP', accountId: foreign })
			.expect(422);

		// Nothing moved and nothing was saved.
		expect(await balance(owner.agent, payroll)).toBe(500_000_000);
		const goal = await owner.agent.get(`/api/goals/${linked.body.data.id}`).expect(200);
		expect(goal.body.data.savedMinor).toBe(0);
	});
});
