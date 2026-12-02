import { sql } from 'drizzle-orm';
import {
	boolean,
	char,
	check,
	date,
	foreignKey,
	index,
	jsonb,
	pgTable,
	primaryKey,
	smallint,
	text,
	unique,
	uuid
} from 'drizzle-orm/pg-core';
import { createdAt, minor, pk, timestamptz } from './_helpers.js';
import { users } from './auth.js';
import { budgetBucket, generatedBy, goalStatus, periodKind, verdictKind } from './enums.js';
import { accounts, categories, transactions } from './ledger.js';
import { currencies } from './reference.js';

const userId = () =>
	uuid('user_id')
		.notNull()
		.references(() => users.id, { onDelete: 'cascade' });

export const budgets = pgTable(
	'budgets',
	{
		id: pk(),
		userId: userId(),
		name: text('name').notNull(),
		period: periodKind('period').notNull(),
		currency: char('currency', { length: 3 })
			.notNull()
			.references(() => currencies.code),
		startsOn: date('starts_on').notNull(),
		endsOn: date('ends_on'),
		createdAt: createdAt()
	},
	(t) => [
		unique('budgets_user_id_id_key').on(t.userId, t.id),
		check('budgets_dates_check', sql`${t.endsOn} IS NULL OR ${t.endsOn} >= ${t.startsOn}`)
	]
);

export const budgetLimits = pgTable(
	'budget_limits',
	{
		userId: uuid('user_id').notNull(),
		budgetId: uuid('budget_id').notNull(),
		categoryId: uuid('category_id').notNull(),
		limitMinor: minor('limit_minor').notNull(),
		bucket: budgetBucket('bucket').notNull().default('needs'),
		alertThresholdPct: smallint('alert_threshold_pct').notNull().default(80),
		rollover: boolean('rollover').notNull().default(false)
	},
	(t) => [
		primaryKey({ columns: [t.budgetId, t.categoryId] }),
		foreignKey({
			name: 'budget_limits_budget_fk',
			columns: [t.userId, t.budgetId],
			foreignColumns: [budgets.userId, budgets.id]
		}).onDelete('cascade'),
		foreignKey({
			name: 'budget_limits_category_fk',
			columns: [t.userId, t.categoryId],
			foreignColumns: [categories.userId, categories.id]
		}),
		check('budget_limits_amount_check', sql`${t.limitMinor} > 0`),
		check('budget_limits_threshold_check', sql`${t.alertThresholdPct} BETWEEN 1 AND 100`),
		index('budget_limits_category_idx').on(t.categoryId)
	]
);

/**
 * Money moved between two envelopes of a budget for one month ("reasignación"): the source's
 * limit that month goes down by the amount, the target's goes up. Undone by deleting it.
 */
