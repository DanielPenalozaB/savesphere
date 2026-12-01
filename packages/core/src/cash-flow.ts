import { occurrences, type Schedule } from './recurrence.js';

/**
 * Cash-flow projection: available money day by day, from today's balance and the dates recurring
 * income and expenses fall on. Amounts are signed minor units (income +, expenses −), all in one
 * currency.
 */

export interface CashFlowEvent {
	/** The recurring item (or anything else) the money comes from. */
	id: string;
	label: string;
	amountMinor: number;
}

export interface RecurringFlow {
	id: string;
	label: string;
	/** Signed: + income, − expense. */
	amountMinor: number;
	schedule: Schedule;
	/** Dates already recorded or skipped (e.g. a salary recorded the day before): left out. */
	except?: readonly string[];
}

export interface CashFlowPoint {
	date: string;
	/** Balance at the end of the day. */
	balanceMinor: number;
	events: CashFlowEvent[];
}

export interface CashFlowProjection {
	points: CashFlowPoint[];
	/** The first day with the lowest balance (today when nothing goes out). */
	lowest: { date: string; balanceMinor: number };
}

const DAY = 86_400_000;
export const addDays = (date: string, days: number): string =>
	new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

/**
 * Projects `days` days after `today`. `pending` is money already due but not recorded yet (it
 * leaves today); flows count from tomorrow on, since today's dates are pending or recorded.
 */
export function projectCashFlow(input: {
	today: string;
	days: number;
	startMinor: number;
	flows: readonly RecurringFlow[];
	pending?: readonly CashFlowEvent[];
	/** One-off movements on given days (e.g. a simulated purchase); outside the range: ignored. */
	extra?: readonly DatedCashFlowEvent[];
}): CashFlowProjection {
	const { today, days, startMinor, flows, pending = [], extra = [] } = input;
	if (!Number.isInteger(days) || days < 0) throw new RangeError('days must be a whole number ≥ 0');

	const byDate = new Map<string, CashFlowEvent[]>();
	const add = (date: string, event: CashFlowEvent) => {
		const list = byDate.get(date);
		if (list) list.push(event);
		else byDate.set(date, [event]);
	};
	for (const event of pending) add(today, event);
	const from = addDays(today, 1);
	const to = addDays(today, days + 1);
	for (const { date, ...event } of extra) if (date >= today && date < to) add(date, event);
	for (const flow of flows) {
		for (const date of occurrences(flow.schedule, from, to)) {
			if (flow.except?.includes(date)) continue;
			add(date, { id: flow.id, label: flow.label, amountMinor: flow.amountMinor });
		}
	}

	const points: CashFlowPoint[] = [];
	let balance = startMinor;
	let lowest = { date: today, balanceMinor: Number.POSITIVE_INFINITY };
	for (let offset = 0; offset <= days; offset++) {
		const date = addDays(today, offset);
		// Income first, then expenses, in a stable order: the list reads like a statement.
		const events = (byDate.get(date) ?? []).sort(
			(a, b) => b.amountMinor - a.amountMinor || a.label.localeCompare(b.label)
		);
		balance += events.reduce((sum, event) => sum + event.amountMinor, 0);
		points.push({ date, balanceMinor: balance, events });
		if (balance < lowest.balanceMinor) lowest = { date, balanceMinor: balance };
	}
	return { points, lowest };
}

/** Income recorded for a recurring flow (the day the money actually arrived). */
export interface ReceivedIncome {
	flowId: string;
	date: string;
}

/** How far a payment can land from its scheduled date and still count as that payment. */
export const PAYDAY_TOLERANCE_DAYS = 7;

/**
 * The last day income arrived, on or before `today`, looking back up to `lookbackDays` (so a
 * quarterly bonus from long ago doesn't count). Each scheduled income date counts on the day it
 * was actually recorded when that's within a week of it (salaries paid early on a Friday, or
 * late), else on its scheduled date. Null when there's none.
 */
export function lastPayday(
	flows: readonly RecurringFlow[],
	today: string,
	received: readonly ReceivedIncome[] = [],
	lookbackDays = 92
): string | null {
	const from = addDays(today, -lookbackDays);
	// Dates a little ahead too: a payment due next week may already be in.
	const scheduleFrom = addDays(from, -PAYDAY_TOLERANCE_DAYS);
	const scheduleTo = addDays(today, PAYDAY_TOLERANCE_DAYS + 1);
	const days = (a: string, b: string) =>
		Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;
	let last: string | null = null;
	for (const flow of flows) {
		if (flow.amountMinor <= 0) continue;
		const arrivals = received.filter((r) => r.flowId === flow.id && r.date <= today);
		// A week before the item starts too: its first payment may have come in before it was set
		// up (counted only if it was recorded).
		const { startsOn } = flow.schedule;
		const early = { ...flow.schedule, startsOn: addDays(startsOn, -PAYDAY_TOLERANCE_DAYS) };
		for (const due of occurrences(early, scheduleFrom, scheduleTo)) {
			const match = arrivals
				.filter((r) => days(r.date, due) <= PAYDAY_TOLERANCE_DAYS)
				.sort((a, b) => days(a.date, due) - days(b.date, due))[0];
			if (due < startsOn && !match) continue;
			const date = match?.date ?? due;
			if (date > today || date < from) continue;
			if (last === null || date > last) last = date;
		}
	}
	return last;
}

export interface DatedCashFlowEvent extends CashFlowEvent {
	date: string;
}

/**
 * What actually happened from `from` to the day before `today`: the balance at the end of each
 * day, walked from `openingMinor` (the balance before `from`) through recorded movements.
 * Movements from `today` on are left for the projection.
 */
export function cashFlowHistory(input: {
	from: string;
	today: string;
	openingMinor: number;
	movements: readonly DatedCashFlowEvent[];
}): CashFlowPoint[] {
	const { from, today, openingMinor, movements } = input;
	const byDate = new Map<string, CashFlowEvent[]>();
	for (const { date, ...event } of movements) {
		if (date < from || date >= today) continue;
		const list = byDate.get(date);
		if (list) list.push(event);
		else byDate.set(date, [event]);
	}
	const points: CashFlowPoint[] = [];
	let balance = openingMinor;
	for (let date = from; date < today; date = addDays(date, 1)) {
		const events = (byDate.get(date) ?? []).sort(
			(a, b) => b.amountMinor - a.amountMinor || a.label.localeCompare(b.label)
		);
		balance += events.reduce((sum, event) => sum + event.amountMinor, 0);
		points.push({ date, balanceMinor: balance, events });
	}
	return points;
}

/**
 * The default cushion: 10% of the monthly fixed expenses, rounded to whole currency units (no
 * centavos in a target people keep in mind).
 */
export function defaultCushionMinor(monthlyExpensesMinor: number, minorUnit: number): number {
	const unit = 10 ** minorUnit;
	return Math.round(Math.abs(monthlyExpensesMinor) / 10 / unit) * unit;
}
