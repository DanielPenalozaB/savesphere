import { createTestApp, signUp, type TestApp } from './helpers/app.js';

type Agent = Awaited<ReturnType<typeof signUp>>['agent'];

const today = new Date().toISOString().slice(0, 10);
const addDays = (date: string, days: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekday = new Date(`${today}T00:00:00Z`).getUTCDay();

async function setup(agent: Agent) {
	await agent.patch('/api/me/settings').send({ baseCurrency: 'COP' }).expect(200);
	const account = (kind: string, name: string, openingBalanceMinor?: number) =>
		agent
			.post('/api/accounts')
			.send({ name, kind, currency: 'COP', openingBalanceMinor })
			.expect(201)
			.then((res) => res.body.data.id as string);
	const checking = await account('checking', 'Nómina', 300_000_000);
	const card = await account('credit_card', 'Visa');
	const categories = (await agent.get('/api/categories').expect(200)).body.data as {
		id: string;
		kind: string;
	}[];
	const expense = categories.find((c) => c.kind === 'expense')!.id;
	const income = categories.find((c) => c.kind === 'income')!.id;
	const item = (body: Record<string, unknown>) =>
		agent
			.post('/api/recurring')
			.send({ cadence: { frequency: 'weekly', weekday }, startsOn: today, ...body })
			.expect(201);
	return { checking, card, expense, income, item };
}

describe('planning projection', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('projects available money from balances and recurring items', async () => {
		const { agent } = await signUp(t.app);
		const { checking, card, expense, income, item } = await setup(agent);
		await item({
			kind: 'expense',
			description: 'Gym',
			amountMinor: 10_000_000,
			accountId: checking,
			categoryId: expense
		});
		await item({
			kind: 'income',
			description: 'Freelance',
			amountMinor: 50_000_000,
			accountId: checking,
			categoryId: income
		});
		// Charged to the card: it moves the debt, not the money available.
		await item({
			kind: 'expense',
			description: 'Streaming',
			amountMinor: 4_000_000,
			accountId: card,
			categoryId: expense
		});

		const res = await agent.get(`/api/planning/projection?today=${today}&days=14`).expect(200);
		const projection = res.body.data;
		expect(projection).toMatchObject({
			currency: 'COP',
			today,
			startMinor: 300_000_000,
			cushionIsDefault: true,
			onDebtCount: 1
		});
		expect(projection.points).toHaveLength(15);
		// Today's dates are due but not recorded: they leave (and arrive) today.
		expect(projection.points[0]).toMatchObject({ date: today, balanceMinor: 340_000_000 });
		expect(projection.points[7]).toMatchObject({
			date: addDays(today, 7),
			balanceMinor: 380_000_000
		});
		expect(projection.points[7].events.map((e: { label: string }) => e.label)).toEqual([
			'Freelance',
			'Gym'
		]);
		// Gym + Streaming every week ≈ 4.35 weeks a month; the cushion is 10% of that.
		expect(projection.monthlyExpensesMinor).toBeGreaterThan(projection.monthlyIncomeMinor / 5);
		expect(projection.cushionMinor).toBe(
			Math.round(projection.monthlyExpensesMinor / 10 / 100) * 100
		);
	});

	it('keeps a cushion the user sets, until the base currency changes', async () => {
		const { agent } = await signUp(t.app);
		await setup(agent);
		await agent.patch('/api/me/settings').send({ cushionMinor: 50_000_000 }).expect(200);
		const custom = await agent.get('/api/planning/projection').expect(200);
		expect(custom.body.data).toMatchObject({ cushionMinor: 50_000_000, cushionIsDefault: false });

		// Saving the same currency keeps it; another currency resets it.
		await agent.patch('/api/me/settings').send({ baseCurrency: 'COP' }).expect(200);
		expect((await agent.get('/api/me/settings').expect(200)).body.data.cushionMinor).toBe(
			50_000_000
		);
		await agent.patch('/api/me/settings').send({ baseCurrency: 'USD' }).expect(200);
		const reset = await agent.get('/api/planning/projection').expect(200);
		expect(reset.body.data).toMatchObject({
			currency: 'USD',
			cushionIsDefault: true,
			startMinor: 0
		});
	});

	it('returns what happened since the last payday', async () => {
		const { agent } = await signUp(t.app);
		const { checking, expense, income, item } = await setup(agent);
		const savings = (
			await agent
				.post('/api/accounts')
				.send({ name: 'Ahorros', kind: 'savings', currency: 'COP' })
				.expect(201)
		).body.data.id as string;
		const payday = addDays(today, -3);
		await item({
			kind: 'income',
			description: 'Salary',
			amountMinor: 100_000_000,
			accountId: checking,
			categoryId: income,
			cadence: { frequency: 'weekly', weekday: new Date(`${payday}T00:00:00Z`).getUTCDay() },
			startsOn: addDays(today, -30)
		});
		const record = (body: Record<string, unknown>, daysAgo: number) =>
			agent
				.post('/api/transactions')
				.send({ ...body, occurredAt: `${addDays(today, -daysAgo)}T12:00:00.000Z` })
				.expect(201);
		const spend = { kind: 'expense', accountId: checking, categoryId: expense };
		await record(
			{
				kind: 'income',
				accountId: checking,
				categoryId: income,
				amountMinor: 100_000_000,
				description: 'Salary'
			},
			3
		);
		await record({ ...spend, amountMinor: 20_000_000, description: 'Market' }, 2);
		await record({ ...spend, amountMinor: 1_000_000, description: 'Before payday' }, 5);
		// Between two available accounts: the total doesn't move.
		await record(
			{ kind: 'transfer', fromAccountId: checking, toAccountId: savings, amountMinor: 5_000_000 },
			1
		);

		const res = await agent.get(`/api/planning/projection?today=${today}&days=14`).expect(200);
		const projection = res.body.data;
		expect(projection.startMinor).toBe(379_000_000);
		expect(projection.lastPayday).toBe(payday);
		// The opening balance is dated today, so it shows up today, not in the past.
		expect(
			projection.history.map((p: { date: string; balanceMinor: number }) => [
				p.date,
				p.balanceMinor
			])
		).toEqual([
			[payday, 99_000_000],
			[addDays(today, -2), 79_000_000],
			[addDays(today, -1), 79_000_000]
		]);
		expect(projection.history[1].events).toMatchObject([
			{ label: 'Market', amountMinor: -20_000_000 }
		]);
		expect(projection.history[2].events).toEqual([]);
	});

	it('takes payday from the day the salary was recorded, not its scheduled date', async () => {
		const { agent } = await signUp(t.app);
		const { checking, income, item } = await setup(agent);
		const due = addDays(today, -2);
		await item({
			kind: 'income',
			description: 'Salary',
			amountMinor: 100_000_000,
			accountId: checking,
			categoryId: income,
			cadence: { frequency: 'weekly', weekday: new Date(`${due}T00:00:00Z`).getUTCDay() },
			startsOn: addDays(today, -30)
		});
		// Entered by hand (not from the recurring item), paid a day early.
		await agent
			.post('/api/transactions')
			.send({
				kind: 'income',
				accountId: checking,
				categoryId: income,
				amountMinor: 100_000_000,
				occurredAt: `${addDays(today, -3)}T12:00:00.000Z`
			})
			.expect(201);

		const res = await agent.get(`/api/planning/projection?today=${today}&days=14`).expect(200);
		expect(res.body.data.lastPayday).toBe(addDays(today, -3));
		expect(res.body.data.history[0]).toMatchObject({ date: addDays(today, -3) });
	});

	it('has no history without recurring income', async () => {
		const { agent } = await signUp(t.app);
		await setup(agent);
		const res = await agent.get(`/api/planning/projection?today=${today}`).expect(200);
		expect(res.body.data).toMatchObject({ lastPayday: null, history: [] });
	});

	describe('purchase simulator', () => {
		async function withIncome(agent: Agent) {
			const ids = await setup(agent);
			await ids.item({
				kind: 'expense',
				description: 'Gym',
				amountMinor: 10_000_000,
				accountId: ids.checking,
				categoryId: ids.expense
			});
			await ids.item({
				kind: 'income',
				description: 'Freelance',
				amountMinor: 50_000_000,
				accountId: ids.checking,
				categoryId: ids.income
			});
			await agent.patch('/api/me/settings').send({ cushionMinor: 50_000_000 }).expect(200);
			return ids;
		}
		const simulate = (agent: Agent, body: Record<string, unknown>) =>
			agent.post('/api/planning/simulate').send({ today, on: today, itemName: 'TV', ...body });

		it('says yes, wait for a later day, or how many payments make it fit', async () => {
			const { agent } = await signUp(t.app);
			const { checking } = await withIncome(agent);

			// 3.000.000 + 400.000 today (pending dates) − 2.500.000 stays above the 500.000 cushion.
			const yes = await simulate(agent, { priceMinor: 250_000_000, accountId: checking }).expect(
				200
			);
			expect(yes.body.data).toMatchObject({
				currency: 'COP',
				verdict: 'affordable',
				onCredit: false,
				payments: [{ date: today, amountMinor: 250_000_000 }]
			});
			expect(yes.body.data.points).toHaveLength(61);
			expect(yes.body.data.points[0].balanceMinor).toBe(90_000_000);

			// 3.000.000 would leave 400.000 until next week's income.
			const wait = await simulate(agent, { priceMinor: 300_000_000, accountId: checking }).expect(
				200
			);
			expect(wait.body.data).toMatchObject({
				verdict: 'wait',
				recommendedOn: addDays(today, 7),
				alternativeInstallments: 2
			});

			const never = await simulate(agent, {
				priceMinor: 99_000_000_000,
				accountId: checking
			}).expect(200);
			expect(never.body.data).toMatchObject({ verdict: 'not_recommended', recommendedOn: null });
		});

		it('pays a card purchase on the next paydays', async () => {
			const { agent } = await signUp(t.app);
			const { card } = await withIncome(agent);
			const res = await simulate(agent, {
				priceMinor: 60_000_000,
				accountId: card,
				installments: 2
			}).expect(200);
			expect(res.body.data).toMatchObject({
				onCredit: true,
				verdict: 'affordable',
				payments: [
					{ date: addDays(today, 7), amountMinor: 30_000_000 },
					{ date: addDays(today, 14), amountMinor: 30_000_000 }
				]
			});
		});

		it('adds the card interest on several payments, on its payment day', async () => {
			const { agent } = await signUp(t.app);
			const { card } = await withIncome(agent);
			await agent
				.put(`/api/accounts/${card}/terms`)
				.send({ annualRatePpm: 280_100, paymentDueDay: 2 })
				.expect(200);
			const res = await simulate(agent, {
				priceMinor: 120_000_000,
				accountId: card,
				installments: 3,
				on: '2026-12-10',
				today: '2026-12-10'
			}).expect(200);
			expect(res.body.data).toMatchObject({ annualRatePpm: 280_100, interestMinor: 5_024_064 });
			expect(res.body.data.payments.map((p: { date: string }) => p.date)).toEqual([
				'2027-01-02',
				'2027-02-02',
				'2027-03-02'
			]);

			// An interest-free promotion; and one payment never pays interest.
			const promo = await simulate(agent, {
				priceMinor: 120_000_000,
				accountId: card,
				installments: 3,
				annualRatePpm: 0
			}).expect(200);
			expect(promo.body.data).toMatchObject({ annualRatePpm: 0, interestMinor: 0 });
			const once = await simulate(agent, { priceMinor: 120_000_000, accountId: card }).expect(200);
			expect(once.body.data).toMatchObject({ annualRatePpm: 0, interestMinor: 0 });
		});

		it('rejects another currency, a past date and accounts that are not yours', async () => {
			const { agent } = await signUp(t.app);
			const { checking } = await withIncome(agent);
			const usd = (
				await agent
					.post('/api/accounts')
					.send({ name: 'Dólares', kind: 'savings', currency: 'USD' })
					.expect(201)
			).body.data.id as string;
			await simulate(agent, { priceMinor: 1, accountId: usd }).expect(422);
			await simulate(agent, { priceMinor: 1, accountId: checking, on: addDays(today, -1) }).expect(
				422
			);
			const other = await signUp(t.app);
			await other.agent.patch('/api/me/settings').send({ baseCurrency: 'COP' }).expect(200);
			await simulate(other.agent, { priceMinor: 1, accountId: checking }).expect(404);
			await simulate(agent, { priceMinor: 0, accountId: checking }).expect(422);
		});
	});

	it('rejects a horizon out of range', async () => {
		const { agent } = await signUp(t.app);
		await agent.get('/api/planning/projection?days=500').expect(422);
	});
});

