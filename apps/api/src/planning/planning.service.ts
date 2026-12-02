import { Inject, Injectable } from '@nestjs/common';
import {
	isDebtKind,
	minorUnitOf,
	type Account,
	type Budget,
	type MonthPlan as MonthPlanDto,
	type Projection,
	type PurchaseSimulation as PurchaseSimulationDto,
	type SimulatePurchaseInput
} from '@savesphere/contracts';
import {
	addDays,
	budgetSpending,
	cashFlowHistory,
	debtPayments,
	defaultCushionMinor,
	effectiveLimits,
	lastPayday,
	monthBounds,
	monthPlan,
	shiftMonth,
	projectCashFlow,
	simulatePurchase,
	type CashFlowPoint,
	type DatedCashFlowEvent,
	type ReceivedIncome
} from '@savesphere/core';
import {
	accountTerms,
	accounts,
	categories,
	transactionEntries,
	transactions,
	userSettings,
	type Database
} from '@savesphere/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AccountsService } from '../accounts/accounts.service.js';
import { BudgetsService } from '../budgets/budgets.service.js';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';
import { RecurringService } from '../recurring/recurring.service.js';

const todayUtc = () => new Date().toISOString().slice(0, 10);
/** The simulator searches the same 60 days as the projection, and looks 30 more past them. */
const SEARCH_DAYS = 60;
const SIMULATION_DAYS = 90;

/** Looks ahead: how available money moves with recurring income and expenses. */
@Injectable()
export class PlanningService {
	constructor(
		@Inject(DB) private readonly db: Database,
		private readonly accounts: AccountsService,
		private readonly budgets: BudgetsService,
		private readonly recurring: RecurringService
	) {}

	async projection(
		userId: string,
		today = todayUtc(),
		days = 60,
		withCommitments = false
	): Promise<Projection> {
		const ctx = await this.context(userId, today);
		const { settings, currency, available, startMinor, flows, pending } = ctx;
		const commitments = withCommitments ? await this.commitments(userId, ctx, today, days) : null;
		const { points, lowest } = projectCashFlow({
			today,
			days,
			startMinor,
			flows,
			pending,
			extra: commitments?.events
		});

		const payday = lastPayday(
			flows,
			today,
			await this.receivedIncome(userId, [...available], settings.timezone, today, flows)
		);
		const history = payday
			? await this.history(userId, [...available], settings.timezone, payday, today, startMinor)
			: [];

		return {
			currency,
			today,
			startMinor,
			cushionMinor: ctx.cushionMinor,
			cushionIsDefault: settings.cushion === null,
			monthlyIncomeMinor: ctx.monthlyIncomeMinor,
			monthlyExpensesMinor: ctx.monthlyExpensesMinor,
			points,
			lowest,
			lastPayday: payday,
			history,
			onDebtCount: ctx.onDebtCount,
			commitments: commitments && {
				debtIds: commitments.debtIds,
				budgetId: commitments.budgetId,
				missing: commitments.missing
			}
		};
	}

	/**
	 * "Can I afford it?": the purchase on the projection, with a verdict from rules (no AI, nothing
	 * saved). Paid with a card, its money leaves on the paydays after it, when the card is paid.
	 */
	async simulate(userId: string, input: SimulatePurchaseInput): Promise<PurchaseSimulationDto> {
		const today = input.today ?? todayUtc();
		const ctx = await this.context(userId, today);
		const account = ctx.accounts.find((a) => a.id === input.accountId && !a.archivedAt);
		if (!account) throw AppError.notFound('Account');
		if (account.currency !== ctx.currency) {
			throw AppError.validation('The account must be in your base currency');
		}
		if (input.on < today) throw AppError.validation('The purchase date cannot be in the past');
		const onCredit = isDebtKind(account.kind);
		const [terms] = onCredit
			? await this.db
					.select({ rate: accountTerms.annualRatePpm, dueDay: accountTerms.paymentDueDay })
					.from(accountTerms)
					.where(and(eq(accountTerms.userId, userId), eq(accountTerms.accountId, account.id)))
			: [];
		const annualRatePpm = input.annualRatePpm ?? terms?.rate ?? 0;
		const commitments = input.commitments
			? await this.commitments(userId, ctx, today, SIMULATION_DAYS)
			: null;

		const result = simulatePurchase({
			today,
			days: SIMULATION_DAYS,
			searchDays: SEARCH_DAYS,
			startMinor: ctx.startMinor,
			flows: ctx.flows,
			pending: ctx.pending,
			extra: commitments?.events,
			cushionMinor: ctx.cushionMinor,
			priceMinor: input.priceMinor,
			on: input.on,
			installments: input.installments,
			onCredit,
			annualRatePpm,
			dueDay: terms?.dueDay ?? null,
			label: input.itemName
		});
		return {
			currency: ctx.currency,
			today,
			cushionMinor: ctx.cushionMinor,
			onCredit,
			annualRatePpm: input.installments > 1 ? annualRatePpm : 0,
			...result,
			// The chart shows the same days as the projection.
			points: result.points.slice(0, SEARCH_DAYS + 1)
		};
	}

