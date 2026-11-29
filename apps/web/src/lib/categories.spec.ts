import { describe, expect, it } from 'vitest';
import { categoryLabel, sortCategories } from './categories.ts';

describe('categories', () => {
	it('translates starter categories but keeps custom and renamed names', () => {
		expect(categoryLabel({ name: 'Dining Out', systemKey: 'dining_out' })).toBe('Dining out');
		expect(categoryLabel({ name: 'Café con amigos', systemKey: null })).toBe('Café con amigos');
		// A category the user named like a starter one is still theirs.
		expect(categoryLabel({ name: 'Dining Out', systemKey: null })).toBe('Dining Out');
		expect(categoryLabel({ name: 'Restaurantes', systemKey: 'dining_out' })).toBe('Restaurantes');
	});

	it('sorts alphabetically by label with the catch-all ones last', () => {
		const sorted = sortCategories(
			[
				{ name: 'Other', systemKey: 'other' as const },
				{ name: 'Transport', systemKey: 'transport' as const },
				{ name: 'Housing', systemKey: 'housing' as const },
				{ name: 'Zoo', systemKey: null },
				{ name: 'Dining Out', systemKey: 'dining_out' as const }
			],
			'en'
		);
		expect(sorted.map((c) => c.name)).toEqual([
			'Dining Out',
			'Housing',
			'Transport',
			'Zoo',
			'Other'
		]);
	});
});
