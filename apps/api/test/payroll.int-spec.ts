import { createTestApp, signUp, type Agent, type TestApp } from './helpers/app.js';

async function salary(
	agent: Agent,
	amountMinor = 853_629_000,
	occurredAt = '2026-11-27T17:00:00.000Z'
) {
	const account = await agent
		.post('/api/accounts')
		.send({ name: 'Nómina', kind: 'savings', currency: 'COP' })
		.expect(201);
	const categories = (await agent.get('/api/categories').expect(200)).body.data as {
		id: string;
		kind: string;
	}[];
	const income = categories.find((c) => c.kind === 'income')!.id;
	const expense = categories.find((c) => c.kind === 'expense')!.id;
	const tx = await agent
		.post('/api/transactions')
		.send({
			kind: 'income',
			accountId: account.body.data.id,
			categoryId: income,
			amountMinor,
			occurredAt,
			description: 'Nómina noviembre'
		})
		.expect(201);
	return {
		accountId: account.body.data.id as string,
		income,
		expense,
		id: tx.body.data.id as string
	};
}

const november = {
	employer: 'Sistemas Colombia SAS',
	period: '2026-11',
	lines: [
		{ kind: 'deduction', label: 'Descuento salud', amountMinor: 36_476_000 },
		{ kind: 'earning', label: 'Sueldo básico', amountMinor: 911_900_000 },
		{ kind: 'earning', label: 'Reintegro guardería', amountMinor: 50_000_000 },
		{ kind: 'deduction', label: 'Descuento pensión', amountMinor: 36_476_000 },
		{ kind: 'deduction', label: 'Descuento solidaridad', amountMinor: 9_119_000 },
		{ kind: 'deduction', label: 'Retención en la fuente', amountMinor: 26_200_000 }
	]
};

describe('payslips', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('breaks an income down and checks it against what arrived', async () => {
		const { agent } = await signUp(t.app);
		const { id } = await salary(agent);
		expect((await agent.get(`/api/transactions/${id}/payslip`).expect(200)).body.data).toBeNull();

		const put = await agent.put(`/api/transactions/${id}/payslip`).send(november).expect(200);
		expect(put.body.data).toMatchObject({
			transactionId: id,
			employer: 'Sistemas Colombia SAS',
			period: '2026-11',
			currency: 'COP',
			earningsMinor: 961_900_000,
			deductionsMinor: 108_271_000,
			netMinor: 853_629_000,
			depositMinor: 853_629_000,
			differenceMinor: 0
		});
		// Earnings first, then deductions, keeping their order.
		expect(put.body.data.lines.map((l: { label: string }) => l.label)).toEqual([
			'Sueldo básico',
			'Reintegro guardería',
			'Descuento salud',
			'Descuento pensión',
			'Descuento solidaridad',
			'Retención en la fuente'
		]);
		const movement = await agent.get(`/api/transactions/${id}`).expect(200);
		expect(movement.body.data.hasPayslip).toBe(true);

		// Replacing it: a missing line shows as a difference with the deposit.
		const short = await agent
			.put(`/api/transactions/${id}/payslip`)
			.send({ ...november, employer: null, lines: november.lines.slice(0, 5) })
			.expect(200);
		expect(short.body.data).toMatchObject({ employer: null, differenceMinor: 26_200_000 });

		await agent.delete(`/api/transactions/${id}/payslip`).expect(200);
		await agent.delete(`/api/transactions/${id}/payslip`).expect(404);
		expect((await agent.get(`/api/transactions/${id}`).expect(200)).body.data.hasPayslip).toBe(
			false
		);
	});

	it('starts from the latest one and adds up the year by concept', async () => {
		const { agent } = await signUp(t.app);
		const first = await salary(agent);
		await agent.put(`/api/transactions/${first.id}/payslip`).send(november).expect(200);
		const second = await agent
			.post('/api/transactions')
			.send({
				kind: 'income',
				accountId: first.accountId,
				categoryId: first.income,
				amountMinor: 853_629_000,
				occurredAt: '2026-12-24T17:00:00.000Z'
			})
			.expect(201);
		await agent
			.put(`/api/transactions/${second.body.data.id}/payslip`)
			.send({ ...november, period: '2026-12' })
			.expect(200);

		const latest = await agent.get('/api/payslips/latest').expect(200);
		expect(latest.body.data.period).toBe('2026-12');
		// Only from incomes in the same category.
		expect(
			(await agent.get(`/api/payslips/latest?categoryId=${first.income}`).expect(200)).body.data
				.period
		).toBe('2026-12');
		expect(
			(await agent.get(`/api/payslips/latest?categoryId=${first.expense}`).expect(200)).body.data
		).toBeNull();

		const year = (await agent.get('/api/payslips/year?year=2026').expect(200)).body.data;
		expect(year.totals).toHaveLength(1);
		expect(year.totals[0]).toMatchObject({
			currency: 'COP',
			count: 2,
			netMinor: 1_707_258_000,
			deductionsMinor: 216_542_000
		});
		expect(year.totals[0].concepts[0]).toEqual({
			kind: 'earning',
			label: 'Sueldo básico',
			amountMinor: 1_823_800_000
		});
		expect((await agent.get('/api/payslips/year?year=2025').expect(200)).body.data.totals).toEqual(
			[]
		);
	});

	it('only exists for your own income, and goes away when it stops being income', async () => {
		const { agent } = await signUp(t.app);
		const { id, accountId, expense } = await salary(agent);
		await agent.put(`/api/transactions/${id}/payslip`).send(november).expect(200);

		// Validation: no earnings, bad period.
		await agent
			.put(`/api/transactions/${id}/payslip`)
			.send({ ...november, lines: november.lines.filter((l) => l.kind === 'deduction') })
			.expect(422);
		await agent
			.put(`/api/transactions/${id}/payslip`)
			.send({ ...november, period: '2026-13' })
			.expect(422);

		const other = await signUp(t.app);
		await other.agent.get(`/api/transactions/${id}/payslip`).expect(404);
		await other.agent.put(`/api/transactions/${id}/payslip`).send(november).expect(404);

		// Edited into an expense: the payslip no longer applies.
		await agent
			.put(`/api/transactions/${id}`)
			.send({
				kind: 'expense',
				accountId,
				categoryId: expense,
				amountMinor: 1_000,
				occurredAt: '2026-11-27T17:00:00.000Z'
			})
			.expect(200);
		await agent.get(`/api/transactions/${id}/payslip`).expect(422);
		await agent.put(`/api/transactions/${id}/payslip`).send(november).expect(422);
	});
});
