import { createTestApp, signUp, type TestApp } from './helpers/app.js';

describe('debt plan', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('plans every debt, tracks its progress and keeps the order the user sets', async () => {
		const { agent } = await signUp(t.app);
		await agent.patch('/api/me/settings').send({ baseCurrency: 'COP' }).expect(200);
		const account = (kind: string, name: string, openingBalanceMinor?: number) =>
			agent
				.post('/api/accounts')
				.send({ name, kind, currency: 'COP', openingBalanceMinor })
				.expect(201)
				.then((res) => res.body.data.id as string);
		const checking = await account('checking', 'Nómina', 30_000_000);
		const card = await account('credit_card', 'Visa');
		const loan = await account('loan', 'Family', -50_000_000);
		const categories = (await agent.get('/api/categories').expect(200)).body.data as {
			id: string;
			name: string;
		}[];
		const category = (name: string) => categories.find((c) => c.name === name)!.id;
		await agent
			.post('/api/transactions')
			.send({
				kind: 'expense',
				accountId: card,
				categoryId: category('Shopping'),
				amountMinor: 30_000_000,
				occurredAt: '2026-11-20T12:00:00.000Z'
			})
			.expect(201);
		await agent
			.put(`/api/accounts/${card}/terms`)
			.send({ minimumPaymentMinor: 10_000_000, paymentDueDay: 10 })
			.expect(200);
		await agent
			.post('/api/recurring')
			.send({
				kind: 'income',
				description: 'Salary',
				amountMinor: 100_000_000,
				accountId: checking,
				categoryId: category('Salary'),
				cadence: { frequency: 'monthly', dayOfMonth: 25 },
				startsOn: '2026-11-01'
			})
			.expect(201);

		const plan = (await agent.get('/api/debts/plan?today=2026-12-01').expect(200)).body.data;
		// The smaller one first; both join with what they owe today.
		expect(plan.debts.map((d: { name: string }) => d.name)).toEqual(['Visa', 'Family']);
		expect(plan.debts[0]).toMatchObject({
			owedMinor: 30_000_000,
			startMinor: 30_000_000,
			startedOn: '2026-12-01',
			progressPct: 0,
			minimumMinor: 10_000_000,
			paidOffOn: null,
			// 200,000 spare today (the minimum on the 10th stays), the rest on the 10th.
			projectedPayoffOn: '2026-12-10'
		});
		expect(plan.debts[1]).toMatchObject({ projectedPayoffOn: '2026-12-25', minimumMinor: null });
		expect(plan).toMatchObject({
			totalOwedMinor: 80_000_000,
			monthlyMinimumMinor: 10_000_000,
			debtFreeOn: '2026-12-25',
			missingTerms: ['Family']
		});
		expect(plan.payments[0]).toEqual({
			date: '2026-12-01',
			debtId: card,
			amountMinor: 20_000_000,
			extra: true
		});

		// Paid off with a transfer: 100 %, and since when.
		await agent
			.post('/api/transactions')
			.send({
				kind: 'transfer',
				fromAccountId: checking,
				toAccountId: card,
				amountMinor: 30_000_000,
				occurredAt: '2026-12-01T15:00:00.000Z'
			})
			.expect(201);
		const after = (await agent.get('/api/debts/plan?today=2026-12-01').expect(200)).body.data;
		expect(after.debts[0]).toMatchObject({
			name: 'Visa',
			owedMinor: 0,
			paidMinor: 30_000_000,
			progressPct: 100,
			paidOffOn: '2026-12-01'
		});
		expect(after).toMatchObject({ totalPaidMinor: 30_000_000, monthlyMinimumMinor: 0 });

		// The user's order.
		const reordered = (
			await agent
				.put('/api/debts/plan/order?today=2026-12-01')
				.send({ order: [loan, card] })
				.expect(200)
		).body.data;
		expect(reordered.debts.map((d: { name: string }) => d.name)).toEqual(['Family', 'Visa']);
		await agent
			.put('/api/debts/plan/order')
			.send({ order: [checking] })
			.expect(422);
	});

	it("stops asking for a month's payment made outside the app", async () => {
		const { agent } = await signUp(t.app);
		await agent.patch('/api/me/settings').send({ baseCurrency: 'COP' }).expect(200);
		const account = (kind: string, name: string, openingBalanceMinor: number) =>
			agent
				.post('/api/accounts')
				.send({ name, kind, currency: 'COP', openingBalanceMinor })
				.expect(201)
				.then((res) => res.body.data.id as string);
		await account('checking', 'Nómina', 1_000_000);
		const card = await account('credit_card', 'Visa', -50_000_000);
		await agent
			.put(`/api/accounts/${card}/terms`)
			.send({ minimumPaymentMinor: 10_000_000, paymentDueDay: 1 })
			.expect(200);

		// Due on Dec 1 with nothing recorded: the plan asks for it today.
		const before = (await agent.get('/api/debts/plan?today=2026-12-02').expect(200)).body.data;
		expect(before.payments[0]).toEqual({
			date: '2026-12-02',
			debtId: card,
			amountMinor: 10_000_000,
			extra: false
		});

		// Paid in the bank's app: December is done, January still comes.
		const covered = (
			await agent
				.put(`/api/debts/plan/${card}/covered?today=2026-12-02`)
				.send({ covered: true })
				.expect(200)
		).body.data;
		expect(covered.debts[0].coveredThrough).toBe('2026-12-01');
		expect(covered.payments.filter((p: { date: string }) => p.date < '2027-01-01')).toEqual([]);
		expect(covered.payments[0]).toMatchObject({ date: '2027-01-01', amountMinor: 10_000_000 });

		// Taken back, and not before the due date.
		const undone = (
			await agent
				.put(`/api/debts/plan/${card}/covered?today=2026-12-02`)
				.send({ covered: false })
				.expect(200)
		).body.data;
		expect(undone.debts[0].coveredThrough).toBeNull();
		expect(undone.payments[0].date).toBe('2026-12-02');
		await agent
			.put(`/api/accounts/${card}/terms`)
			.send({ minimumPaymentMinor: 10_000_000, paymentDueDay: 15 })
			.expect(200);
		await agent
			.put(`/api/debts/plan/${card}/covered?today=2026-12-02`)
			.send({ covered: true })
			.expect(422);
	});
});
