import { describe, expect, it } from 'vitest';
import { budgetSpending, debtPayments, dueDate } from './commitments.js';

const monthly = (dayOfMonth: number) => ({
	cadence: { frequency: 'monthly' as const, interval: 1, dayOfMonth },
	startsOn: '2026-01-01'
});

describe('dueDate', () => {
	it('uses the last day of a shorter month', () => {
		expect(dueDate('2027-02', 31)).toBe('2027-02-28');
		expect(dueDate('2026-12', 2)).toBe('2026-12-02');
	});
});

describe('debtPayments', () => {
	const card = {
		id: 'card',
		label: 'Card',
		owedMinor: 2_000_000,
		minimumMinor: 300_000,
		dueDay: 10,
		payments: []
	};

	it('takes the minimum on each due day up to the horizon', () => {
		expect(debtPayments([card], '2026-12-01', 60)).toEqual([
			{ id: 'card', label: 'Card', date: '2026-12-10', amountMinor: -300_000 },
			{ id: 'card', label: 'Card', date: '2027-01-10', amountMinor: -300_000 }
		]);
	});

	it('takes off what was already paid since the due date before', () => {
		const paid = {
			...card,
			payments: [
				{ date: '2026-11-10', amountMinor: 999_999 },
				{ date: '2026-11-25', amountMinor: 100_000 }
			]
		};
		expect(debtPayments([paid], '2026-12-01', 20)).toEqual([
			{ id: 'card', label: 'Card', date: '2026-12-10', amountMinor: -200_000 }
		]);
		const fully = { ...card, payments: [{ date: '2026-12-01', amountMinor: 300_000 }] };
		expect(debtPayments([fully], '2026-12-01', 20)).toEqual([]);
	});

	it('moves an unpaid past due date to today, counting late payments', () => {
		const late = { ...card, dueDay: 1, payments: [{ date: '2026-12-02', amountMinor: 50_000 }] };
		expect(debtPayments([late], '2026-12-03', 10)).toEqual([
			{ id: 'card', label: 'Card', date: '2026-12-03', amountMinor: -250_000 }
		]);
	});

	it('never takes more than what is still owed', () => {
		const small = { ...card, owedMinor: 450_000 };
		expect(debtPayments([small], '2026-12-01', 90).map((e) => e.amountMinor)).toEqual([
			-300_000, -150_000
		]);
	});
});

describe('budgetSpending', () => {
	const budget = {
		id: 'budget',
		label: 'Budget',
		limits: (month: string) =>
			month === '2026-12' || month === '2027-01'
				? [
						{ categoryId: 'food', limitMinor: 900_000 },
						{ categoryId: 'home', limitMinor: 2_000_000 }
					]
				: [],
		spentThisMonth: new Map([['food', 100_000]]),
		fixed: [{ categoryId: 'home', amountMinor: 2_000_000, schedule: monthly(5) }]
	};

	it('spreads what is left this month from today, and later months over all their days', () => {
		// Dec 22–31 (10 days): food 900k − 100k spent; home's rent was paid on Dec 5.
		const paidRent = new Map([
			['food', 100_000],
			['home', 2_000_000]
		]);
		const events = budgetSpending({ ...budget, spentThisMonth: paidRent }, '2026-12-22', 40);
		const december = events.filter((e) => e.date < '2027-01-01');
		expect(december).toHaveLength(10);
		expect(december[0]).toEqual({
			id: 'budget',
			label: 'Budget',
			date: '2026-12-22',
			amountMinor: -80_000
		});
		expect(december.reduce((sum, e) => sum - e.amountMinor, 0)).toBe(800_000);
		// January: 900k over 31 days (remainder on the first days); up to the horizon (Jan 31).
		const january = events.filter((e) => e.date >= '2027-01-01');
		expect(january).toHaveLength(31);
		expect(january[0]!.amountMinor).toBe(-29_033);
		expect(january.reduce((sum, e) => sum - e.amountMinor, 0)).toBe(900_000);
		// No budget in February.
		expect(budgetSpending(budget, '2027-02-01', 20)).toEqual([]);
	});

	it('counts fixed expenses still to come this month, and skips those recorded ahead', () => {
		// Dec 1: rent on Dec 5 is still to come, so home has nothing extra.
		const early = budgetSpending(budget, '2026-12-01', 30);
		expect(early.reduce((sum, e) => sum - e.amountMinor, 0)).toBe(800_000);
		// Rent already recorded (it's in what's spent and skipped ahead): still nothing extra.
		const recorded = budgetSpending(
			{
				...budget,
				spentThisMonth: new Map([
					['food', 100_000],
					['home', 2_000_000]
				]),
				fixed: [{ ...budget.fixed[0]!, except: ['2026-12-05'] }]
			},
			'2026-12-01',
			30
		);
		expect(recorded.reduce((sum, e) => sum - e.amountMinor, 0)).toBe(800_000);
	});
});
