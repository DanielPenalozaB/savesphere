import { accountCharges } from '@savesphere/db';
import { createTestApp, signUp, type TestApp } from './helpers/app.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];

/** COP amounts with 2 minor digits. */
const cop = (pesos: number) => pesos * 100;

async function newAccount(agent: Agent, body: Record<string, unknown>) {
	const response = await agent
		.post('/api/accounts')
		.send({ currency: 'COP', ...body })
		.expect(201);
	return response.body.data as { id: string; gmfExempt: boolean };
}

describe('account terms', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it("stores, replaces and clears a loan's conditions", async () => {
		const { agent } = await signUp(t.app);
		const loan = await newAccount(agent, { name: 'Crédito consumo', kind: 'loan' });

		expect((await agent.get(`/api/accounts/${loan.id}/terms`).expect(200)).body.data).toBeNull();

		const put = await agent
			.put(`/api/accounts/${loan.id}/terms`)
			.send({
				institution: 'Banco A',
				annualRatePpm: 222_700,
				cutoffDay: 20,
				paymentDueDay: 7,
				minimumPaymentMinor: 52_686_254,
				originalPrincipalMinor: cop(20_000_000),
				termMonths: 72,
				disbursedOn: '2026-05-14',
				allowsPrepayment: true
			})
			.expect(200);
		expect(put.body.data).toMatchObject({
			accountId: loan.id,
			institution: 'Banco A',
			annualRatePpm: 222_700,
			creditLimitMinor: null,
			minimumPaymentMinor: 52_686_254,
			originalPrincipalMinor: cop(20_000_000),
			termMonths: 72,
			disbursedOn: '2026-05-14',
			allowsPrepayment: true
		});

		// A PUT replaces everything: omitted fields are cleared.
		await agent.put(`/api/accounts/${loan.id}/terms`).send({ annualRatePpm: 200_000 }).expect(200);
		const terms = (await agent.get(`/api/accounts/${loan.id}/terms`).expect(200)).body.data;
		expect(terms).toMatchObject({ annualRatePpm: 200_000, institution: null, termMonths: null });
	});

	it('validates days, rates and amounts', async () => {
		const { agent } = await signUp(t.app);
		const card = await newAccount(agent, { name: 'Tarjeta', kind: 'credit_card' });
		for (const body of [
			{ cutoffDay: 0 },
			{ paymentDueDay: 32 },
			{ annualRatePpm: -1 },
			{ annualRatePpm: 1.5 },
			{ creditLimitMinor: 0 },
			{ disbursedOn: '14/05/2026' }
		]) {
			await agent.put(`/api/accounts/${card.id}/terms`).send(body).expect(422);
		}
	});

	it('keeps terms private to their owner', async () => {
		const owner = await signUp(t.app);
		const other = await signUp(t.app);
		const card = await newAccount(owner.agent, { name: 'Tarjeta', kind: 'credit_card' });
		await owner.agent
			.put(`/api/accounts/${card.id}/terms`)
			.send({ creditLimitMinor: cop(10_137_000) })
			.expect(200);

		expect(
			(await other.agent.get(`/api/accounts/${card.id}/terms`).expect(200)).body.data
		).toBeNull();
		await other.agent
			.put(`/api/accounts/${card.id}/terms`)
			.send({ creditLimitMinor: 100 })
			.expect(404);
		const terms = (await owner.agent.get(`/api/accounts/${card.id}/terms`).expect(200)).body.data;
		expect(terms.creditLimitMinor).toBe(cop(10_137_000));
	});

	it('marks accounts as exempt from the 4x1000', async () => {
		const { agent } = await signUp(t.app);
		const payroll = await newAccount(agent, {
			name: 'Nómina',
			kind: 'savings',
			gmfExempt: true
		});
		expect(payroll.gmfExempt).toBe(true);
		const edited = await agent
			.patch(`/api/accounts/${payroll.id}`)
			.send({ gmfExempt: false })
			.expect(200);
		expect(edited.body.data.gmfExempt).toBe(false);
	});
});

