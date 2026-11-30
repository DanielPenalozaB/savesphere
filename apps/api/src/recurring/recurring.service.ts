import { Inject, Injectable } from '@nestjs/common';
import type {
	AutomaticRecord,
	CadenceInput,
	CreateRecurringInput,
	DueRecurring,
	HandleOccurrenceInput,
	Occurrence,
	RecurringItem,
	UpdateRecurringInput
} from '@savesphere/contracts';
import {
	fromRrule,
	monthlyEquivalentMinor,
	nextOccurrence,
	occurrences,
	type Schedule,
	toRrule,
	type Cadence
} from '@savesphere/core';
import {
	accounts,
	categories,
	recurringOccurrences,
	recurringRules,
	subscriptions,
	transactions,
	type Database
} from '@savesphere/db';
import { and, asc, desc, eq, gte, isNull, or } from 'drizzle-orm';
import { AppError } from '../common/app-error.js';
import { toSafeNumber } from '../common/iso.js';
import { DB } from '../database/database.module.js';
import { pgError, PG_UNIQUE_VIOLATION } from '../database/pg-errors.js';
import { TransactionsService } from '../transactions/transactions.service.js';

type Row = {
	rule: typeof recurringRules.$inferSelect;
	currency: string;
	subscription: typeof subscriptions.$inferSelect | null;
};