describe('planning month', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('breaks a month into income, fixed expenses, debt payments and the budget', async () => {
		const { agent } = await signUp(t.app);
		const { checking, card, item } = await setup(agent);
		const categories = (await agent.get('/api/categories').expect(200)).body.data as {
			id: string;
			name: string;
		}[];
		const category = (name: string) => categories.find((c) => c.name === name)!.id;
		const monthly = (dayOfMonth: number) => ({
			cadence: { frequency: 'monthly', dayOfMonth },
			startsOn: '2026-11-01'
		});
		await item({
			kind: 'income',
			description: 'Salary',
			amountMinor: 800_000_000,
			accountId: checking,
			categoryId: category('Salary'),
			...monthly(28)
		});
		await item({
			kind: 'expense',
			description: 'Rent',
			amountMinor: 220_000_000,
			accountId: checking,
			categoryId: category('Housing'),
			...monthly(5)
		});
		// Charged to the card: still a fixed expense of the month.
		await item({
			kind: 'expense',
			description: 'Streaming',
			amountMinor: 2_500_000,
			accountId: card,
			categoryId: category('Subscriptions'),
			...monthly(10)
		});

		// What's owed on the card and its minimum; a loan without a saved minimum.
		await agent
			.post('/api/accounts')
			.send({ name: 'Car loan', kind: 'loan', currency: 'COP', openingBalanceMinor: -50_000_000 })
			.expect(201);
		await agent
			.post('/api/transactions')
			.send({
				kind: 'expense',
				accountId: card,
				categoryId: category('Shopping'),
				amountMinor: 200_000_000,
				occurredAt: '2026-11-20T12:00:00.000Z'
			})
			.expect(201);
		await agent
			.put(`/api/accounts/${card}/terms`)
			.send({ minimumPaymentMinor: 29_000_000, paymentDueDay: 2 })
			.expect(200);

		const budget = (
			await agent
				.post('/api/budgets')
				.send({
					name: 'Mensual',
					currency: 'COP',
					startsOn: '2026-12-01',
					limits: [
						{ categoryId: category('Housing'), limitMinor: 220_000_000, bucket: 'needs' },
						{ categoryId: category('Food & Groceries'), limitMinor: 90_000_000, bucket: 'needs' },
						{ categoryId: category('Dining Out'), limitMinor: 20_000_000, bucket: 'wants' }
					]
				})
				.expect(201)
		).body.data;
		// December only: 5,000,000 moves from Dining Out to Food & Groceries.
		await agent
			.post(`/api/budgets/${budget.id}/transfers`)
			.send({
				fromCategoryId: category('Dining Out'),
				toCategoryId: category('Food & Groceries'),
				amountMinor: 5_000_000,
				month: '2026-12'
			})
			.expect(201);

		const plan = (await agent.get('/api/planning/month?today=2026-12-01&month=2026-12').expect(200))
			.body.data;
		expect(plan).toMatchObject({
			currency: 'COP',
			month: '2026-12',
			incomeMinor: 800_000_000,
			fixedMinor: 222_500_000,
			debtMinor: 29_000_000,
			freeMinor: 548_500_000,
			budgets: ['Mensual'],
			// Food 95M + Dining 15M; Housing is already fixed.
			budgetedMinor: 110_000_000,
			unassignedMinor: 438_500_000
		});
		expect(plan.income).toEqual([
			expect.objectContaining({ label: 'Salary', amountMinor: 800_000_000, dates: ['2026-12-28'] })
		]);
		expect(plan.debts).toEqual([
			expect.objectContaining({
				label: 'Visa',
				kind: 'credit_card',
				owedMinor: 200_000_000,
				paymentMinor: 29_000_000,
				dueDay: 2
			}),
			expect.objectContaining({ label: 'Car loan', kind: 'loan', paymentMinor: null })
		]);
		expect(plan.envelopes).toContainEqual({
			categoryId: category('Housing'),
			limitMinor: 220_000_000,
			fixedMinor: 220_000_000,
			extraMinor: 0
		});

		// Before the budget starts: no envelopes.
		const november = (
			await agent.get('/api/planning/month?today=2026-12-01&month=2026-11').expect(200)
		).body.data;
		expect(november).toMatchObject({ budgets: [], budgetedMinor: 0 });
		await agent.get('/api/planning/month?month=2026-13').expect(422);
	});
});