	/**
	 * Where a month's money goes: recurring income − fixed expenses − minimum payments of cards and
	 * loans = free to spend; then what the monthly budget's envelopes take beyond those fixed
	 * expenses. Debts count what's owed today and their saved minimum.
	 */
	async month(
		userId: string,
		today = todayUtc(),
		month = today.slice(0, 7)
	): Promise<MonthPlanDto> {
		const { from, to } = monthBounds(month);
		const ctx = await this.context(userId, today);
		const { currency } = ctx;
		const flows = (kind: 'expense' | 'income') =>
			ctx.active
				.filter((item) => item.kind === kind)
				.map((item) => ({
					id: item.id,
					label: item.description,
					categoryId: item.categoryId,
					amountMinor: item.amountMinor,
					schedule: { cadence: item.cadence, startsOn: item.startsOn, endsOn: item.endsOn }
				}));

		const debts = await this.debts(userId, ctx);
		const lastDay = addDays(to, -1);
		const { budgets, limits } = await this.monthLimits(userId, currency, month, from, lastDay);

		const plan = monthPlan({
			month,
			income: flows('income'),
			expenses: flows('expense'),
			debts,
			envelopes: [...limits].map(([categoryId, limitMinor]) => ({ categoryId, limitMinor }))
		});
		return {
			currency,
			today,
			budgets: budgets.map((b) => b.name),
			...plan,
			debts: plan.debts.map((debt) => ({
				...debt,
				kind: debts.find((d) => d.id === debt.id)!.kind
			}))
		};
	}

	/** Cards and loans in the base currency, with what's owed and their saved minimum. */
	private async debts(userId: string, ctx: { accounts: Account[]; currency: string }) {
		const accounts = ctx.accounts.filter(
			(a) => !a.archivedAt && isDebtKind(a.kind) && a.currency === ctx.currency
		);
		if (accounts.length === 0) return [];
		const terms = await this.db
			.select({
				accountId: accountTerms.accountId,
				minimum: accountTerms.minimumPaymentMinor,
				dueDay: accountTerms.paymentDueDay
			})
			.from(accountTerms)
			.where(
				and(
					eq(accountTerms.userId, userId),
					inArray(
						accountTerms.accountId,
						accounts.map((a) => a.id)
					)
				)
			);
		return accounts.map((a) => {
			const saved = terms.find((t) => t.accountId === a.id);
			return {
				id: a.id,
				label: a.name,
				kind: a.kind as 'credit_card' | 'loan',
				owedMinor: -a.balanceMinor,
				minimumMinor: saved?.minimum == null ? null : toSafeNumber(saved.minimum),
				dueDay: saved?.dueDay ?? null
			};
		});
	}

	/**
	 * Monthly budgets in the base currency that overlap `month` (`from` … `lastDay`), and their
	 * envelopes' limits added together, after that month's moves between envelopes.
	 */
	private async monthLimits(
		userId: string,
		currency: string,
		month: string,
		from: string,
		lastDay: string,
		all?: Budget[]
	) {
		const budgets = (all ?? (await this.budgets.list(userId))).filter(
			(b) =>
				b.period === 'monthly' &&
				b.currency === currency &&
				b.startsOn <= lastDay &&
				(b.endsOn === null || b.endsOn >= from)
		);
		const limits = new Map<string, number>();
		for (const budget of budgets) {
			const moved = effectiveLimits(
				budget.limits,
				await this.budgets.transfers(userId, budget.id, month)
			);
			for (const [categoryId, limitMinor] of moved) {
				limits.set(categoryId, (limits.get(categoryId) ?? 0) + limitMinor);
			}
		}
		return { budgets, limits };
	}

