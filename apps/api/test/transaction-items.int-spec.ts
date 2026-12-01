import { createTestApp, signUp, type Agent, type TestApp } from './helpers/app.js';

async function groceries(agent: Agent) {
	const account = await agent
		.post('/api/accounts')
		.send({ name: 'Nómina', kind: 'savings', currency: 'COP' })
		.expect(201);
	const categories = (await agent.get('/api/categories').expect(200)).body.data as {
		id: string;
		kind: string;
	}[];
	const expense = categories.find((c) => c.kind === 'expense')!.id;
	const income = categories.find((c) => c.kind === 'income')!.id;
	const tx = await agent
		.post('/api/transactions')
		.send({
			kind: 'expense',
			accountId: account.body.data.id,
			categoryId: expense,
			amountMinor: 35_038_000,
			occurredAt: '2026-11-28T17:00:00.000Z',
			description: 'Tiendas Ara'
		})
		.expect(201);
	return { accountId: account.body.data.id as string, income, id: tx.body.data.id as string };
}

describe('expense detail', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('lists what was bought and checks it against the total', async () => {
		const { agent } = await signUp(t.app);
		const { id } = await groceries(agent);
		expect((await agent.get(`/api/transactions/${id}/items`).expect(200)).body.data).toBeNull();

		const put = await agent
			.put(`/api/transactions/${id}/items`)
			.send({
				items: [
					{ label: 'Arroz 5 kg', quantity: 2, unitPriceMinor: 1_890_000 },
					{ label: 'Leche 6 u', unitPriceMinor: 2_160_000 },
					{ label: 'Pañal Winny Gold Etapa 6', quantity: 4, unitPriceMinor: 9_650_000 }
				]
			})
			.expect(200);
		// Each line is quantity × unit price; without a quantity, one.
		expect(put.body.data).toMatchObject({
			transactionId: id,
			currency: 'COP',
			itemsMinor: 44_540_000,
			totalMinor: 35_038_000,
			differenceMinor: 9_502_000,
			items: [
				{ label: 'Arroz 5 kg', quantity: 2, unitPriceMinor: 1_890_000, amountMinor: 3_780_000 },
				{ label: 'Leche 6 u', quantity: 1, unitPriceMinor: 2_160_000, amountMinor: 2_160_000 },
				{
					label: 'Pañal Winny Gold Etapa 6',
					quantity: 4,
					unitPriceMinor: 9_650_000,
					amountMinor: 38_600_000
				}
			]
		});
		expect((await agent.get(`/api/transactions/${id}`).expect(200)).body.data.hasItems).toBe(true);

		await agent.delete(`/api/transactions/${id}/items`).expect(200);
		await agent.delete(`/api/transactions/${id}/items`).expect(404);
		expect((await agent.get(`/api/transactions/${id}`).expect(200)).body.data.hasItems).toBe(false);
	});

	it('only exists for your own expenses, and goes away when it stops being one', async () => {
		const { agent } = await signUp(t.app);
		const { id, accountId, income } = await groceries(agent);
		const items = { items: [{ label: 'Pan', unitPriceMinor: 500_000 }] };
		await agent.put(`/api/transactions/${id}/items`).send(items).expect(200);
		await agent.put(`/api/transactions/${id}/items`).send({ items: [] }).expect(422);
		await agent
			.put(`/api/transactions/${id}/items`)
			.send({ items: [{ label: 'Pan', quantity: 0, unitPriceMinor: 1 }] })
			.expect(422);

		const other = await signUp(t.app);
		await other.agent.get(`/api/transactions/${id}/items`).expect(404);
		await other.agent.put(`/api/transactions/${id}/items`).send(items).expect(404);

		await agent
			.put(`/api/transactions/${id}`)
			.send({
				kind: 'income',
				accountId,
				categoryId: income,
				amountMinor: 1_000,
				occurredAt: '2026-11-28T17:00:00.000Z'
			})
			.expect(200);
		await agent.get(`/api/transactions/${id}/items`).expect(422);
	});
});
