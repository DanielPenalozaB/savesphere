import { describe, expect, it } from 'vitest';
import { debtPlan, monthlyFromAnnual, type PlanDebt } from './debt-plan.js';

const monthly = (dayOfMonth: number, amountMinor: number, id = `m${dayOfMonth}`) => ({
	id,
	label: id,
	amountMinor,
	schedule: {
		cadence: { frequency: 'monthly' as const, interval: 1, dayOfMonth },
		startsOn: '2026-01-01'
	}
});
const debt = (over: Partial<PlanDebt> & { id: string }): PlanDebt => ({
	label: over.id,
	owedMinor: 1_000_000,
	monthlyRate: 0,
	minimumMinor: 100_000,
	dueDay: 10,
	prepayable: true,
	...over
});

describe('monthlyFromAnnual', () => {
	it('turns an E.A. rate into a monthly one', () => {
		expect(monthlyFromAnnual(0)).toBe(0);
		expect(monthlyFromAnnual(268_242)).toBeCloseTo(0.02, 4);
	});
});

describe('debtPlan', () => {
	it('pays minimums on their due day and sends what is left above the cushion to the first debt', () => {
		const plan = debtPlan({
			today: '2026-12-01',
			days: 400,
			startMinor: 1_000_000,
			cushionMinor: 100_000,
			// 1,000,000 in on the 25th, 700,000 out on the 5th.
			flows: [monthly(25, 1_000_000, 'salary'), monthly(5, -700_000, 'rent')],
			debts: [debt({ id: 'small', owedMinor: 300_000 }), debt({ id: 'big', owedMinor: 900_000 })]
		});
		// Dec 1: nothing to spare (rent and two minimums before the salary).
		expect(plan.payments.filter((p) => p.date === '2026-12-01')).toEqual([]);
		expect(plan.payments.filter((p) => p.date === '2026-12-10')).toEqual([
			{ date: '2026-12-10', debtId: 'small', amountMinor: 100_000, extra: false },
			{ date: '2026-12-10', debtId: 'big', amountMinor: 100_000, extra: false }
		]);
		// Every payment fits: the money never goes below the cushion.
		expect(plan.lowest.balanceMinor).toBeGreaterThanOrEqual(100_000);
		const small = plan.debts.find((d) => d.id === 'small')!;
		const big = plan.debts.find((d) => d.id === 'big')!;
		expect(small.payoffOn! < big.payoffOn!).toBe(true);
		expect(plan.debtFreeOn).toBe(big.payoffOn);
		// What's paid adds up to what was owed (no interest here).
		expect(plan.payments.reduce((sum, p) => sum + p.amountMinor, 0)).toBe(1_200_000);
		expect(plan.months.find((m) => m.paidOff.includes('small'))).toBeDefined();
	});

	it('adds a month of interest before each due date after the first', () => {
		const plan = debtPlan({
			today: '2026-12-01',
			days: 70,
			startMinor: 10_000_000,
			cushionMinor: 10_000_000,
			flows: [],
			debts: [debt({ id: 'card', owedMinor: 1_000_000, monthlyRate: 0.02 })]
		});
		// Dec 10: just the minimum; Jan 10: 900,000 × 2 % = 18,000 of interest, then the minimum.
		expect(plan.months.map((m) => [m.month, m.interestMinor, m.minimumMinor])).toEqual([
			['2026-12', 0, 100_000],
			['2027-01', 18_000, 100_000],
			['2027-02', 0, 0]
		]);
		expect(plan.debtFreeOn).toBeNull();
		expect(plan.interestMinor).toBe(18_000);
	});

	it("counts what was already paid this month and doesn't prepay a loan that can't", () => {
		const plan = debtPlan({
			today: '2026-12-05',
			days: 40,
			startMinor: 5_000_000,
			cushionMinor: 0,
			flows: [],
			debts: [
				debt({
					id: 'paid',
					dueDay: 2,
					payments: [{ date: '2026-12-01', amountMinor: 100_000 }]
				}),
				debt({ id: 'late', dueDay: 1, owedMinor: 50_000, prepayable: false })
			]
		});
		// "paid" was paid on Dec 1: nothing more this month; "late" is due since Dec 1: today.
		expect(plan.payments.filter((p) => !p.extra && p.date < '2027-01-01')).toEqual([
			{ date: '2026-12-05', debtId: 'late', amountMinor: 50_000, extra: false }
		]);
		// Today's extra money goes to "paid" (the only one that takes it).
		expect(plan.payments.find((p) => p.extra)).toMatchObject({
			debtId: 'paid',
			amountMinor: 1_000_000
		});
		expect(plan.debtFreeOn).toBe('2026-12-05');
	});

	it('keeps paying the charges of a card used after it is paid off', () => {
		const plan = debtPlan({
			today: '2026-12-01',
			days: 90,
			startMinor: 0,
			cushionMinor: 0,
			flows: [monthly(20, 200_000, 'salary')],
			charges: [{ debtId: 'card', flow: monthly(15, -25_000, 'streaming') }],
			debts: [
				debt({ id: 'card', owedMinor: 50_000, minimumMinor: 50_000 }),
				debt({ id: 'friend', owedMinor: 1_000_000, minimumMinor: 0, dueDay: null })
			]
		});
		expect(plan.debts.find((d) => d.id === 'card')!.payoffOn).toBe('2026-12-10');
		// The streaming charge of Dec 15 is cleared when the salary comes in, before the friend.
		const dec20 = plan.payments.filter((p) => p.date === '2026-12-20');
		expect(dec20[0]).toEqual({
			date: '2026-12-20',
			debtId: 'card',
			amountMinor: 25_000,
			extra: true
		});
		expect(dec20[1]).toMatchObject({ debtId: 'friend', extra: true });
		// The friend, with no fixed payment, gets what's left when money comes in.
		expect(plan.payments.filter((p) => p.debtId === 'friend').every((p) => p.extra)).toBe(true);
	});
});
