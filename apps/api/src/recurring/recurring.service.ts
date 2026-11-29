import { Inject, Injectable } from '@nestjs/common';
import type {
	CadenceInput,
	CreateRecurringInput,
	RecurringItem,
	UpdateRecurringInput
} from '@savesphere/contracts';
import {
	fromRrule,
	monthlyEquivalentMinor,
	nextOccurrence,
	toRrule,
	type Cadence
} from '@savesphere/core';
import {
	accounts,
	categories,
	recurringRules,
	subscriptions,
	transactions,
	type Database
} from '@savesphere/db';
import { and, asc, eq } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';

type Row = {
	rule: typeof recurringRules.$inferSelect;
	currency: string;
	subscription: typeof subscriptions.$inferSelect | null;
};

const todayUtc = () => new Date().toISOString().slice(0, 10);

/**
 * Fixed incomes and expenses that repeat. Subscriptions are recurring expenses with a
 * `subscriptions` row for their service details. Nothing is posted automatically yet: items
 * feed totals, the calendar and the cash-flow projection.
 */
@Injectable()
export class RecurringService {
	constructor(@Inject(DB) private readonly db: Database) {}

	async list(userId: string, today = todayUtc()): Promise<RecurringItem[]> {
		const rows = await this.query(userId).orderBy(asc(recurringRules.createdAt));
		return rows.map((row) => toDto(row, today));
	}

	async get(userId: string, id: string, today = todayUtc()): Promise<RecurringItem> {
		const [row] = await this.query(userId).where(
			and(eq(recurringRules.userId, userId), eq(recurringRules.id, id))
		);
		if (!row) throw AppError.notFound('Recurring item');
		return toDto(row, today);
	}

	async create(userId: string, input: CreateRecurringInput): Promise<RecurringItem> {
		const isSubscription = await this.validateLinks(
			userId,
			input.kind,
			input.accountId,
			input.categoryId
		);
		const id = await this.db.transaction(async (tx) => {
			const [rule] = await tx
				.insert(recurringRules)
				.values({
					userId,
					kind: input.kind,
					accountId: input.accountId,
					categoryId: input.categoryId,
					amountMinor: BigInt(input.amountMinor),
					description: input.description,
					rrule: toRrule(input.cadence),
					startsOn: input.startsOn,
					endsOn: input.endsOn ?? null,
					nextRunOn: nextOccurrence(schedule(input), todayUtc()),
					// Posting is manual until the scheduler exists.
					autoPost: false
				})
				.returning({ id: recurringRules.id });
			if (isSubscription) {
				await tx.insert(subscriptions).values({
					userId,
					recurringRuleId: rule!.id,
					serviceName: input.description,
					websiteUrl: input.websiteUrl ?? null
				});
			}
			return rule!.id;
		});
		return this.get(userId, id);
	}

	async update(userId: string, id: string, input: UpdateRecurringInput): Promise<RecurringItem> {
		const current = await this.get(userId, id);
		const merged = {
			accountId: input.accountId ?? current.accountId,
			categoryId: input.categoryId ?? current.categoryId,
			cadence: input.cadence ?? current.cadence,
			startsOn: input.startsOn ?? current.startsOn,
			endsOn: input.endsOn !== undefined ? input.endsOn : current.endsOn
		};
		if (merged.endsOn && merged.endsOn < merged.startsOn) {
			throw AppError.validation('endsOn must not be before startsOn');
		}
		const isSubscription =
			input.accountId || input.categoryId
				? await this.validateLinks(userId, current.kind, merged.accountId, merged.categoryId)
				: current.isSubscription;

		await this.db.transaction(async (tx) => {
			await tx
				.update(recurringRules)
				.set({
					...(input.description !== undefined && { description: input.description }),
					...(input.amountMinor !== undefined && { amountMinor: BigInt(input.amountMinor) }),
					accountId: merged.accountId,
					categoryId: merged.categoryId,
					rrule: toRrule(merged.cadence),
					startsOn: merged.startsOn,
					endsOn: merged.endsOn,
					nextRunOn: nextOccurrence(schedule(merged), todayUtc()),
					...(input.paused !== undefined && { pausedAt: input.paused ? new Date() : null })
				})
				.where(and(eq(recurringRules.userId, userId), eq(recurringRules.id, id)));

			if (!isSubscription) {
				await tx.delete(subscriptions).where(eq(subscriptions.recurringRuleId, id));
				return;
			}
			const details = {
				serviceName: input.description ?? current.description,
				websiteUrl: input.websiteUrl !== undefined ? input.websiteUrl : current.websiteUrl,
				status: (input.paused ?? current.paused) ? ('paused' as const) : ('active' as const)
			};
			await tx
				.insert(subscriptions)
				.values({ userId, recurringRuleId: id, ...details })
				.onConflictDoUpdate({ target: subscriptions.recurringRuleId, set: details });
		});
		return this.get(userId, id);
	}

