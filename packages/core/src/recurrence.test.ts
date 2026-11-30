import { describe, expect, it } from 'vitest';
import {
	fromRrule,
	monthlyEquivalentMinor,
	nextOccurrence,
	occurrences,
	RecurrenceError,
	toRrule,
	type Cadence
} from './recurrence.js';

const monthly = (dayOfMonth: number, interval = 1): Cadence => ({
	frequency: 'monthly',
	interval,
	dayOfMonth
});

describe('rrule round trip', () => {
	it('writes and reads the supported subset', () => {
		const cases: [Cadence, string][] = [
			[monthly(5), 'FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=5'],
			[
				{ frequency: 'yearly', interval: 1, months: [12, 6, 6], dayOfMonth: 20 },
				'FREQ=YEARLY;INTERVAL=1;BYMONTH=6,12;BYMONTHDAY=20'
			],
			[{ frequency: 'weekly', interval: 2, weekday: 1 }, 'FREQ=WEEKLY;INTERVAL=2;BYDAY=MO'],
			[
				{ frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: -1 },
				'FREQ=MONTHLY;INTERVAL=1;BYDAY=-1FR'
			],
			[
				{ frequency: 'monthly', interval: 3, weekday: 1, weekOfMonth: 2 },
				'FREQ=MONTHLY;INTERVAL=3;BYDAY=2MO'
			]
		];
		for (const [cadence, rrule] of cases) {
			expect(toRrule(cadence)).toBe(rrule);
			expect(toRrule(fromRrule(rrule))).toBe(rrule);
		}
	});

	it('rejects incomplete or unsupported rules', () => {
		expect(() => toRrule({ frequency: 'monthly', interval: 1 })).toThrow(RecurrenceError);
		expect(() => toRrule({ frequency: 'monthly', interval: 0, dayOfMonth: 1 })).toThrow(
			RecurrenceError
		);
		expect(() => toRrule({ frequency: 'yearly', interval: 1, dayOfMonth: 1 })).toThrow(
			RecurrenceError
		);
		expect(() =>
			toRrule({ frequency: 'yearly', interval: 1, dayOfMonth: 1, months: [13] })
		).toThrow(RecurrenceError);
		expect(() => toRrule({ frequency: 'weekly', interval: 1, weekday: 7 })).toThrow(
			RecurrenceError
		);
		expect(() => fromRrule('FREQ=DAILY')).toThrow(RecurrenceError);
		expect(() =>
			toRrule({ frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: 5 as -1 })
		).toThrow(RecurrenceError);
		expect(() => toRrule({ frequency: 'monthly', interval: 1, weekOfMonth: -1 })).toThrow(
			RecurrenceError
		);
		expect(() => fromRrule('FREQ=MONTHLY;INTERVAL=1;BYDAY=5FR')).toThrow(RecurrenceError);
	});
});

