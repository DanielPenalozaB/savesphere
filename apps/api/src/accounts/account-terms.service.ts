import { Inject, Injectable } from '@nestjs/common';
import type {
	AccountCharge,
	AccountTerms,
	AccountTermsInput,
	CreateAccountChargeInput,
	UpdateAccountChargeInput
} from '@savesphere/contracts';
import { accountCharges, accountTerms, type Database } from '@savesphere/db';
import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';
import { pgError, PG_FOREIGN_KEY_VIOLATION } from '../database/pg-errors.js';

type TermsRow = typeof accountTerms.$inferSelect;
type ChargeRow = typeof accountCharges.$inferSelect;

const big = (value: number | null | undefined) => (value == null ? null : BigInt(value));
const num = (value: bigint | null) => (value === null ? null : toSafeNumber(value));

/**
 * Terms and charges hang off an account through a (user_id, account_id) foreign key, so a
 * write against another user's account fails in the database and surfaces as "not found".
 */
@Injectable()
export class AccountTermsService {
	constructor(@Inject(DB) private readonly db: Database) {}

	async getTerms(userId: string, accountId: string): Promise<AccountTerms | null> {
		const [row] = await this.db
			.select()
			.from(accountTerms)
			.where(and(eq(accountTerms.userId, userId), eq(accountTerms.accountId, accountId)));
		return row ? termsDto(row) : null;
	}

	/** Replaces the account's terms: omitted fields are cleared. */
	async putTerms(
		userId: string,
		accountId: string,
		input: AccountTermsInput
	): Promise<AccountTerms> {
		const values = {
			institution: input.institution ?? null,
			annualRatePpm: input.annualRatePpm ?? null,
			creditLimitMinor: big(input.creditLimitMinor),
			cutoffDay: input.cutoffDay ?? null,
			paymentDueDay: input.paymentDueDay ?? null,
			minimumPaymentMinor: big(input.minimumPaymentMinor),
			originalPrincipalMinor: big(input.originalPrincipalMinor),
			termMonths: input.termMonths ?? null,
			disbursedOn: input.disbursedOn ?? null,
			allowsPrepayment: input.allowsPrepayment ?? null
		};
		try {
			const [row] = await this.db
				.insert(accountTerms)
				.values({ userId, accountId, ...values })
				.onConflictDoUpdate({
					target: accountTerms.accountId,
					set: { ...values, updatedAt: new Date() },
					// Never touch a row that belongs to someone else.
					setWhere: eq(accountTerms.userId, userId)
				})
				.returning();
			if (!row) throw AppError.notFound('Account');
			return termsDto(row);
		} catch (error) {
			throw notFoundOnForeignKey(error);
		}
	}

	async listCharges(userId: string, accountId: string): Promise<AccountCharge[]> {
		const rows = await this.db
			.select()
			.from(accountCharges)
			.where(and(eq(accountCharges.userId, userId), eq(accountCharges.accountId, accountId)))
			.orderBy(asc(accountCharges.createdAt), asc(accountCharges.id));
		return rows.map(chargeDto);
	}

	async createCharge(
		userId: string,
		accountId: string,
		input: CreateAccountChargeInput
	): Promise<AccountCharge> {
		try {
			const [row] = await this.db
				.insert(accountCharges)
				.values({
					userId,
					accountId,
					name: input.name,
					kind: input.kind,
					monthlyMinor: BigInt(input.monthlyMinor),
					mandatory: input.mandatory
				})
				.returning();
			return chargeDto(row!);
		} catch (error) {
			throw notFoundOnForeignKey(error);
		}
	}

	async updateCharge(
		userId: string,
		accountId: string,
		id: string,
		input: UpdateAccountChargeInput
	): Promise<AccountCharge> {
		const changes: Partial<typeof accountCharges.$inferInsert> = {};
		if (input.name !== undefined) changes.name = input.name;
		if (input.kind !== undefined) changes.kind = input.kind;
		if (input.monthlyMinor !== undefined) changes.monthlyMinor = BigInt(input.monthlyMinor);
		if (input.mandatory !== undefined) changes.mandatory = input.mandatory;
		if (input.cancelledOn !== undefined) changes.cancelledOn = input.cancelledOn;
		const [row] = await this.db
			.update(accountCharges)
			.set(changes)
			.where(this.chargeScope(userId, accountId, id))
			.returning();
		if (!row) throw AppError.notFound('Charge');
		return chargeDto(row);
	}

	async removeCharge(userId: string, accountId: string, id: string): Promise<void> {
		const deleted = await this.db
			.delete(accountCharges)
			.where(this.chargeScope(userId, accountId, id))
			.returning({ id: accountCharges.id });
		if (deleted.length === 0) throw AppError.notFound('Charge');
	}

	private chargeScope(userId: string, accountId: string, id: string) {
		return and(
			eq(accountCharges.userId, userId),
			eq(accountCharges.accountId, accountId),
			eq(accountCharges.id, id)
		);
	}
}

function notFoundOnForeignKey(error: unknown): unknown {
	return pgError(error)?.code === PG_FOREIGN_KEY_VIOLATION ? AppError.notFound('Account') : error;
}

function termsDto(row: TermsRow): AccountTerms {
	return {
		accountId: row.accountId,
		institution: row.institution,
		annualRatePpm: row.annualRatePpm,
		creditLimitMinor: num(row.creditLimitMinor),
		cutoffDay: row.cutoffDay,
		paymentDueDay: row.paymentDueDay,
		minimumPaymentMinor: num(row.minimumPaymentMinor),
		originalPrincipalMinor: num(row.originalPrincipalMinor),
		termMonths: row.termMonths,
		disbursedOn: row.disbursedOn,
		allowsPrepayment: row.allowsPrepayment,
		updatedAt: row.updatedAt.toISOString()
	};
}

function chargeDto(row: ChargeRow): AccountCharge {
	return {
		id: row.id,
		accountId: row.accountId,
		name: row.name,
		kind: row.kind,
		monthlyMinor: toSafeNumber(row.monthlyMinor),
		mandatory: row.mandatory,
		cancelledOn: row.cancelledOn,
		createdAt: row.createdAt.toISOString()
	};
}
