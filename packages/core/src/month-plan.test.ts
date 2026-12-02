import { describe, expect, it } from 'vitest';
import { monthBounds, monthPlan, shiftMonth } from './month-plan.js';

const monthly = (dayOfMonth: number, startsOn = '2026-01-01', endsOn: string | null = null) => ({
	cadence: { frequency: 'monthly' as const, interval: 1, dayOfMonth },
	startsOn,
	endsOn
});
const lastFriday = {
	cadence: { frequency: 'monthly' as const, interval: 1, weekday: 5, weekOfMonth: -1 as const },
	startsOn: '2026-11-28'
};

describe('monthBounds and shiftMonth', () => {
	it('gives the first day of the month and of the next', () => {
		expect(monthBounds('2026-12')).toEqual({ from: '2026-12-01', to: '2027-01-01' });
		expect(monthBounds('2027-02')).toEqual({ from: '2027-02-01', to: '2027-03-01' });
	});

	it('moves across years both ways', () => {
		expect(shiftMonth('2026-12', 1)).toBe('2027-01');
		expect(shiftMonth('2027-01', -1)).toBe('2026-12');
		expect(shiftMonth('2026-05', 14)).toBe('2027-07');
	});

	it('rejects anything that is not a month', () => {
		expect(() => monthBounds('2026-13')).toThrow(RangeError);
		expect(() => shiftMonth('2026-1', 1)).toThrow(RangeError);
	});
});

describe('monthPlan', () => {
	const base = {
		month: '2026-12',
		income: [
			{
				id: 'salary',
				label: 'Nómina',
				categoryId: 'pay',
				amountMinor: 8_000_000,
				schedule: lastFriday
			},
			{
				id: 'refund',
				label: 'Reintegro',
				categoryId: 'other',
				amountMinor: 500_000,
				schedule: { ...lastFriday, endsOn: '2027-07-21' }
			}
		],
		expenses: [
			{
				id: 'rent',
				label: 'Arriendo',
				categoryId: 'home',
				amountMinor: 2_200_000,
				schedule: monthly(5)
			},
			{ id: 'milk', label: 'Leche', categoryId: 'kid', amountMinor: 200_000, schedule: monthly(1) },
			{
				id: 'care',
				label: 'Cuidadora',
				categoryId: 'kid',
				amountMinor: 500_000,
				schedule: lastFriday
			}
		],
		debts: [
			{ id: 'card', label: 'Card', owedMinor: 2_000_000, minimumMinor: 300_000, dueDay: 2 },
			{ id: 'small', label: 'Small', owedMinor: 50_000, minimumMinor: 90_000, dueDay: 10 },
			{ id: 'paid', label: 'Paid off', owedMinor: 0, minimumMinor: 90_000, dueDay: 1 },
			{ id: 'nomin', label: 'No minimum', owedMinor: 400_000, minimumMinor: null, dueDay: null }
		],
		envelopes: [
			{ categoryId: 'home', limitMinor: 2_200_000 },
			{ categoryId: 'kid', limitMinor: 1_000_000 },
			{ categoryId: 'food', limitMinor: 900_000 },
			{ categoryId: 'tight', limitMinor: 0 }
		]
	};

	it('adds up income, fixed expenses and debt payments into what is free', () => {
		const plan = monthPlan(base);
		expect(plan.income.map((l) => [l.id, l.amountMinor, l.dates])).toEqual([
			['salary', 8_000_000, ['2026-12-25']],
			['refund', 500_000, ['2026-12-25']]
		]);
		expect(plan.incomeMinor).toBe(8_500_000);
		expect(plan.fixed.map((l) => l.id)).toEqual(['rent', 'care', 'milk']);
		expect(plan.fixedMinor).toBe(2_900_000);
		// The minimum, capped at what's owed; a paid-off debt drops out; no minimum counts 0.
		expect(plan.debts.map((d) => [d.id, d.paymentMinor])).toEqual([
			['card', 300_000],
			['small', 50_000],
			['nomin', null]
		]);
		expect(plan.debtMinor).toBe(350_000);
		expect(plan.freeMinor).toBe(5_250_000);
	});

	it('counts only what the envelopes need beyond their fixed expenses', () => {
		const plan = monthPlan(base);
		expect(plan.envelopes).toEqual([
			{ categoryId: 'food', limitMinor: 900_000, fixedMinor: 0, extraMinor: 900_000 },
			{ categoryId: 'kid', limitMinor: 1_000_000, fixedMinor: 700_000, extraMinor: 300_000 },
			{ categoryId: 'home', limitMinor: 2_200_000, fixedMinor: 2_200_000, extraMinor: 0 },
			{ categoryId: 'tight', limitMinor: 0, fixedMinor: 0, extraMinor: 0 }
		]);
		expect(plan.budgetedMinor).toBe(1_200_000);
		expect(plan.unassignedMinor).toBe(4_050_000);
	});

	it('goes negative when the budget assigns more than is free, and drops ended items', () => {
		const plan = monthPlan({
			...base,
			month: '2027-08',
			envelopes: [{ categoryId: 'food', limitMinor: 6_000_000 }]
		});
		// The refund ended in July.
		expect(plan.income.map((l) => l.id)).toEqual(['salary']);
		expect(plan.incomeMinor).toBe(8_000_000);
		expect(plan.freeMinor).toBe(8_000_000 - 2_900_000 - 350_000);
		expect(plan.unassignedMinor).toBe(plan.freeMinor - 6_000_000);
		expect(plan.unassignedMinor).toBeLessThan(0);
	});

	it('repeats an item that falls more than once in the month', () => {
		const weekly = {
			cadence: { frequency: 'weekly' as const, interval: 1, weekday: 2 },
			startsOn: '2026-01-01'
		};
		const plan = monthPlan({
			month: '2026-12',
			income: [],
			expenses: [
				{ id: 'gym', label: 'Gym', categoryId: 'fit', amountMinor: 10_000, schedule: weekly }
			],
			debts: [],
			envelopes: []
		});
		expect(plan.fixed[0]).toMatchObject({ amountMinor: 50_000 });
		expect(plan.fixed[0]!.dates).toHaveLength(5);
		expect(plan.freeMinor).toBe(-50_000);
		expect(plan.unassignedMinor).toBe(-50_000);
	});
});
