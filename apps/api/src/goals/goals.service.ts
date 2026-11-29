import { Inject, Injectable } from '@nestjs/common';
import type {
	CreateGoalAllocationInput,
	CreateGoalInput,
	Goal,
	UpdateGoalInput
} from '@savesphere/contracts';
import { buildEntries } from '@savesphere/core';
import {
	accounts,
	goalAllocations,
	goals,
	transactionEntries,
	transactions,
	type Database
} from '@savesphere/db';
import { and, asc, eq, sql } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';
import { pgError, PG_FOREIGN_KEY_VIOLATION } from '../database/pg-errors.js';

type GoalRow = typeof goals.$inferSelect;
type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];

/** Debts can't hold or fund savings. */
const DEBT_KINDS = new Set(['credit_card', 'loan']);

@Injectable()
export class GoalsService {
	constructor(@Inject(DB) private readonly db: Database) {}

	/** Goals by priority then age, with progress derived from their allocations. */
	async list(userId: string): Promise<Goal[]> {
		const rows = await this.db
			.select({ goal: goals, saved: savedSum })
			.from(goals)
			.leftJoin(
				goalAllocations,
				and(eq(goalAllocations.userId, goals.userId), eq(goalAllocations.goalId, goals.id))
			)
			.where(eq(goals.userId, userId))
			.groupBy(goals.id)
			.orderBy(asc(goals.priority), asc(goals.createdAt));
		return rows.map(({ goal, saved }) => toDto(goal, BigInt(saved)));
	}

	async get(userId: string, id: string): Promise<Goal> {
		const [row] = await this.db
			.select({ goal: goals, saved: savedSum })
			.from(goals)
			.leftJoin(
				goalAllocations,
				and(eq(goalAllocations.userId, goals.userId), eq(goalAllocations.goalId, goals.id))
			)
			.where(and(eq(goals.userId, userId), eq(goals.id, id)))
			.groupBy(goals.id);
		if (!row) throw AppError.notFound('Goal');
		return toDto(row.goal, BigInt(row.saved));
	}

	async create(userId: string, input: CreateGoalInput): Promise<Goal> {
		if (input.accountId) await savingsAccount(this.db, userId, input.accountId, input.currency);
		try {
			const [row] = await this.db
				.insert(goals)
				.values({
					userId,
					name: input.name,
					targetMinor: BigInt(input.targetMinor),
					currency: input.currency,
					targetDate: input.targetDate ?? null,
					accountId: input.accountId ?? null
				})
				.returning();
			return toDto(row!, 0n);
		} catch (error) {
			if (pgError(error)?.code === PG_FOREIGN_KEY_VIOLATION)
				throw AppError.validation('Unsupported currency');
			throw error;
		}
	}

	async update(userId: string, id: string, input: UpdateGoalInput): Promise<Goal> {
		const [current] = await this.db
			.select({ status: goals.status, currency: goals.currency })
			.from(goals)
			.where(and(eq(goals.userId, userId), eq(goals.id, id)));
		if (!current) throw AppError.notFound('Goal');
		if (input.accountId) await savingsAccount(this.db, userId, input.accountId, current.currency);

		const statusChange =
			input.status && input.status !== current.status
				? { status: input.status, achievedAt: input.status === 'achieved' ? new Date() : null }
				: {};
		await this.db
			.update(goals)
			.set({
				...(input.name !== undefined && { name: input.name }),
				...(input.targetMinor !== undefined && { targetMinor: BigInt(input.targetMinor) }),
				...(input.targetDate !== undefined && { targetDate: input.targetDate }),
				...(input.accountId !== undefined && { accountId: input.accountId }),
				...statusChange
			})
			.where(and(eq(goals.userId, userId), eq(goals.id, id)));
		return this.get(userId, id);
	}

