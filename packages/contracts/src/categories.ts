import { z } from 'zod';
import { id, isoDateTime } from './common.js';

export const categoryKind = z.enum(['expense', 'income']);
export type CategoryKind = z.infer<typeof categoryKind>;

/** Marks a starter category, so clients can name it in the UI language and rules can find it. */
export const categorySystemKey = z.enum([
	'housing',
	'groceries',
	'dining_out',
	'transport',
	'utilities',
	'health',
	'entertainment',
	'shopping',
	'subscriptions',
	'education',
	'other',
	'salary',
	'freelance',
	'investments',
	'gifts',
	'other_income'
]);
export type CategorySystemKey = z.infer<typeof categorySystemKey>;

/**
 * Starter categories for every new user. The names are stored in English; the web app shows
 * `category_<systemKey>` in the UI language until the user renames one.
 */
export const DEFAULT_CATEGORIES = {
	expense: [
		{ name: 'Housing', icon: 'house', systemKey: 'housing' },
		{ name: 'Food & Groceries', icon: 'shopping-cart', systemKey: 'groceries' },
		{ name: 'Dining Out', icon: 'utensils', systemKey: 'dining_out' },
		{ name: 'Transport', icon: 'car', systemKey: 'transport' },
		{ name: 'Utilities', icon: 'zap', systemKey: 'utilities' },
		{ name: 'Health', icon: 'heart-pulse', systemKey: 'health' },
		{ name: 'Entertainment', icon: 'film', systemKey: 'entertainment' },
		{ name: 'Shopping', icon: 'shopping-bag', systemKey: 'shopping' },
		{ name: 'Subscriptions', icon: 'repeat', systemKey: 'subscriptions' },
		{ name: 'Education', icon: 'graduation-cap', systemKey: 'education' },
		{ name: 'Other', icon: 'circle-ellipsis', systemKey: 'other' }
	],
	income: [
		{ name: 'Salary', icon: 'briefcase', systemKey: 'salary' },
		{ name: 'Freelance', icon: 'laptop', systemKey: 'freelance' },
		{ name: 'Investments', icon: 'trending-up', systemKey: 'investments' },
		{ name: 'Gifts', icon: 'gift', systemKey: 'gifts' },
		{ name: 'Other Income', icon: 'circle-plus', systemKey: 'other_income' }
	]
} as const satisfies Record<
	CategoryKind,
	readonly { name: string; icon: string; systemKey: CategorySystemKey }[]
>;

export const createCategorySchema = z.object({
	name: z.string().trim().min(1).max(60),
	kind: categoryKind,
	parentId: id.optional(),
	icon: z.string().max(40).optional(),
	color: z
		.string()
		.regex(/^#[0-9a-fA-F]{6}$/)
		.optional()
});
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;

export const categorySchema = z.object({
	id,
	name: z.string(),
	kind: categoryKind,
	parentId: id.nullable(),
	icon: z.string().nullable(),
	color: z.string().nullable(),
	/** Set on starter categories; null on the user's own. */
	systemKey: categorySystemKey.nullable(),
	archivedAt: isoDateTime.nullable()
});
export type Category = z.infer<typeof categorySchema>;
