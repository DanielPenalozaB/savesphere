import { Inject, Injectable } from '@nestjs/common';
import type { Payslip, PayslipYear, PutPayslipInput } from '@savesphere/contracts';
import { payslipTotals, sumByLabel, type PayslipLine } from '@savesphere/core';
import {
	accounts,
	payslipLines,
	payslips,
	transactionEntries,
	transactions,
	type Database
} from '@savesphere/db';
import { and, asc, desc, eq, inArray, isNull, like } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';

type PayslipRow = typeof payslips.$inferSelect;

/** Payslips ("desprendibles"): the breakdown of an income movement. */
@Injectable()
export class PayrollService {
	constructor(@Inject(DB) private readonly db: Database) {}

	async get(userId: string, transactionId: string): Promise<Payslip | null> {
		const deposit = await this.income(userId, transactionId);
		const [row] = await this.db
			.select()
			.from(payslips)
			.where(and(eq(payslips.userId, userId), eq(payslips.transactionId, transactionId)));
		return row ? this.toDto(row, deposit) : null;
	}

	/** Replaces the movement's payslip (only income movements have one). */
	async put(userId: string, transactionId: string, input: PutPayslipInput): Promise<Payslip> {
		await this.income(userId, transactionId);
		await this.db.transaction(async (tx) => {
			await tx
				.delete(payslips)
				.where(and(eq(payslips.userId, userId), eq(payslips.transactionId, transactionId)));
			const [row] = await tx
				.insert(payslips)
				.values({
					userId,
					transactionId,
					employer: input.employer || null,
					period: input.period
				})
				.returning({ id: payslips.id });
			// Earnings first, then deductions, each keeping the order given.
			const ordered = [
				...input.lines.filter((line) => line.kind === 'earning'),
				...input.lines.filter((line) => line.kind === 'deduction')
			];
			await tx.insert(payslipLines).values(
				ordered.map((line, position) => ({
					userId,
					payslipId: row!.id,
					kind: line.kind,
					label: line.label,
					amountMinor: BigInt(line.amountMinor),
					position
				}))
			);
		});
		return (await this.get(userId, transactionId))!;
	}

	async remove(userId: string, transactionId: string): Promise<void> {
		const deleted = await this.db
			.delete(payslips)
			.where(and(eq(payslips.userId, userId), eq(payslips.transactionId, transactionId)))
			.returning({ id: payslips.id });
		if (deleted.length === 0) throw AppError.notFound('Payslip');
	}

	/**
	 * The newest payslip, to start the next one from a copy; with `categoryId`, the newest of an
	 * income in that category (a salary is copied onto a salary, not onto a refund).
	 */
	async latest(userId: string, categoryId?: string): Promise<Payslip | null> {
		const [row] = await this.db
			.select({ payslip: payslips })
			.from(payslips)
			.innerJoin(transactions, eq(transactions.id, payslips.transactionId))
			.where(
				and(
					eq(payslips.userId, userId),
					isNull(transactions.deletedAt),
					categoryId ? eq(transactions.categoryId, categoryId) : undefined
				)
			)
			.orderBy(desc(payslips.period), desc(transactions.occurredAt))
			.limit(1);
		if (!row) return null;
		return this.toDto(row.payslip, await this.income(userId, row.payslip.transactionId));
	}

	/** A year of payslips (by period) added up per currency, each concept on its own. */
	async year(userId: string, year: number): Promise<PayslipYear> {
		const rows = await this.db
			.select({
				payslipId: payslips.id,
				currency: accounts.currency,
				kind: payslipLines.kind,
				label: payslipLines.label,
				amountMinor: payslipLines.amountMinor
			})
			.from(payslips)
			.innerJoin(transactions, eq(transactions.id, payslips.transactionId))
			.innerJoin(transactionEntries, eq(transactionEntries.transactionId, transactions.id))
			.innerJoin(accounts, eq(accounts.id, transactionEntries.accountId))
			.innerJoin(payslipLines, eq(payslipLines.payslipId, payslips.id))
			.where(
				and(
					eq(payslips.userId, userId),
					isNull(transactions.deletedAt),
					like(payslips.period, `${year}-%`)
				)
			);
		const byCurrency = new Map<string, { ids: Set<string>; lines: PayslipLine[] }>();
		for (const row of rows) {
			const group = byCurrency.get(row.currency) ?? { ids: new Set(), lines: [] };
			group.ids.add(row.payslipId);
			group.lines.push({
				kind: row.kind,
				label: row.label,
				amountMinor: toSafeNumber(row.amountMinor)
			});
			byCurrency.set(row.currency, group);
		}
		return {
			year,
			totals: [...byCurrency].map(([currency, { ids, lines }]) => ({
				currency,
				count: ids.size,
				...payslipTotals(lines),
				concepts: sumByLabel(lines)
			}))
		};
	}

	/** The income movement's deposit and currency; 404 when it isn't an active income. */
	private async income(userId: string, transactionId: string) {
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
		if (row.kind !== 'income') throw AppError.validation('Only income movements have a payslip');
		return { depositMinor: toSafeNumber(row.amountMinor), currency: row.currency };
	}

	private async toDto(
		row: PayslipRow,
		deposit: { depositMinor: number; currency: string }
	): Promise<Payslip> {
		const lines = await this.db
			.select({
				kind: payslipLines.kind,
				label: payslipLines.label,
				amountMinor: payslipLines.amountMinor
			})
			.from(payslipLines)
			.where(inArray(payslipLines.payslipId, [row.id]))
			.orderBy(asc(payslipLines.position));
		const dto = lines.map((line) => ({ ...line, amountMinor: toSafeNumber(line.amountMinor) }));
		const totals = payslipTotals(dto);
		return {
			transactionId: row.transactionId,
			employer: row.employer,
			period: row.period,
			currency: deposit.currency,
			lines: dto,
			...totals,
			depositMinor: deposit.depositMinor,
			differenceMinor: totals.netMinor - deposit.depositMinor,
			updatedAt: row.updatedAt.toISOString()
		};
	}
}