	async remove(userId: string, id: string): Promise<void> {
		await this.db.transaction(async (tx) => {
			// Movements recorded from the item stay; they just lose the link.
			await tx
				.update(transactions)
				.set({ recurringRuleId: null })
				.where(and(eq(transactions.userId, userId), eq(transactions.recurringRuleId, id)));
			const deleted = await tx
				.delete(recurringRules)
				.where(and(eq(recurringRules.userId, userId), eq(recurringRules.id, id)))
				.returning({ id: recurringRules.id });
			if (deleted.length === 0) throw AppError.notFound('Recurring item');
		});
	}

	private query(userId: string) {
		return this.db
			.select({ rule: recurringRules, currency: accounts.currency, subscription: subscriptions })
			.from(recurringRules)
			.innerJoin(accounts, eq(accounts.id, recurringRules.accountId))
			.leftJoin(subscriptions, eq(subscriptions.recurringRuleId, recurringRules.id))
			.where(eq(recurringRules.userId, userId))
			.$dynamic();
	}

	/**
	 * The account and category must be the user's, and the category must match the kind.
	 * Returns whether the category makes the item a subscription.
	 */
	private async validateLinks(
		userId: string,
		kind: 'expense' | 'income',
		accountId: string,
		categoryId: string
	): Promise<boolean> {
		const [[account], [category]] = await Promise.all([
			this.db
				.select({ archivedAt: accounts.archivedAt })
				.from(accounts)
				.where(and(eq(accounts.userId, userId), eq(accounts.id, accountId))),
			this.db
				.select({ kind: categories.kind, systemKey: categories.systemKey })
				.from(categories)
				.where(and(eq(categories.userId, userId), eq(categories.id, categoryId)))
		]);
		if (!account || account.archivedAt) throw AppError.validation('Unknown account');
		if (!category) throw AppError.validation('Unknown category');
		if (category.kind !== kind) {
			throw AppError.validation(`Category is not an ${kind} category`);
		}
		return category.systemKey === 'subscriptions';
	}
}

function schedule(value: { cadence: Cadence; startsOn: string; endsOn?: string | null }) {
	return { cadence: value.cadence, startsOn: value.startsOn, endsOn: value.endsOn ?? null };
}

function toCadenceInput(cadence: Cadence): CadenceInput {
	if (cadence.frequency === 'weekly') {
		return { frequency: 'weekly', interval: cadence.interval, weekday: cadence.weekday! };
	}
	if (cadence.frequency === 'monthly') {
		return { frequency: 'monthly', interval: cadence.interval, dayOfMonth: cadence.dayOfMonth! };
	}
	return {
		frequency: 'yearly',
		interval: cadence.interval,
		dayOfMonth: cadence.dayOfMonth!,
		months: cadence.months!
	};
}

function toDto({ rule, currency, subscription }: Row, today: string): RecurringItem {
	const cadence = fromRrule(rule.rrule);
	const amountMinor = toSafeNumber(rule.amountMinor);
	return {
		id: rule.id,
		kind: rule.kind as 'expense' | 'income',
		description: rule.description,
		amountMinor,
		currency,
		accountId: rule.accountId,
		categoryId: rule.categoryId!,
		cadence: toCadenceInput(cadence),
		startsOn: rule.startsOn,
		endsOn: rule.endsOn,
		paused: rule.pausedAt !== null,
		isSubscription: subscription !== null,
		websiteUrl: subscription?.websiteUrl ?? null,
		nextOn: rule.pausedAt
			? null
			: nextOccurrence({ cadence, startsOn: rule.startsOn, endsOn: rule.endsOn }, today),
		monthlyEquivalentMinor: monthlyEquivalentMinor(amountMinor, cadence),
		createdAt: rule.createdAt.toISOString()
	};
}
