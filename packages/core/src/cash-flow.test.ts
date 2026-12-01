import { describe, expect, it } from 'vitest';
import {
	addDays,
	cashFlowHistory,
	defaultCushionMinor,
	lastPayday,
	projectCashFlow
} from './cash-flow.js';

const monthly = (dayOfMonth: number, startsOn = '2026-01-01') => ({
	cadence: { frequency: 'monthly' as const, interval: 1, dayOfMonth },
	startsOn
});

describe('projectCashFlow', () => {
	it('walks the balance through income and expenses, day by day', () => {
		const { points, lowest } = projectCashFlow({
			today: '2026-11-29',
			days: 10,
			startMinor: 1_000_000,
			flows: [
				{ id: 'rent', label: 'Rent', amountMinor: -800_000, schedule: monthly(5) },
				{ id: 'salary', label: 'Salary', amountMinor: 2_000_000, schedule: monthly(1) },
				{ id: 'gym', label: 'Gym', amountMinor: -90_000, schedule: monthly(1) }
			]
		});
		expect(points).toHaveLength(11);
		expect(points[0]).toEqual({ date: '2026-11-29', balanceMinor: 1_000_000, events: [] });
		const dec1 = points.find((p) => p.date === '2026-12-01')!;
		expect(dec1.balanceMinor).toBe(2_910_000);
		// Income first, then expenses.
		expect(dec1.events.map((e) => e.id)).toEqual(['salary', 'gym']);
		expect(points.at(-1)).toMatchObject({ date: '2026-12-09', balanceMinor: 2_110_000 });
		expect(lowest).toEqual({ date: '2026-11-29', balanceMinor: 1_000_000 });
	});

	it('takes pending money out today and finds the first lowest day', () => {
		const { points, lowest } = projectCashFlow({
			today: '2026-11-29',
			days: 40,
			startMinor: 500_000,
			flows: [{ id: 'rent', label: 'Rent', amountMinor: -400_000, schedule: monthly(5) }],
			pending: [{ id: 'prime', label: 'Prime', amountMinor: -25_000 }]
		});
		expect(points[0]!.balanceMinor).toBe(475_000);
		expect(lowest).toEqual({ date: '2027-01-05', balanceMinor: -325_000 });
	});

	it("leaves out today's dates (they're pending or recorded) and ended items", () => {
		const { points } = projectCashFlow({
			today: '2026-12-05',
			days: 3,
			startMinor: 0,
			flows: [
				{ id: 'rent', label: 'Rent', amountMinor: -1, schedule: monthly(5) },
				{
					id: 'old',
					label: 'Old',
					amountMinor: -1,
					schedule: { ...monthly(6), endsOn: '2026-11-30' }
				}
			]
		});
		expect(points.every((p) => p.events.length === 0)).toBe(true);
	});

	it('leaves out dates already recorded early', () => {
		const { points } = projectCashFlow({
			today: '2026-12-24',
			days: 5,
			startMinor: 0,
			flows: [
				{
					id: 'salary',
					label: 'Salary',
					amountMinor: 100,
					schedule: monthly(25),
					except: ['2026-12-25']
				}
			]
		});
		expect(points.every((p) => p.events.length === 0)).toBe(true);
	});

	it('rejects a negative horizon', () => {
		expect(() =>
			projectCashFlow({ today: '2026-11-29', days: -1, startMinor: 0, flows: [] })
		).toThrow(RangeError);
	});
});