describe('planning projection with commitments', () => {
	let t: TestApp;
	beforeAll(async () => {
		t = await createTestApp();
	});
	afterAll(() => t.close());

	it('takes out card minimums on their due day and spreads the budget over the month', async () => {
		const { agent } = await signUp(t.app);
		const { checking, card } = await setup(agent);
		const categories = (await agent.get('/api/categories').expect(200)).body.data as {
			id: string;
			name: string;
		}[];
		const category = (name: string) => categories.find((c) => c.name === name)!.id;
		const expense = (accountId: string, name: string, amountMinor: number, occurredAt: string) =>
			agent
				.post('/api/transactions')
				.send({ kind: 'expense', accountId, categoryId: category(name), amountMinor, occurredAt })
				.expect(201);

		// The card owes 200M, minimum 29M on the 2nd; 10M of it was already paid on Nov 25.
		await expense(card, 'Shopping', 200_000_000, '2026-11-20T12:00:00.000Z');
		await agent
			.put(`/api/accounts/${card}/terms`)
			.send({ minimumPaymentMinor: 29_000_000, paymentDueDay: 2 })
			.expect(200);
		await agent
			.post('/api/transactions')
			.send({
				kind: 'transfer',
				fromAccountId: checking,
				toAccountId: card,
				amountMinor: 10_000_000,
				occurredAt: '2026-11-25T12:00:00.000Z'
			})
			.expect(201);
		// A loan with debt but no minimum saved: listed as missing.
		await agent
			.post('/api/accounts')
			.send({ name: 'Car loan', kind: 'loan', currency: 'COP', openingBalanceMinor: -50_000_000 })
			.expect(201);

		// Food: 90M a month, 10M already spent today.
		const budget = (
			await agent
				.post('/api/budgets')
				.send({
					name: 'Mensual',
					currency: 'COP',
					startsOn: '2026-12-01',
					limits: [
						{ categoryId: category('Food & Groceries'), limitMinor: 90_000_000, bucket: 'needs' }
					]
				})
				.expect(201)
		).body.data;
		await expense(checking, 'Food & Groceries', 10_000_000, '2026-12-01T15:00:00.000Z');

		const get = async (commitments: boolean) =>
			(
				await agent
					.get(`/api/planning/projection?today=2026-12-01&days=40&commitments=${commitments}`)
					.expect(200)
			).body.data;
		const plain = await get(false);
		const full = await get(true);
		expect(plain.commitments).toBeNull();
		expect(full.commitments).toEqual({
			debtIds: [card],
			budgetId: budget.id,
			missing: ['Car loan']
		});

		const at = (p: { points: { date: string; balanceMinor: number }[] }, date: string) =>
			p.points.find((point) => point.date === date)!.balanceMinor;
		const dec2 = full.points.find((p: { date: string }) => p.date === '2026-12-02');
		expect(dec2.events).toContainEqual({ id: card, label: 'Visa', amountMinor: -19_000_000 });
		// By Jan 10: 19M + 29M card, 80M left of December's food, 10 days of January's 90M / 31.
		expect(at(plain, '2027-01-10') - at(full, '2027-01-10')).toBe(
			19_000_000 + 29_000_000 + 80_000_000 + 10 * 2_903_226
		);
	});
});