	/**
	 * What the projection leaves out by default, as dated outflows: card and loan minimums on their
	 * due days (less what was paid into them), and the monthly budget's day-to-day spending.
	 */
	private async commitments(
		userId: string,
		ctx: Awaited<ReturnType<PlanningService['context']>>,
		today: string,
		days: number
	) {
		const { currency, settings } = ctx;
		const day = sql<string>`to_char(${transactions.occurredAt} at time zone ${settings.timezone}, 'YYYY-MM-DD')`;

		const debts = (await this.debts(userId, ctx)).filter((d) => d.owedMinor > 0);
		const counted = debts.filter(
			(d): d is typeof d & { minimumMinor: number; dueDay: number } =>
				d.minimumMinor !== null && d.dueDay !== null
		);
		// Money paid into them lately (transfers in), to count against this month's due date.
		const payments =
			counted.length === 0
				? []
				: await this.db
						.select({
							accountId: transactionEntries.accountId,
							date: day,
							amountMinor: transactionEntries.amountMinor
						})
						.from(transactionEntries)
						.innerJoin(transactions, eq(transactions.id, transactionEntries.transactionId))
						.where(
							and(
								eq(transactionEntries.userId, userId),
								eq(transactions.kind, 'transfer'),
								isNull(transactions.deletedAt),
								inArray(
									transactionEntries.accountId,
									counted.map((d) => d.id)
								),
								sql`${transactionEntries.amountMinor} > 0`,
								sql`${day} between ${addDays(today, -70)} and ${today}`
							)
						);
		const debtEvents = debtPayments(
			counted.map((d) => ({
				...d,
				payments: payments
					.filter((p) => p.accountId === d.id)
					.map((p) => ({ date: p.date, amountMinor: toSafeNumber(p.amountMinor) }))
			})),
			today,
			days
		);

		// The budget, month by month up to the horizon.
		const all = await this.budgets.list(userId);
		const limitsBy = new Map<string, { categoryId: string; limitMinor: number }[]>();
		let budgetId: string | null = null;
		let budgetName = '';
		const end = addDays(today, days);
		for (let month = today.slice(0, 7); `${month}-01` <= end; month = shiftMonth(month, 1)) {
			const { from, to } = monthBounds(month);
			const { budgets, limits } = await this.monthLimits(
				userId,
				currency,
				month,
				from,
				addDays(to, -1),
				all
			);
			if (budgets.length > 0 && budgetId === null) {
				budgetId = budgets[0]!.id;
				budgetName = budgets.map((b) => b.name).join(', ');
			}
			limitsBy.set(
				month,
				[...limits].map(([categoryId, limitMinor]) => ({ categoryId, limitMinor }))
			);
		}

		let budgetEvents: DatedCashFlowEvent[] = [];
		if (budgetId !== null) {
			const { from } = monthBounds(today.slice(0, 7));
			// Spent this month per category, whatever account paid it.
			const spent = await this.db
				.select({
					categoryId: transactions.categoryId,
					amountMinor: sql<string>`-sum(${transactionEntries.amountMinor})`
				})
				.from(transactionEntries)
				.innerJoin(transactions, eq(transactions.id, transactionEntries.transactionId))
				.innerJoin(accounts, eq(accounts.id, transactionEntries.accountId))
				.where(
					and(
						eq(transactions.userId, userId),
						eq(transactions.kind, 'expense'),
						isNull(transactions.deletedAt),
						eq(accounts.currency, currency),
						sql`${day} between ${from} and ${today}`
					)
				)
				.groupBy(transactions.categoryId);
			budgetEvents = budgetSpending(
				{
					id: budgetId,
					label: budgetName,
					limits: (month) => limitsBy.get(month) ?? [],
					spentThisMonth: new Map(
						spent
							.filter((row) => row.categoryId !== null)
							.map((row) => [row.categoryId!, Number(row.amountMinor)])
					),
					fixed: ctx.active
						.filter((item) => item.kind === 'expense')
						.map((item) => ({
							categoryId: item.categoryId,
							amountMinor: item.amountMinor,
							schedule: { cadence: item.cadence, startsOn: item.startsOn, endsOn: item.endsOn },
							except: item.handledAhead
						}))
				},
				today,
				days
			);
		}

		return {
			events: [...debtEvents, ...budgetEvents],
			debtIds: counted.map((d) => d.id),
			budgetId,
			missing: debts.filter((d) => d.minimumMinor === null || d.dueDay === null).map((d) => d.label)
		};
	}