export const budgetTransfers = pgTable(
	'budget_transfers',
	{
		id: pk(),
		userId: uuid('user_id').notNull(),
		budgetId: uuid('budget_id').notNull(),
		fromCategoryId: uuid('from_category_id').notNull(),
		toCategoryId: uuid('to_category_id').notNull(),
		amountMinor: minor('amount_minor').notNull(),
		/** The month it applies to, "2026-11". */
		month: text('month').notNull(),
		note: text('note'),
		createdAt: createdAt()
	},
	(t) => [
		foreignKey({
			name: 'budget_transfers_budget_fk',
			columns: [t.userId, t.budgetId],
			foreignColumns: [budgets.userId, budgets.id]
		}).onDelete('cascade'),
		foreignKey({
			name: 'budget_transfers_from_fk',
			columns: [t.userId, t.fromCategoryId],
			foreignColumns: [categories.userId, categories.id]
		}),
		foreignKey({
			name: 'budget_transfers_to_fk',
			columns: [t.userId, t.toCategoryId],
			foreignColumns: [categories.userId, categories.id]
		}),
		check('budget_transfers_amount_check', sql`${t.amountMinor} > 0`),
		check('budget_transfers_distinct_check', sql`${t.fromCategoryId} <> ${t.toCategoryId}`),
		check('budget_transfers_month_check', sql`${t.month} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
		index('budget_transfers_budget_month_idx').on(t.budgetId, t.month)
	]
);

export const goals = pgTable(
	'goals',
	{
		id: pk(),
		userId: userId(),
		name: text('name').notNull(),
		targetMinor: minor('target_minor').notNull(),
		currency: char('currency', { length: 3 })
			.notNull()
			.references(() => currencies.code),
		targetDate: date('target_date'),
		/** Optional savings account backing the goal. */
		accountId: uuid('account_id'),
		priority: smallint('priority').notNull().default(0),
		status: goalStatus('status').notNull().default('active'),
		icon: text('icon'),
		achievedAt: timestamptz('achieved_at'),
		createdAt: createdAt()
	},
	(t) => [
		unique('goals_user_id_id_key').on(t.userId, t.id),
		foreignKey({
			name: 'goals_account_fk',
			columns: [t.userId, t.accountId],
			foreignColumns: [accounts.userId, accounts.id]
		}),
		check('goals_target_check', sql`${t.targetMinor} > 0`)
	]
);

/** Goal progress is the sum of its allocations (never stored on the goal). */
export const goalAllocations = pgTable(
	'goal_allocations',
	{
		id: pk(),
		userId: uuid('user_id').notNull(),
		goalId: uuid('goal_id').notNull(),
		/** The saving transfer that funded this allocation, if any. */
		transactionId: uuid('transaction_id'),
		/** Negative = withdrawal from the goal. */
		amountMinor: minor('amount_minor').notNull(),
		allocatedOn: date('allocated_on').notNull(),
		note: text('note'),
		createdAt: createdAt()
	},
	(t) => [
		foreignKey({
			name: 'goal_allocations_goal_fk',
			columns: [t.userId, t.goalId],
			foreignColumns: [goals.userId, goals.id]
		}).onDelete('cascade'),
		foreignKey({
			name: 'goal_allocations_transaction_fk',
			columns: [t.userId, t.transactionId],
			foreignColumns: [transactions.userId, transactions.id]
		}),
		check('goal_allocations_non_zero_check', sql`${t.amountMinor} <> 0`),
		index('goal_allocations_goal_idx').on(t.goalId)
	]
);

/** "Can I afford it?" history. Inputs are frozen in metrics_snapshot on purpose. */
export const purchaseEvaluations = pgTable(
	'purchase_evaluations',
	{
		id: pk(),
		userId: userId(),
		itemName: text('item_name').notNull(),
		priceMinor: minor('price_minor').notNull(),
		currency: char('currency', { length: 3 })
			.notNull()
			.references(() => currencies.code),
		verdict: verdictKind('verdict').notNull(),
		recommendedOn: date('recommended_on'),
		metricsSnapshot: jsonb('metrics_snapshot').notNull(),
		/** Only present when AI was available. */
		explanation: text('explanation'),
		evaluatedBy: generatedBy('evaluated_by').notNull(),
		createdAt: createdAt()
	},
	(t) => [
		check('purchase_evaluations_price_check', sql`${t.priceMinor} > 0`),
		index('purchase_evaluations_user_idx').on(t.userId, t.createdAt.desc())
	]
);

/**
 * The user's plan to get out of debt: each card or loan in it, in the order extra money goes to
 * it, with what it owed when it joined the plan (the baseline of its progress).
 */
export const debtPlanItems = pgTable(
	'debt_plan_items',
	{
		userId: userId(),
		accountId: uuid('account_id').notNull(),
		/** 0 first: the debt extra payments go to first. */
		position: smallint('position').notNull(),
		/** What it owed when it joined the plan: progress is measured against it. */
		startMinor: minor('start_minor').notNull(),
		startedOn: date('started_on').notNull(),
		/**
		 * The last due date paid outside the app (e.g. before the user started recording): the plan
		 * doesn't ask for that month's payment again.
		 */
		coveredThrough: date('covered_through'),
		createdAt: createdAt()
	},
	(t) => [
		primaryKey({ name: 'debt_plan_items_pk', columns: [t.userId, t.accountId] }),
		foreignKey({
			name: 'debt_plan_items_account_fk',
			columns: [t.userId, t.accountId],
			foreignColumns: [accounts.userId, accounts.id]
		}).onDelete('cascade'),
		check('debt_plan_items_start_check', sql`${t.startMinor} > 0`),
		check('debt_plan_items_position_check', sql`${t.position} >= 0`)
	]
);