describe('account charges', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('adds, cancels, edits and removes fees and insurances', async () => {
		const { agent } = await signUp(t.app);
		const card = await newAccount(agent, { name: 'Tarjeta Gold', kind: 'credit_card' });
		const base = `/api/accounts/${card.id}/charges`;

		const fee = await agent
			.post(base)
			.send({ name: 'Cuota de manejo', kind: 'fee', monthlyMinor: cop(39_500) })
			.expect(201);
		expect(fee.body.data).toMatchObject({ mandatory: false, cancelledOn: null });
		const life = await agent
			.post(base)
			.send({
				name: 'Seguro de vida',
				kind: 'insurance',
				monthlyMinor: cop(4_390),
				mandatory: true
			})
			.expect(201);

		const cancelled = await agent
			.patch(`${base}/${fee.body.data.id}`)
			.send({ cancelledOn: '2026-12-01' })
			.expect(200);
		expect(cancelled.body.data.cancelledOn).toBe('2026-12-01');
		await agent
			.patch(`${base}/${life.body.data.id}`)
			.send({ monthlyMinor: cop(4_500) })
			.expect(200);

		const list = (await agent.get(base).expect(200)).body.data;
		expect(
			list.map((c: { name: string; monthlyMinor: number }) => [c.name, c.monthlyMinor])
		).toEqual([
			['Cuota de manejo', cop(39_500)],
			['Seguro de vida', cop(4_500)]
		]);

		await agent.delete(`${base}/${fee.body.data.id}`).expect(200);
		await agent.delete(`${base}/${fee.body.data.id}`).expect(404);
		expect((await agent.get(base).expect(200)).body.data).toHaveLength(1);
	});

	it('validates charges', async () => {
		const { agent } = await signUp(t.app);
		const card = await newAccount(agent, { name: 'Tarjeta', kind: 'credit_card' });
		const base = `/api/accounts/${card.id}/charges`;
		await agent.post(base).send({ name: '', kind: 'fee', monthlyMinor: 100 }).expect(422);
		await agent.post(base).send({ name: 'X', kind: 'tax', monthlyMinor: 100 }).expect(422);
		await agent.post(base).send({ name: 'X', kind: 'fee', monthlyMinor: 0 }).expect(422);
		const created = await agent
			.post(base)
			.send({ name: 'X', kind: 'fee', monthlyMinor: 100 })
			.expect(201);
		await agent.patch(`${base}/${created.body.data.id}`).send({}).expect(422);
	});

	it("never reads or writes another user's charges", async () => {
		const owner = await signUp(t.app);
		const other = await signUp(t.app);
		const card = await newAccount(owner.agent, { name: 'Tarjeta', kind: 'credit_card' });
		const base = `/api/accounts/${card.id}/charges`;
		const charge = await owner.agent
			.post(base)
			.send({ name: 'Seguro fraude', kind: 'insurance', monthlyMinor: cop(26_302) })
			.expect(201);

		await other.agent.post(base).send({ name: 'X', kind: 'fee', monthlyMinor: 100 }).expect(404);
		expect((await other.agent.get(base).expect(200)).body.data).toEqual([]);
		await other.agent
			.patch(`${base}/${charge.body.data.id}`)
			.send({ cancelledOn: '2026-12-01' })
			.expect(404);
		await other.agent.delete(`${base}/${charge.body.data.id}`).expect(404);

		// The composite foreign key rejects a charge linked across users at the database level.
		await expect(
			t.db.db.insert(accountCharges).values({
				userId: other.userId,
				accountId: card.id,
				name: 'X',
				kind: 'fee',
				monthlyMinor: 100n
			})
		).rejects.toThrow();
	});
});

describe('account edits', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('changes the type only before the account has movements', async () => {
		const { agent } = await signUp(t.app);
		const nu = await newAccount(agent, { name: 'Nu', kind: 'checking', openingBalanceMinor: 100 });
		// The opening balance is an adjustment, so the type can still change.
		const edited = await agent
			.patch(`/api/accounts/${nu.id}`)
			.send({ name: 'Nu tarjeta', kind: 'credit_card' })
			.expect(200);
		expect(edited.body.data).toMatchObject({ name: 'Nu tarjeta', kind: 'credit_card' });

		const categories = (await agent.get('/api/categories').expect(200)).body.data as {
			id: string;
			kind: string;
		}[];
		await agent
			.post('/api/transactions')
			.send({
				kind: 'expense',
				accountId: nu.id,
				categoryId: categories.find((c) => c.kind === 'expense')!.id,
				amountMinor: 5_000,
				occurredAt: '2026-11-20T15:00:00Z'
			})
			.expect(201);
		await agent.patch(`/api/accounts/${nu.id}`).send({ kind: 'savings' }).expect(409);
		// A savings goal held in an account keeps it from becoming a debt.
		const pocket = await newAccount(agent, { name: 'Bolsillo', kind: 'savings' });
		await agent
			.post('/api/goals')
			.send({ name: 'Carro', targetMinor: 100, currency: 'COP', accountId: pocket.id })
			.expect(201);
		const blocked = await agent
			.patch(`/api/accounts/${pocket.id}`)
			.send({ kind: 'credit_card' })
			.expect(409);
		expect(blocked.body.error.details).toEqual({ reason: 'goals' });
		await agent.patch(`/api/accounts/${pocket.id}`).send({ kind: 'investment' }).expect(200);

		// Sending the current type is not a change.
		await agent.patch(`/api/accounts/${nu.id}`).send({ kind: 'credit_card' }).expect(200);
	});
});
