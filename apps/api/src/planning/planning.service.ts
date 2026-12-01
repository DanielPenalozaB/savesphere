import { Inject, Injectable } from '@nestjs/common';
import {
	isDebtKind,
	minorUnitOf,
	type Projection,
	type PurchaseSimulation as PurchaseSimulationDto,
	type SimulatePurchaseInput
} from '@savesphere/contracts';
import {
	addDays,
	cashFlowHistory,
	defaultCushionMinor,
	lastPayday,
	projectCashFlow,
	simulatePurchase,
	type CashFlowPoint,
	type DatedCashFlowEvent,
	type ReceivedIncome
} from '@savesphere/core';
import {
	accountTerms,
	categories,
	transactionEntries,
	transactions,
	userSettings,
	type Database
} from '@savesphere/db';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { AccountsService } from '../accounts/accounts.service.js';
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
		private readonly recurring: RecurringService
	) {}

	async projection(userId: string, today = todayUtc(), days = 60): Promise<Projection> {
		const ctx = await this.context(userId, today);
		const { settings, currency, available, startMinor, flows, pending } = ctx;
		const { points, lowest } = projectCashFlow({ today, days, startMinor, flows, pending });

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
			onDebtCount: ctx.onDebtCount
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

		const result = simulatePurchase({
			today,
			days: SIMULATION_DAYS,
			searchDays: SEARCH_DAYS,
			startMinor: ctx.startMinor,
			flows: ctx.flows,
			pending: ctx.pending,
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