describe('occurrences', () => {
	it('lists a weekday by its position in the month', () => {
		const payday = {
			cadence: { frequency: 'monthly', interval: 1, weekday: 5, weekOfMonth: -1 } as Cadence,
			startsOn: '2026-11-01'
		};
		expect(occurrences(payday, '2026-11-01', '2027-04-01')).toEqual([
			'2026-11-27',
			'2026-12-25',
			'2027-01-29',
			'2027-02-26',
			'2027-03-26'
		]);
		const firstMonday = {
			cadence: { frequency: 'monthly', interval: 2, weekday: 1, weekOfMonth: 1 } as Cadence,
			startsOn: '2026-12-10'
		};
		// The first Monday of December is before startsOn; then every two months.
		expect(occurrences(firstMonday, '2026-12-01', '2027-05-01')).toEqual([
			'2027-02-01',
			'2027-04-05'
		]);
		expect(
			monthlyEquivalentMinor(1_000, {
				frequency: 'monthly',
				interval: 2,
				weekday: 1,
				weekOfMonth: 1
			})
		).toBe(500);
	});

	it('lists monthly dates in range, clamping to short months', () => {
		const rent = { cadence: monthly(31), startsOn: '2026-01-31' };
		expect(occurrences(rent, '2026-01-01', '2026-05-01')).toEqual([
			'2026-01-31',
			'2026-02-28',
			'2026-03-31',
			'2026-04-30'
		]);
	});

	it('respects the start, the end and the interval', () => {
		const quarterly = { cadence: monthly(10, 3), startsOn: '2026-11-10', endsOn: '2027-08-10' };
		expect(occurrences(quarterly, '2026-01-01', '2028-01-01')).toEqual([
			'2026-11-10',
			'2027-02-10',
			'2027-05-10',
			'2027-08-10'
		]);
		// Ranges far from the start jump straight there.
		expect(
			occurrences({ cadence: monthly(1), startsOn: '2000-01-01' }, '2030-03-15', '2030-05-02')
		).toEqual(['2030-04-01', '2030-05-01']);
	});

	it('lists twice-yearly bonuses', () => {
		const bonus = {
			cadence: { frequency: 'yearly', interval: 1, months: [6, 12], dayOfMonth: 20 } as Cadence,
			startsOn: '2026-07-01'
		};
		expect(occurrences(bonus, '2026-01-01', '2028-01-01')).toEqual([
			'2026-12-20',
			'2027-06-20',
			'2027-12-20'
		]);
	});

	it('lists weekly dates on the right weekday', () => {
		// 2026-11-02 is a Monday; every other Friday from there.
		const gym = {
			cadence: { frequency: 'weekly', interval: 2, weekday: 5 } as Cadence,
			startsOn: '2026-11-02'
		};
		expect(occurrences(gym, '2026-11-01', '2026-12-15')).toEqual([
			'2026-11-06',
			'2026-11-20',
			'2026-12-04'
		]);
		expect(occurrences(gym, '2027-01-01', '2027-01-20')).toEqual(['2027-01-01', '2027-01-15']);
	});

	it('is empty for ranges outside the schedule and stops at the limit', () => {
		const ended = { cadence: monthly(5), startsOn: '2026-01-05', endsOn: '2026-03-05' };
		expect(occurrences(ended, '2026-04-01', '2026-12-31')).toEqual([]);
		expect(
			occurrences({ cadence: monthly(5), startsOn: '2026-01-05' }, '2026-01-01', '2030-01-01', 2)
		).toEqual(['2026-01-05', '2026-02-05']);
	});
});

describe('nextOccurrence', () => {
	it('finds the next date from today, or null once ended', () => {
		const rent = { cadence: monthly(5), startsOn: '2026-01-05' };
		expect(nextOccurrence(rent, '2026-11-05')).toBe('2026-11-05');
		expect(nextOccurrence(rent, '2026-11-06')).toBe('2026-12-05');
		expect(nextOccurrence({ ...rent, endsOn: '2026-10-05' }, '2026-11-06')).toBeNull();
	});
});

describe('monthlyEquivalentMinor', () => {
	it('spreads any cadence over a month', () => {
		expect(monthlyEquivalentMinor(4_400_000, monthly(1))).toBe(4_400_000);
		expect(
			monthlyEquivalentMinor(48_000_000, {
				frequency: 'yearly',
				interval: 1,
				months: [3],
				dayOfMonth: 1
			})
		).toBe(4_000_000);
		// Two primas a year of 4,150,000 each ≈ 691,667 a month.
		expect(
			monthlyEquivalentMinor(415_000_000, {
				frequency: 'yearly',
				interval: 1,
				months: [6, 12],
				dayOfMonth: 20
			})
		).toBe(69_166_667);
		expect(monthlyEquivalentMinor(12_000, monthly(1, 3))).toBe(4_000);
		expect(monthlyEquivalentMinor(1_000, { frequency: 'weekly', interval: 1, weekday: 1 })).toBe(
			4_333
		);
	});
});
