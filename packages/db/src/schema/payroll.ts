import { sql } from 'drizzle-orm';
import {
	check,
	foreignKey,
	index,
	integer,
	pgTable,
	text,
	unique,
	uuid
} from 'drizzle-orm/pg-core';
import { createdAt, minor, pk, updatedAt } from './_helpers.js';
import { payslipLineKind } from './enums.js';
import { transactions } from './ledger.js';

/**
 * A payslip ("desprendible") breaking down an income movement: what the employer paid
 * (earnings) and what it withheld (deductions). The movement stays the net that arrived; the
 * payslip explains it. One per movement.
 */
export const payslips = pgTable(
	'payslips',
	{
		id: pk(),
		userId: uuid('user_id').notNull(),
		transactionId: uuid('transaction_id').notNull(),
		employer: text('employer'),
		/** The month it pays, "2026-11". */
		period: text('period').notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		unique('payslips_user_id_id_key').on(t.userId, t.id),
		unique('payslips_transaction_key').on(t.transactionId),
		foreignKey({
			name: 'payslips_transaction_fk',
			columns: [t.userId, t.transactionId],
			foreignColumns: [transactions.userId, transactions.id]
		}).onDelete('cascade'),
		check('payslips_period_check', sql`${t.period} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
		index('payslips_user_period_idx').on(t.userId, t.period)
	]
);

/** One line of a payslip: an earning or a deduction, always a positive amount. */
export const payslipLines = pgTable(
	'payslip_lines',
	{
		id: pk(),
		userId: uuid('user_id').notNull(),
		payslipId: uuid('payslip_id').notNull(),
		kind: payslipLineKind('kind').notNull(),
		label: text('label').notNull(),
		amountMinor: minor('amount_minor').notNull(),
		/** Order on the payslip. */
		position: integer('position').notNull()
	},
	(t) => [
		foreignKey({
			name: 'payslip_lines_payslip_fk',
			columns: [t.userId, t.payslipId],
			foreignColumns: [payslips.userId, payslips.id]
		}).onDelete('cascade'),
		check('payslip_lines_amount_check', sql`${t.amountMinor} > 0`),
		index('payslip_lines_payslip_idx').on(t.payslipId)
	]
);

/**
 * What an expense bought, line by line (a receipt's detail): for the record, it doesn't change
 * the movement or its category. Each line stores its total: quantity × unit price.
 */
export const transactionItems = pgTable(
	'transaction_items',
	{
		id: pk(),
		userId: uuid('user_id').notNull(),
		transactionId: uuid('transaction_id').notNull(),
		label: text('label').notNull(),
		quantity: integer('quantity'),
		amountMinor: minor('amount_minor').notNull(),
		/** Order on the receipt. */
		position: integer('position').notNull()
	},
	(t) => [
		foreignKey({
			name: 'transaction_items_transaction_fk',
			columns: [t.userId, t.transactionId],
			foreignColumns: [transactions.userId, transactions.id]
		}).onDelete('cascade'),
		check('transaction_items_amount_check', sql`${t.amountMinor} > 0`),
		check('transaction_items_quantity_check', sql`${t.quantity} IS NULL OR ${t.quantity} > 0`),
		index('transaction_items_transaction_idx').on(t.transactionId)
	]
);
