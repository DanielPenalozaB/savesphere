import type { RecurringItem } from '@savesphere/contracts';
import { describe, expect, it } from 'vitest';
import { cadenceLabel, recurringTotals, upcoming } from './recurring.ts';

const item = (overrides: Partial<RecurringItem>): RecurringItem => ({
	id: '00000000-0000-7000-8000-000000000001',
	kind: 'expense',
	description: 'Arriendo',
	amountMinor: 220_000_000,
	currency: 'COP',
	accountId: '00000000-0000-7000-8000-00000000000a',
	categoryId: '00000000-0000-7000-8000-00000000000b',
	cadence: { frequency: 'monthly', interval: 1, dayOfMonth: 5 },
	startsOn: '2026-01-05',
	endsOn: null,
	paused: false,
	autoPost: false,
	autoPostFrom: null,
	isSubscription: false,
	websiteUrl: null,
	nextOn: '2026-12-05',
	handledAhead: [],
	monthlyEquivalentMinor: 220_000_000,
	createdAt: '2026-01-01T00:00:00.000Z',
	...overrides
});

describe('cadenceLabel', () => {
	it('describes each cadence', () => {
		expect(cadenceLabel({ frequency: 'monthly', interval: 1, dayOfMonth: 5 }, 'en-US')).toBe(
			'Monthly · day 5'
		);
		expect(
			cadenceLabel({ frequency: 'yearly', interval: 1, dayOfMonth: 20, months: [12, 6] }, 'en-US')
		).toBe('June and December · day 20');
		expect(cadenceLabel({ frequency: 'weekly', interval: 2, weekday: 5 }, 'en-US')).toBe(
			'Every 2 weeks · Friday'
		);
		expect(
			cadenceLabel({ frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: -1 }, 'en-US')
		).toBe('Monthly · last Friday');
		expect(
			cadenceLabel({ frequency: 'monthly', interval: 2, weekday: 1, weekOfMonth: 1 }, 'en-US')
		).toBe('Every 2 months · first Monday');
	});
});

describe('recurringTotals', () => {
	it('adds active items per month and compares expenses with income', () => {
		const totals = recurringTotals(
			[
				item({}),
				item({ kind: 'income', monthlyEquivalentMinor: 826_000_000 }),
				item({ paused: true }),
				item({ nextOn: null }),
				item({ currency: 'USD' })
			],
			'COP'
		);
		expect(totals).toEqual({
			expensesMinor: 220_000_000,
			incomeMinor: 826_000_000,
			permilleOfIncome: 266,
			skipped: 1
		});
		expect(recurringTotals([item({})], 'COP').permilleOfIncome).toBeNull();
	});
});

describe('upcoming', () => {
	it('lists active dates in the window, soonest first', () => {
		const list = upcoming(
			[
				item({ description: 'Arriendo' }),
				item({
					description: 'Internet',
					cadence: { frequency: 'monthly', interval: 1, dayOfMonth: 1 }
				}),
				item({ description: 'Pausado', paused: true })
			],
			'2026-11-28',
			15
		);
		expect(list.map(({ item: i, date }) => `${date} ${i.description}`)).toEqual([
			'2026-12-01 Internet',
			'2026-12-05 Arriendo'
		]);
	});

	it('leaves out dates already recorded early', () => {
		const list = upcoming([item({ handledAhead: ['2026-12-05'] })], '2026-11-28', 15);
		expect(list).toEqual([]);
	});
});
