import { Inject, Injectable } from '@nestjs/common';
import type {
	CreateTransactionInput,
	ListTransactionsQuery,
	Transaction,
	TransactionPage,
	TransactionSummary,
	TransactionSummaryQuery,
	UpdateTransactionInput
} from '@savesphere/contracts';
import { buildEntries, type TransactionDraft } from '@savesphere/core';
import {
	accounts,
	categories,
	goalAllocations,
	payslips,
	transactionItems,
	transactionEntries,
	transactions,
	type Database
} from '@savesphere/db';
import { and, desc, eq, exists, gte, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';
import { pgError, PG_UNIQUE_VIOLATION } from '../database/pg-errors.js';
import { decodeCursor, encodeCursor } from './cursor.js';

type TransactionRow = typeof transactions.$inferSelect;
/** The database or an open transaction on it. */
export type DbExecutor = Pick<Database, 'insert' | 'select' | 'update' | 'delete'>;
type EntryRow = Pick<
	typeof transactionEntries.$inferSelect,
	'transactionId' | 'accountId' | 'amountMinor'
>;

@Injectable()
export class TransactionsService {
	constructor(@Inject(DB) private readonly db: Database) {}

	async create(userId: string, input: CreateTransactionInput): Promise<Transaction> {
		if (input.clientRef) {
			const existing = await this.findByClientRef(userId, input.clientRef);
			if (existing) return existing;
		}

		try {
			const id = await this.db.transaction((tx) => this.insert(tx, userId, input));
			return this.get(userId, id);
		} catch (error) {
			// Two concurrent retries with the same clientRef: the loser returns the winner's row.
			if (input.clientRef && pgError(error)?.code === PG_UNIQUE_VIOLATION) {
				const existing = await this.findByClientRef(userId, input.clientRef);
				if (existing) return existing;
			}
			throw error;
		}
	}

	/**
	 * Validates and writes a movement inside the caller's database transaction, so other records
	 * (e.g. a recurring item's due date) commit with it or not at all. Returns its id.
	 */
	async insert(
		tx: DbExecutor,
		userId: string,
		input: CreateTransactionInput,
		links: { recurringRuleId?: string; source?: 'app' | 'recurring' } = {}
	): Promise<string> {
		const entries = buildEntries(await this.toDraft(userId, input));
		const [row] = await tx
			.insert(transactions)
			.values({
				userId,
				kind: input.kind,
				categoryId: 'categoryId' in input ? input.categoryId : null,
				recurringRuleId: links.recurringRuleId ?? null,
				occurredAt: new Date(input.occurredAt),
				description: input.description ?? null,
				note: input.note ?? null,
				source: links.source ?? 'app',
				clientRef: input.clientRef ?? null
			})
			.returning({ id: transactions.id });
		await tx
			.insert(transactionEntries)
			.values(entries.map((entry) => ({ userId, transactionId: row!.id, ...entry })));
		return row!.id;
	}

	async get(userId: string, id: string): Promise<Transaction> {
		const [row] = await this.db
			.select()
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					eq(transactions.id, id),
					isNull(transactions.deletedAt)
				)
			);
		if (!row) throw AppError.notFound('Transaction');
		const [dto] = await this.withEntries([row]);
		return dto!;
	}

	async list(userId: string, query: ListTransactionsQuery): Promise<TransactionPage> {
		const cursor = query.cursor ? decodeCursor(query.cursor) : null;
		if (query.cursor && !cursor) throw AppError.validation('Invalid cursor');

		const rows = await this.db
			.select()
			.from(transactions)
			.where(
				and(
					eq(transactions.userId, userId),
					isNull(transactions.deletedAt),
					query.kind ? eq(transactions.kind, query.kind) : undefined,
					query.categoryId ? eq(transactions.categoryId, query.categoryId) : undefined,
					query.from ? gte(transactions.occurredAt, new Date(query.from)) : undefined,
					query.to ? lte(transactions.occurredAt, new Date(query.to)) : undefined,
					query.accountId
						? exists(
								this.db
									.select({ one: sql`1` })
									.from(transactionEntries)
									.where(
										and(
											eq(transactionEntries.transactionId, transactions.id),
											eq(transactionEntries.accountId, query.accountId)
										)
									)
							)
						: undefined,
					cursor
						? or(
								lt(transactions.occurredAt, cursor.occurredAt),
								and(eq(transactions.occurredAt, cursor.occurredAt), lt(transactions.id, cursor.id))
							)
						: undefined
				)
			)
			.orderBy(desc(transactions.occurredAt), desc(transactions.id))
			.limit(query.limit + 1);

		const page = rows.slice(0, query.limit);
		const last = page.at(-1);
		return {
			items: await this.withEntries(page),
			nextCursor: rows.length > query.limit && last ? encodeCursor(last) : null
		};
	}

	/**
	 * Income and expenses in `[from, to)`, grouped by account currency. `count` covers every
	 * movement (transfers and adjustments too), matching what the activity list shows.
	 */
	async summary(userId: string, query: TransactionSummaryQuery): Promise<TransactionSummary> {
		const rows = await this.db
			.select({
				currency: accounts.currency,
				income: sql<string>`coalesce(sum(${transactionEntries.amountMinor}) filter (where ${transactions.kind} = 'income'), 0)`,
				expense: sql<string>`coalesce(-sum(${transactionEntries.amountMinor}) filter (where ${transactions.kind} = 'expense'), 0)`,
				count: sql<number>`count(distinct ${transactions.id})::int`,
				incomeCount: sql<number>`(count(distinct ${transactions.id}) filter (where ${transactions.kind} = 'income'))::int`,
				expenseCount: sql<number>`(count(distinct ${transactions.id}) filter (where ${transactions.kind} = 'expense'))::int`
			})
			.from(transactions)
			.innerJoin(
				transactionEntries,
				and(
					eq(transactionEntries.userId, transactions.userId),
					eq(transactionEntries.transactionId, transactions.id)
				)
			)
			.innerJoin(
				accounts,
				and(
					eq(accounts.userId, transactionEntries.userId),
					eq(accounts.id, transactionEntries.accountId)
				)
			)
			.where(
				and(
					eq(transactions.userId, userId),
					isNull(transactions.deletedAt),
					gte(transactions.occurredAt, new Date(query.from)),
					lt(transactions.occurredAt, new Date(query.to))
				)
			)
			.groupBy(accounts.currency)
			.orderBy(accounts.currency);

		return {
			totals: rows.map((row) => ({
				currency: row.currency,
				incomeMinor: toSafeNumber(BigInt(row.income)),
				expenseMinor: toSafeNumber(BigInt(row.expense)),
				count: row.count,
				incomeCount: row.incomeCount,
				expenseCount: row.expenseCount
			}))
		};
	}

	/**
	 * Corrects a movement: its fields are replaced and its entries rebuilt, so balances follow.
	 * A movement recorded from a recurring item keeps its link to that date. One that moved money
	 * into or out of a savings goal can change its amount, date and text (the goal follows), but
	 * not its type or accounts: that's done from the goal.
	 */
	async update(userId: string, id: string, input: UpdateTransactionInput): Promise<Transaction> {
		const draft = await this.toDraft(userId, input);
		const entries = buildEntries(draft);
		await this.db.transaction(async (tx) => {
			const [current] = await tx
				.select({ id: transactions.id })
				.from(transactions)
				.where(
					and(
						eq(transactions.userId, userId),
						eq(transactions.id, id),
						isNull(transactions.deletedAt)
					)
				)
				.for('update');
			if (!current) throw AppError.notFound('Transaction');

			const [allocation] = await tx
				.select({
					id: goalAllocations.id,
					goalId: goalAllocations.goalId,
					amountMinor: goalAllocations.amountMinor
				})
				.from(goalAllocations)
				.where(and(eq(goalAllocations.userId, userId), eq(goalAllocations.transactionId, id)));
			if (allocation) {
				const before = await tx
					.select({
						accountId: transactionEntries.accountId,
						amountMinor: transactionEntries.amountMinor
					})
					.from(transactionEntries)
					.where(eq(transactionEntries.transactionId, id));
				const sameAccounts =
					input.kind === 'transfer' &&
					before.find((e) => e.amountMinor < 0n)?.accountId === input.fromAccountId &&
					before.find((e) => e.amountMinor > 0n)?.accountId === input.toAccountId;
				if (!sameAccounts) {
					throw AppError.validation(
						'This movement funds a savings goal: change its accounts from the goal instead'
					);
				}
				const amount = BigInt(input.amountMinor) * (allocation.amountMinor < 0n ? -1n : 1n);
				const [{ saved } = { saved: '0' }] = await tx
					.select({ saved: sql<string>`coalesce(sum(${goalAllocations.amountMinor}), 0)` })
					.from(goalAllocations)
					.where(
						and(eq(goalAllocations.userId, userId), eq(goalAllocations.goalId, allocation.goalId))
					);
				if (BigInt(saved) - allocation.amountMinor + amount < 0n) {
					throw AppError.validation('The goal would end up with less than nothing saved');
				}
				await tx
					.update(goalAllocations)
					.set({ amountMinor: amount })
					.where(eq(goalAllocations.id, allocation.id));
			}

			await tx
				.update(transactions)
				.set({
					kind: input.kind,
					categoryId: 'categoryId' in input ? input.categoryId : null,
					occurredAt: new Date(input.occurredAt),
					description: input.description ?? null,
					note: input.note ?? null
				})
				.where(eq(transactions.id, id));
			// A payslip only explains income.
			if (input.kind !== 'income') {
				await tx.delete(payslips).where(eq(payslips.transactionId, id));
			}
			// …and a detail of what was bought, only an expense.
			if (input.kind !== 'expense') {
				await tx.delete(transactionItems).where(eq(transactionItems.transactionId, id));
			}
			await tx.delete(transactionEntries).where(eq(transactionEntries.transactionId, id));
			await tx
				.insert(transactionEntries)
				.values(entries.map((entry) => ({ userId, transactionId: id, ...entry })));
		});
		return this.get(userId, id);
	}

	/**
	 * Soft-deletes a movement. A transfer that funded a savings goal takes its goal allocation
	 * with it, so the goal never counts money that didn't move.
	 */
	async remove(userId: string, id: string): Promise<void> {
		await this.db.transaction(async (tx) => {
			const deleted = await tx
				.update(transactions)
				.set({ deletedAt: new Date() })
				.where(
					and(
						eq(transactions.userId, userId),
						eq(transactions.id, id),
						isNull(transactions.deletedAt)
					)
				)
				.returning({ id: transactions.id });
			if (deleted.length === 0) throw AppError.notFound('Transaction');
			await tx
				.delete(goalAllocations)
				.where(and(eq(goalAllocations.userId, userId), eq(goalAllocations.transactionId, id)));
		});
	}

	/** Checks ownership, category kind and currencies, then maps the request to a ledger draft. */
	private async toDraft(userId: string, input: CreateTransactionInput): Promise<TransactionDraft> {
		if (input.kind === 'expense' || input.kind === 'income') {
			await this.requireAccounts(userId, [input.accountId]);
			const [category] = await this.db
				.select({ kind: categories.kind })
				.from(categories)
				.where(and(eq(categories.userId, userId), eq(categories.id, input.categoryId)));
			if (!category) throw AppError.notFound('Category');
			if (category.kind !== input.kind) {
				throw AppError.validation(
					`Category is not an ${input.kind === 'expense' ? 'expense' : 'income'} category`
				);
			}
			return {
				kind: input.kind,
				accountId: input.accountId,
				amountMinor: BigInt(input.amountMinor)
			};
		}

		if (input.kind === 'adjustment') {
			await this.requireAccounts(userId, [input.accountId]);
			return {
				kind: 'adjustment',
				accountId: input.accountId,
				amountMinor: BigInt(input.amountMinor)
			};
		}

		const found = await this.requireAccounts(userId, [input.fromAccountId, input.toAccountId]);
		const from = found.get(input.fromAccountId)!;
		const to = found.get(input.toAccountId)!;
		if (
			from.currency === to.currency &&
			input.toAmountMinor !== undefined &&
			input.toAmountMinor !== input.amountMinor
		) {
			throw AppError.validation('toAmountMinor must match amountMinor for same-currency transfers');
		}
		if (from.currency !== to.currency && input.toAmountMinor === undefined) {
			throw AppError.validation('toAmountMinor is required for cross-currency transfers');
		}
		return {
			kind: 'transfer',
			fromAccountId: input.fromAccountId,
			toAccountId: input.toAccountId,
			amountMinor: BigInt(input.amountMinor),
			toAmountMinor: input.toAmountMinor === undefined ? undefined : BigInt(input.toAmountMinor)
		};
	}

	private async requireAccounts(userId: string, ids: string[]) {
		const rows = await this.db
			.select({ id: accounts.id, currency: accounts.currency, archivedAt: accounts.archivedAt })
			.from(accounts)
			.where(and(eq(accounts.userId, userId), inArray(accounts.id, ids)));
		const found = new Map(rows.map((row) => [row.id, row]));
		for (const id of ids) {
			const account = found.get(id);
			if (!account) throw AppError.notFound('Account');
			if (account.archivedAt)
				throw AppError.validation('Cannot record movements on an archived account');
		}
		return found;
	}

	private async findByClientRef(userId: string, clientRef: string): Promise<Transaction | null> {
		const [row] = await this.db
			.select()
			.from(transactions)
			.where(and(eq(transactions.userId, userId), eq(transactions.clientRef, clientRef)));
		if (!row) return null;
		const [dto] = await this.withEntries([row]);
		return dto!;
	}

	private async withEntries(rows: TransactionRow[]): Promise<Transaction[]> {
		if (rows.length === 0) return [];
		const ids = rows.map((row) => row.id);
		const [entries, withPayslip, withItems] = await Promise.all([
			this.db
				.select({
					transactionId: transactionEntries.transactionId,
					accountId: transactionEntries.accountId,
					amountMinor: transactionEntries.amountMinor
				})
				.from(transactionEntries)
				.where(inArray(transactionEntries.transactionId, ids)),
			this.db
				.select({ transactionId: payslips.transactionId })
				.from(payslips)
				.where(inArray(payslips.transactionId, ids)),
			this.db
				.selectDistinct({ transactionId: transactionItems.transactionId })
				.from(transactionItems)
				.where(inArray(transactionItems.transactionId, ids))
		]);
		const payslipFor = new Set(withPayslip.map((row) => row.transactionId));
		const itemsFor = new Set(withItems.map((row) => row.transactionId));

		const byTransaction = new Map<string, EntryRow[]>();
		for (const entry of entries) {
			byTransaction.set(entry.transactionId, [
				...(byTransaction.get(entry.transactionId) ?? []),
				entry
			]);
		}
		return rows.map((row) => ({
			id: row.id,
			kind: row.kind,
			categoryId: row.categoryId,
			occurredAt: row.occurredAt.toISOString(),
			description: row.description,
			note: row.note,
			source: row.source,
			entries: (byTransaction.get(row.id) ?? [])
				.sort((a, b) => (a.amountMinor < b.amountMinor ? -1 : 1))
				.map((entry) => ({
					accountId: entry.accountId,
					amountMinor: toSafeNumber(entry.amountMinor)
				})),
			hasPayslip: payslipFor.has(row.id),
			hasItems: itemsFor.has(row.id),
			createdAt: row.createdAt.toISOString()
		}));
	}
}