	/**
	 * Sets money aside for a goal (positive) or takes it back (negative). Withdrawals can't take
	 * more than is saved, and abandoned goals take no new money. With `counterAccountId`, a
	 * transfer between that account and the goal's linked account moves the money for real, in
	 * the same database transaction as the allocation.
	 */
	async allocate(userId: string, id: string, input: CreateGoalAllocationInput): Promise<Goal> {
		await this.db.transaction(async (tx) => {
			// Locks the goal so concurrent withdrawals can't both pass the balance check.
			const [goal] = await tx
				.select({
					name: goals.name,
					status: goals.status,
					currency: goals.currency,
					accountId: goals.accountId
				})
				.from(goals)
				.where(and(eq(goals.userId, userId), eq(goals.id, id)))
				.for('update');
			if (!goal) throw AppError.notFound('Goal');
			if (goal.status === 'abandoned')
				throw AppError.conflict('An abandoned goal cannot receive money');

			if (input.amountMinor < 0) {
				const [{ saved } = { saved: '0' }] = await tx
					.select({ saved: sql<string>`coalesce(sum(${goalAllocations.amountMinor}), 0)` })
					.from(goalAllocations)
					.where(and(eq(goalAllocations.userId, userId), eq(goalAllocations.goalId, id)));
				if (BigInt(saved) + BigInt(input.amountMinor) < 0n)
					throw AppError.validation('Cannot withdraw more than is saved in the goal');
			}

			let transactionId: string | null = null;
			if (input.counterAccountId) {
				if (!goal.accountId)
					throw AppError.validation('Link an account to the goal before moving money');
				if (input.counterAccountId === goal.accountId)
					throw AppError.validation("The money is already in the goal's account");
				await savingsAccount(tx, userId, input.counterAccountId, goal.currency);
				transactionId = await transfer(tx, userId, {
					amountMinor: BigInt(Math.abs(input.amountMinor)),
					fromAccountId: input.amountMinor > 0 ? input.counterAccountId : goal.accountId,
					toAccountId: input.amountMinor > 0 ? goal.accountId : input.counterAccountId,
					description: goal.name,
					note: input.note
				});
			}

			await tx.insert(goalAllocations).values({
				userId,
				goalId: id,
				transactionId,
				amountMinor: BigInt(input.amountMinor),
				allocatedOn: input.allocatedOn ?? new Date().toISOString().slice(0, 10),
				note: input.note || null
			});
		});
		return this.get(userId, id);
	}
}

/**
 * Loads an account that can hold or fund the goal's money: the user's own, active, not a debt,
 * and in the goal's currency.
 */
async function savingsAccount(
	db: Database | Tx,
	userId: string,
	accountId: string,
	currency: string
): Promise<void> {
	const [account] = await db
		.select({ kind: accounts.kind, currency: accounts.currency, archivedAt: accounts.archivedAt })
		.from(accounts)
		.where(and(eq(accounts.userId, userId), eq(accounts.id, accountId)));
	if (!account || account.archivedAt) throw AppError.validation('Unknown account');
	if (DEBT_KINDS.has(account.kind)) throw AppError.validation('A debt cannot hold savings');
	if (account.currency !== currency)
		throw AppError.validation("The account must use the goal's currency");
}

async function transfer(
	tx: Tx,
	userId: string,
	draft: {
		amountMinor: bigint;
		fromAccountId: string;
		toAccountId: string;
		description: string;
		note?: string;
	}
): Promise<string> {
	const [row] = await tx
		.insert(transactions)
		.values({
			userId,
			kind: 'transfer',
			occurredAt: new Date(),
			description: draft.description,
			note: draft.note || null
		})
		.returning({ id: transactions.id });
	const entries = buildEntries({
		kind: 'transfer',
		fromAccountId: draft.fromAccountId,
		toAccountId: draft.toAccountId,
		amountMinor: draft.amountMinor
	});
	await tx
		.insert(transactionEntries)
		.values(entries.map((entry) => ({ userId, transactionId: row!.id, ...entry })));
	return row!.id;
}

const savedSum = sql<string>`coalesce(sum(${goalAllocations.amountMinor}), 0)`;

function toDto(row: GoalRow, saved: bigint): Goal {
	return {
		id: row.id,
		name: row.name,
		targetMinor: toSafeNumber(row.targetMinor),
		savedMinor: toSafeNumber(saved),
		currency: row.currency,
		targetDate: row.targetDate,
		accountId: row.accountId,
		status: row.status,
		icon: row.icon,
		achievedAt: row.achievedAt?.toISOString() ?? null,
		createdAt: row.createdAt.toISOString()
	};
}