describe('lastPayday', () => {
	const salary = (day: number) => ({
		id: `salary-${day}`,
		label: 'Salary',
		amountMinor: 1_000,
		schedule: monthly(day)
	});

	it('is the latest income date on or before today', () => {
		expect(lastPayday([salary(15), salary(30)], '2026-11-29')).toBe('2026-11-15');
		expect(lastPayday([salary(15), salary(30)], '2026-11-30')).toBe('2026-11-30');
		expect(lastPayday([salary(30)], '2026-12-05')).toBe('2026-11-30');
	});

	it('uses the day the income was recorded, within a week of its date', () => {
		// Due on the 28th, paid on Friday the 27th.
		expect(
			lastPayday([salary(28)], '2026-11-30', [{ flowId: 'salary-28', date: '2026-11-27' }])
		).toBe('2026-11-27');
		// Paid early, before the scheduled date has come.
		expect(
			lastPayday([salary(28)], '2026-12-26', [{ flowId: 'salary-28', date: '2026-12-25' }])
		).toBe('2026-12-25');
		// Paid late: until it arrives, payday is the scheduled date.
		expect(lastPayday([salary(28)], '2026-12-29')).toBe('2026-12-28');
		// Too far from any date, or another flow's: ignored.
		expect(
			lastPayday([salary(28)], '2026-11-30', [
				{ flowId: 'salary-28', date: '2026-11-12' },
				{ flowId: 'other', date: '2026-11-29' }
			])
		).toBe('2026-11-28');
	});

	it('counts a payment recorded just before the item started, only if it was recorded', () => {
		const lastFriday = {
			...salary(1),
			id: 'payroll',
			schedule: {
				cadence: {
					frequency: 'monthly' as const,
					interval: 1,
					weekday: 5,
					weekOfMonth: -1 as const
				},
				startsOn: '2026-11-28'
			}
		};
		expect(
			lastPayday([lastFriday], '2026-11-30', [{ flowId: 'payroll', date: '2026-11-27' }])
		).toBe('2026-11-27');
		expect(lastPayday([lastFriday], '2026-11-30')).toBeNull();
	});

	it('ignores expenses, and income outside the look-back window', () => {
		const rent = { id: 'rent', label: 'Rent', amountMinor: -500, schedule: monthly(1) };
		expect(lastPayday([rent], '2026-11-29')).toBeNull();
		expect(lastPayday([salary(1)], '2026-11-29', [], 10)).toBeNull();
		expect(lastPayday([], '2026-11-29')).toBeNull();
	});
});

describe('cashFlowHistory', () => {
	it('walks recorded movements from the opening balance up to yesterday', () => {
		const points = cashFlowHistory({
			from: '2026-11-25',
			today: '2026-11-29',
			openingMinor: 100,
			movements: [
				{ date: '2026-11-25', id: 'salary', label: 'Salary', amountMinor: 1_000 },
				{ date: '2026-11-27', id: 'market', label: 'Market', amountMinor: -300 },
				{ date: '2026-11-27', id: 'bonus', label: 'Bonus', amountMinor: 50 },
				// Before the range, and from today on: not drawn here.
				{ date: '2026-11-24', id: 'old', label: 'Old', amountMinor: -7 },
				{ date: '2026-11-29', id: 'today', label: 'Today', amountMinor: -9 }
			]
		});
		expect(points.map((p) => [p.date, p.balanceMinor])).toEqual([
			['2026-11-25', 1_100],
			['2026-11-26', 1_100],
			['2026-11-27', 850],
			['2026-11-28', 850]
		]);
		expect(points[2]!.events.map((e) => e.id)).toEqual(['bonus', 'market']);
	});

	it('is empty when payday is today', () => {
		expect(
			cashFlowHistory({ from: '2026-11-29', today: '2026-11-29', openingMinor: 0, movements: [] })
		).toEqual([]);
	});
});

describe('defaultCushionMinor', () => {
	it('is 10% of the monthly fixed expenses, in whole units', () => {
		expect(defaultCushionMinor(426_950_000, 2)).toBe(42_695_000);
		expect(defaultCushionMinor(-426_950_000, 2)).toBe(42_695_000);
		expect(defaultCushionMinor(12_345, 0)).toBe(1_235);
		expect(defaultCushionMinor(0, 2)).toBe(0);
	});
});

describe('addDays', () => {
	it('crosses months and years', () => {
		expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
		expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
	});
});