const todayUtc = () => new Date().toISOString().slice(0, 10);
const addDays = (date: string, days: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** How far back due dates are listed: older ones were surely recorded by hand. */
const DUE_LOOKBACK_DAYS = 90;

/**
 * Fixed incomes and expenses that repeat. Subscriptions are recurring expenses with a
 * `subscriptions` row for their service details. Each date an item falls on is due until it's
 * recorded as a movement or skipped (`recurring_occurrences`).
 */
@Injectable()
export class RecurringService {
	constructor(
		@Inject(DB) private readonly db: Database,
		private readonly transactions: TransactionsService
	) {}

	/**
	 * Dates up to `today` that active items fell on and that weren't recorded or skipped, oldest
	 * first. Automatic items are recorded first, so only what needs the user is left.
	 */
	async due(userId: string, today = todayUtc(), ahead = 0): Promise<DueRecurring[]> {
		await this.postAutomatic(userId, today);
		return (await this.pending(userId, today, addDays(today, ahead))).map(({ due }) => due);
	}

	/**
	 * Records the due dates of automatic items (from the day automatic recording was turned on),
	 * at their usual amount and account. Dates someone else handled meanwhile are left alone.
	 * Returns how many were recorded.
	 */
	async postAutomatic(userId: string, today = todayUtc()): Promise<number> {
		const automatic = (await this.pending(userId, today)).filter(
			({ rule, due }) =>
				rule.autoPost && rule.autoPostFrom !== null && due.dueOn >= rule.autoPostFrom
		);
		let posted = 0;
		for (const { due } of automatic) {
			try {
				await this.handle(userId, due.recurringId, { action: 'post', dueOn: due.dueOn }, true);
				posted++;
			} catch (error) {
				if (!(error instanceof AppError && error.status === 409)) throw error;
			}
		}
		return posted;
	}

	/** Dates the scheduler recorded since `since`, newest first. */
	async recentAutomatic(userId: string, since: string): Promise<AutomaticRecord[]> {
		const rows = await this.db
			.select({
				occurrence: recurringOccurrences,
				rule: recurringRules,
				currency: accounts.currency,
				subscription: subscriptions.id
			})
			.from(recurringOccurrences)
			.innerJoin(recurringRules, eq(recurringRules.id, recurringOccurrences.recurringRuleId))
			.innerJoin(transactions, eq(transactions.id, recurringOccurrences.transactionId))
			.innerJoin(accounts, eq(accounts.id, recurringRules.accountId))
			.leftJoin(subscriptions, eq(subscriptions.recurringRuleId, recurringRules.id))
			.where(
				and(
					eq(recurringOccurrences.userId, userId),
					eq(recurringOccurrences.automatic, true),
					isNull(transactions.deletedAt),
					gte(recurringOccurrences.createdAt, new Date(`${since}T00:00:00Z`))
				)
			)
			.orderBy(desc(recurringOccurrences.createdAt));
		return rows.map(({ occurrence, rule, currency, subscription }) => ({
			recurringId: rule.id,
			dueOn: occurrence.dueOn,
			kind: rule.kind as 'expense' | 'income',
			description: rule.description,
			amountMinor: toSafeNumber(rule.amountMinor),
			currency,
			accountId: rule.accountId,
			categoryId: rule.categoryId!,
			isSubscription: subscription !== null,
			transactionId: occurrence.transactionId!,
			recordedAt: occurrence.createdAt.toISOString()
		}));
	}

	/**
	 * Unhandled dates up to `today` of active items, oldest first. Only dates since the item was
	 * created count (the user recorded earlier ones by hand), at most 90 days back.
	 */
	private async pending(userId: string, today: string, until = today) {
		const [rows, handled] = await Promise.all([
			this.query(userId).where(
				and(eq(recurringRules.userId, userId), isNull(recurringRules.pausedAt))
			),
			this.handledDates(userId)
		]);
		const lookback = addDays(today, -DUE_LOOKBACK_DAYS);
		const pending: { rule: Row['rule']; due: DueRecurring }[] = [];
		for (const row of rows) {
			const { rule } = row;
			const created = rule.createdAt.toISOString().slice(0, 10);
			const from = [rule.startsOn, created, lookback].sort().at(-1)!;
			const dates = occurrences(
				{ cadence: fromRrule(rule.rrule), startsOn: rule.startsOn, endsOn: rule.endsOn },
				from,
				addDays(until, 1)
			);
			for (const dueOn of dates) {
				if (handled.has(`${rule.id}|${dueOn}`)) continue;
				pending.push({
					rule,
					due: {
						recurringId: rule.id,
						dueOn,
						kind: rule.kind as 'expense' | 'income',
						description: rule.description,
						amountMinor: toSafeNumber(rule.amountMinor),
						currency: row.currency,
						accountId: rule.accountId,
						categoryId: rule.categoryId!,
						isSubscription: row.subscription !== null
					}
				});
			}
		}
		return pending.sort(
			(a, b) =>
				a.due.dueOn.localeCompare(b.due.dueOn) || a.due.description.localeCompare(b.due.description)
		);
	}

	/**
	 * Records a due date as a movement or skips it. The date must be one the item falls on, and
	 * each date is handled once: a second attempt is a conflict, unless its movement was deleted.
	 */
	async handle(
		userId: string,
		id: string,
		input: HandleOccurrenceInput,
		automatic = false
	): Promise<Occurrence> {
		const item = await this.get(userId, id);
		const schedule = { cadence: item.cadence, startsOn: item.startsOn, endsOn: item.endsOn };
		if (occurrences(schedule, input.dueOn, addDays(input.dueOn, 1)).length === 0) {
			throw AppError.validation('The item is not due on that date');
		}
		const existing = await this.findOccurrence(userId, id, input.dueOn);
		if (existing && (existing.status === 'skipped' || !existing.movementDeleted)) {
			throw AppError.conflict('That date was already handled');
		}

		try {
			return await this.db.transaction(async (tx) => {
				const transactionId =
					input.action === 'post'
						? await this.transactions.insert(
								tx,
								userId,
								{
									kind: item.kind,
									accountId: input.accountId ?? item.accountId,
									categoryId: item.categoryId,
									amountMinor: input.amountMinor ?? item.amountMinor,
									occurredAt: input.occurredAt ?? `${input.dueOn}T12:00:00.000Z`,
									description: item.description
								},
								{ recurringRuleId: id, source: 'recurring' }
							)
						: null;
				const values = {
					status: input.action === 'post' ? ('posted' as const) : ('skipped' as const),
					transactionId
				};
				const row = { ...values, automatic };
				// A date whose movement was deleted is pending again: its row is reused.
				if (existing) {
					await tx
						.update(recurringOccurrences)
						.set(row)
						.where(eq(recurringOccurrences.id, existing.id));
				} else {
					await tx
						.insert(recurringOccurrences)
						.values({ userId, recurringRuleId: id, dueOn: input.dueOn, ...row });
				}
				return { recurringId: id, dueOn: input.dueOn, ...values };
			});
		} catch (error) {
			// Two taps at once: the second loses on the unique key.
			if (pgError(error)?.code === PG_UNIQUE_VIOLATION) {
				throw AppError.conflict('That date was already handled');
			}
			throw error;
		}
	}

	/** Per item, its dates from `today` on that were already recorded or skipped, in order. */
	private async handledAhead(
		userId: string,
		today: string,
		ruleId?: string
	): Promise<Map<string, string[]>> {
		const rows = await this.db
			.select({ ruleId: recurringOccurrences.recurringRuleId, dueOn: recurringOccurrences.dueOn })
			.from(recurringOccurrences)
			.leftJoin(transactions, eq(transactions.id, recurringOccurrences.transactionId))
			.where(
				and(
					eq(recurringOccurrences.userId, userId),
					ruleId ? eq(recurringOccurrences.recurringRuleId, ruleId) : undefined,
					gte(recurringOccurrences.dueOn, today),
					or(eq(recurringOccurrences.status, 'skipped'), isNull(transactions.deletedAt))
				)
			)
			.orderBy(asc(recurringOccurrences.dueOn));
		const byRule = new Map<string, string[]>();
		for (const row of rows) byRule.set(row.ruleId, [...(byRule.get(row.ruleId) ?? []), row.dueOn]);
		return byRule;
	}

	/** "ruleId|dueOn" of dates already dealt with (a deleted movement makes its date pending). */
	private async handledDates(userId: string): Promise<Set<string>> {
		const rows = await this.db
			.select({
				ruleId: recurringOccurrences.recurringRuleId,
				dueOn: recurringOccurrences.dueOn,
				status: recurringOccurrences.status,
				deletedAt: transactions.deletedAt
			})
			.from(recurringOccurrences)
			.leftJoin(transactions, eq(transactions.id, recurringOccurrences.transactionId))
			.where(eq(recurringOccurrences.userId, userId));
		return new Set(
			rows
				.filter((row) => row.status === 'skipped' || row.deletedAt === null)
				.map((row) => `${row.ruleId}|${row.dueOn}`)
		);
	}

	private async findOccurrence(userId: string, ruleId: string, dueOn: string) {
		const [row] = await this.db
			.select({
				id: recurringOccurrences.id,
				status: recurringOccurrences.status,
				deletedAt: transactions.deletedAt
			})
			.from(recurringOccurrences)
			.leftJoin(transactions, eq(transactions.id, recurringOccurrences.transactionId))
			.where(
				and(
					eq(recurringOccurrences.userId, userId),
					eq(recurringOccurrences.recurringRuleId, ruleId),
					eq(recurringOccurrences.dueOn, dueOn)
				)
			);
		return row ? { id: row.id, status: row.status, movementDeleted: row.deletedAt !== null } : null;
	}

	async list(userId: string, today = todayUtc()): Promise<RecurringItem[]> {
		const [rows, ahead] = await Promise.all([
			this.query(userId).orderBy(asc(recurringRules.createdAt)),
			this.handledAhead(userId, today)
		]);
		return rows.map((row) => toDto(row, today, ahead.get(row.rule.id) ?? []));
	}

	async get(userId: string, id: string, today = todayUtc()): Promise<RecurringItem> {
		const [row] = await this.query(userId).where(
			and(eq(recurringRules.userId, userId), eq(recurringRules.id, id))
		);
		if (!row) throw AppError.notFound('Recurring item');
		return toDto(row, today, (await this.handledAhead(userId, today, id)).get(id) ?? []);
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
					autoPost: input.autoPost,
					autoPostFrom: input.autoPost ? todayUtc() : null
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
					...(input.paused !== undefined && { pausedAt: input.paused ? new Date() : null }),
					// Turning it on counts from today: earlier dates keep waiting for the user.
					...(input.autoPost !== undefined &&
						input.autoPost !== current.autoPost && {
							autoPost: input.autoPost,
							autoPostFrom: input.autoPost ? todayUtc() : null
						})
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
	if (cadence.frequency === 'monthly' && cadence.weekOfMonth !== undefined) {
		return {
			frequency: 'monthly',
			interval: cadence.interval,
			weekday: cadence.weekday!,
			weekOfMonth: cadence.weekOfMonth
		};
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

function toDto(
	{ rule, currency, subscription }: Row,
	today: string,
	handledAhead: string[]
): RecurringItem {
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
		autoPost: rule.autoPost,
		autoPostFrom: rule.autoPostFrom,
		isSubscription: subscription !== null,
		websiteUrl: subscription?.websiteUrl ?? null,
		nextOn: rule.pausedAt
			? null
			: nextUnhandled(
					{ cadence, startsOn: rule.startsOn, endsOn: rule.endsOn },
					today,
					handledAhead
				),
		handledAhead,
		monthlyEquivalentMinor: monthlyEquivalentMinor(amountMinor, cadence),
		createdAt: rule.createdAt.toISOString()
	};
}

/** The first date on or after `today` that wasn't recorded early or skipped. */
function nextUnhandled(schedule: Schedule, today: string, handled: string[]): string | null {
	let from = today;
	for (;;) {
		const next = nextOccurrence(schedule, from);
		if (next === null || !handled.includes(next)) return next;
		from = addDays(next, 1);
	}
}