	/** What the projection and the simulator start from: balances, recurring items, cushion. */
	private async context(userId: string, today: string) {
		const [settings] = await this.db
			.select({
				currency: userSettings.baseCurrency,
				cushion: userSettings.cushionMinor,
				timezone: userSettings.timezone
			})
			.from(userSettings)
			.where(eq(userSettings.userId, userId));
		if (!settings) throw AppError.notFound('Settings');
		const currency = settings.currency;

		// Due dates first: asking for them records automatic items, which moves balances.
		const due = await this.recurring.due(userId, today);
		const [accounts, items] = await Promise.all([
			this.accounts.list(userId),
			this.recurring.list(userId, today)
		]);

		// Money the user has: not cards or loans, counted in totals, in the base currency.
		const available = new Set(
			accounts
				.filter(
					(a) =>
						!a.archivedAt && a.includeInTotals && !isDebtKind(a.kind) && a.currency === currency
				)
				.map((a) => a.id)
		);
		const debtIds = new Set(accounts.filter((a) => isDebtKind(a.kind)).map((a) => a.id));
		const startMinor = accounts
			.filter((a) => available.has(a.id))
			.reduce((sum, a) => sum + a.balanceMinor, 0);
		const signed = (kind: 'expense' | 'income', amountMinor: number) =>
			kind === 'expense' ? -amountMinor : amountMinor;

		const active = items.filter((item) => !item.paused && item.currency === currency);
		const monthly = (kind: 'expense' | 'income') =>
			active.filter((i) => i.kind === kind).reduce((sum, i) => sum + i.monthlyEquivalentMinor, 0);
		const monthlyExpensesMinor = monthly('expense');

		const flows = active
			.filter((item) => available.has(item.accountId))
			.map((item) => ({
				id: item.id,
				categoryId: item.categoryId,
				label: item.description,
				amountMinor: signed(item.kind, item.amountMinor),
				schedule: { cadence: item.cadence, startsOn: item.startsOn, endsOn: item.endsOn },
				except: item.handledAhead
			}));
		const pending = due
			.filter((d) => available.has(d.accountId))
			.map((d) => ({
				id: d.recurringId,
				label: d.description,
				amountMinor: signed(d.kind, d.amountMinor)
			}));

		return {
			settings,
			currency,
			accounts,
			/** Recurring items not paused, in the base currency. */
			active,
			available,
			startMinor,
			flows,
			pending,
			monthlyExpensesMinor,
			monthlyIncomeMinor: monthly('income'),
			cushionMinor:
				settings.cushion !== null
					? toSafeNumber(settings.cushion)
					: defaultCushionMinor(monthlyExpensesMinor, minorUnitOf(currency)),
			onDebtCount: active.filter((i) => i.kind === 'expense' && debtIds.has(i.accountId)).length
		};
	}

	/**
	 * Income recorded in the last months, tied to the recurring item it pays: the one it was
	 * recorded from, or any income item in its category (a salary entered by hand).
	 */
	private async receivedIncome(
		userId: string,
		accountIds: string[],
		timezone: string,
		today: string,
		flows: readonly { id: string; categoryId: string; amountMinor: number }[]
	): Promise<ReceivedIncome[]> {
		const income = flows.filter((f) => f.amountMinor > 0);
		if (accountIds.length === 0 || income.length === 0) return [];
		const day = sql<string>`to_char(${transactions.occurredAt} at time zone ${timezone}, 'YYYY-MM-DD')`;
		const rows = await this.db
			.selectDistinct({
				date: day,
				ruleId: transactions.recurringRuleId,
				categoryId: transactions.categoryId
			})
			.from(transactions)
			.innerJoin(transactionEntries, eq(transactionEntries.transactionId, transactions.id))
			.where(
				and(
					eq(transactions.userId, userId),
					eq(transactions.kind, 'income'),
					isNull(transactions.deletedAt),
					inArray(transactionEntries.accountId, accountIds),
					sql`${day} between ${addDays(today, -100)} and ${today}`
				)
			);
		return rows.flatMap((row) =>
			income
				.filter(
					(f) => f.id === row.ruleId || (row.ruleId === null && f.categoryId === row.categoryId)
				)
				.map((f) => ({ flowId: f.id, date: row.date }))
		);
	}

	/**
	 * Balances from `from` to yesterday, from the movements recorded in the given accounts. The
	 * balance before `from` is today's minus everything dated from then on (later dates included).
	 */
	private async history(
		userId: string,
		accountIds: string[],
		timezone: string,
		from: string,
		today: string,
		startMinor: number
	): Promise<CashFlowPoint[]> {
		if (accountIds.length === 0) return [];
		const day = sql<string>`to_char(${transactions.occurredAt} at time zone ${timezone}, 'YYYY-MM-DD')`;
		const rows = await this.db
			.select({
				id: transactions.id,
				date: day,
				label: sql<string>`coalesce(${transactions.description}, ${categories.name}, '')`,
				amountMinor: sql<bigint>`sum(${transactionEntries.amountMinor})`.mapWith(
					(value: string | number) => BigInt(value)
				)
			})
			.from(transactionEntries)
			.innerJoin(transactions, eq(transactions.id, transactionEntries.transactionId))
			.leftJoin(categories, eq(categories.id, transactions.categoryId))
			.where(
				and(
					eq(transactionEntries.userId, userId),
					inArray(transactionEntries.accountId, accountIds),
					isNull(transactions.deletedAt),
					sql`${day} >= ${from}`
				)
			)
			.groupBy(transactions.id, categories.id);

		const movements: DatedCashFlowEvent[] = rows
			.map((row) => ({ ...row, amountMinor: toSafeNumber(row.amountMinor) }))
			// Transfers between these accounts don't change the total.
			.filter((row) => row.amountMinor !== 0);
		const later = movements.reduce((sum, m) => sum + m.amountMinor, 0);
		return cashFlowHistory({ from, today, openingMinor: startMinor - later, movements });
	}
}
