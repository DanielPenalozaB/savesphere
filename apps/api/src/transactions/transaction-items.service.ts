import { Inject, Injectable } from '@nestjs/common';
import type { PutTransactionItems, TransactionItems } from '@savesphere/contracts';
import {
	accounts,
	transactionEntries,
	transactionItems,
	transactions,
	type Database
} from '@savesphere/db';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';

/** The detail of an expense: what was bought, line by line. It never changes the movement. */
@Injectable()
export class TransactionItemsService {
	constructor(@Inject(DB) private readonly db: Database) {}

	/** The detail, or null when the expense has none. */
	async get(userId: string, transactionId: string): Promise<TransactionItems | null> {
		const expense = await this.expense(userId, transactionId);
		const rows = await this.db
			.select({
				label: transactionItems.label,
				quantity: transactionItems.quantity,
				amountMinor: transactionItems.amountMinor
			})
			.from(transactionItems)
			.where(
				and(eq(transactionItems.userId, userId), eq(transactionItems.transactionId, transactionId))
			)
			.orderBy(asc(transactionItems.position));
		if (rows.length === 0) return null;
		// Lines store their total; the unit price is that over the quantity (exact: it was
		// multiplied from it).
		const items = rows.map((row) => {
			const quantity = row.quantity ?? 1;
			const amountMinor = toSafeNumber(row.amountMinor);
			return {
				label: row.label,
				quantity,
				unitPriceMinor: Math.round(amountMinor / quantity),
				amountMinor
			};
		});
		const itemsMinor = Number(items.reduce((sum, item) => sum + BigInt(item.amountMinor), 0n));
		return {
			transactionId,
			currency: expense.currency,
			items,
			itemsMinor,
			totalMinor: expense.totalMinor,
			differenceMinor: itemsMinor - expense.totalMinor
		};
	}

	async put(
		userId: string,
		transactionId: string,
		input: PutTransactionItems
	): Promise<TransactionItems> {
		await this.expense(userId, transactionId);
		await this.db.transaction(async (tx) => {
			await tx
				.delete(transactionItems)
				.where(
					and(
						eq(transactionItems.userId, userId),
						eq(transactionItems.transactionId, transactionId)
					)
				);
			await tx.insert(transactionItems).values(
				input.items.map((item, position) => ({
					userId,
					transactionId,
					label: item.label,
					quantity: item.quantity,
					amountMinor: BigInt(item.unitPriceMinor) * BigInt(item.quantity),
					position
				}))
			);
		});
		return (await this.get(userId, transactionId))!;
	}

	async remove(userId: string, transactionId: string): Promise<void> {
		await this.expense(userId, transactionId);
		const deleted = await this.db
			.delete(transactionItems)
			.where(
				and(eq(transactionItems.userId, userId), eq(transactionItems.transactionId, transactionId))
			)
			.returning({ id: transactionItems.id });
		if (deleted.length === 0) throw AppError.notFound('Detail');
	}

	/** The expense's total and currency; 404 when it isn't the user's active expense. */
	private async expense(userId: string, transactionId: string) {
		const [row] = await this.db
			.select({
				kind: transactions.kind,
				amountMinor: transactionEntries.amountMinor,
				currency: accounts.currency
			})
			.from(transactions)
			.innerJoin(transactionEntries, eq(transactionEntries.transactionId, transactions.id))
			.innerJoin(accounts, eq(accounts.id, transactionEntries.accountId))
			.where(
				and(
					eq(transactions.userId, userId),
					eq(transactions.id, transactionId),
					isNull(transactions.deletedAt)
				)
			);
		if (!row) throw AppError.notFound('Transaction');
		if (row.kind !== 'expense') throw AppError.validation('Only expenses have a detail');
		return { totalMinor: -toSafeNumber(row.amountMinor), currency: row.currency };
	}
}
