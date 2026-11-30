/**
 * Recurring schedules for bills, subscriptions and income, on calendar dates ("YYYY-MM-DD").
 * Stored as a small, documented subset of RFC 5545 RRULE:
 *
 * - `FREQ=WEEKLY;INTERVAL=n;BYDAY=MO`: every n weeks on a weekday
 * - `FREQ=MONTHLY;INTERVAL=n;BYMONTHDAY=d`: every n months on day d
 * - `FREQ=MONTHLY;INTERVAL=n;BYDAY=-1FR`: every n months on a weekday by position (1st–4th,
 *   or -1 for the last), e.g. a salary paid on the last Friday
 * - `FREQ=YEARLY;INTERVAL=n;BYMONTH=6,12;BYMONTHDAY=d`: on day d of the listed months
 *
 * Unlike RFC 5545, a day that doesn't exist in a month (31 in April) falls on its last day, as
 * banks bill it, instead of being skipped.
 */

export type Frequency = 'weekly' | 'monthly' | 'yearly';

export interface Cadence {
	frequency: Frequency;
	/** Every n weeks, months or years. */
	interval: number;
	/** Day of the month (yearly, and monthly on a fixed day), 1–31. */
	dayOfMonth?: number;
	/** Months of the year (yearly), 1–12. */
	months?: number[];
	/**
	 * Day of the week (weekly, and monthly by position): 0 = Sunday … 6 = Saturday.
	 */
	weekday?: number;
	/** Which `weekday` of the month (monthly by position): 1–4, or -1 for the last one. */
	weekOfMonth?: WeekOfMonth;
}

export type WeekOfMonth = 1 | 2 | 3 | 4 | -1;
const WEEKS_OF_MONTH: readonly number[] = [1, 2, 3, 4, -1];

export interface Schedule {
	cadence: Cadence;
	startsOn: string;
	endsOn?: string | null;
}

export class RecurrenceError extends Error {
	override readonly name = 'RecurrenceError';
}

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

function parseDate(date: string): Date {
	const match = DATE.exec(date);
	if (!match) throw new RecurrenceError(`Invalid date: ${date}`);
	return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

const iso = (date: Date) => date.toISOString().slice(0, 10);

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Day `day` of a month, clamped to its last day. `month` is 1–12 and may overflow. */
function dayInMonth(year: number, month: number, day: number): string {
	const normalized = new Date(Date.UTC(year, month - 1, 1));
	const y = normalized.getUTCFullYear();
	const m = normalized.getUTCMonth() + 1;
	return iso(new Date(Date.UTC(y, m - 1, Math.min(day, daysInMonth(y, m)))));
}

/** The `week`-th `weekday` of a month (-1: the last). `month` is 1–12 and may overflow. */
function weekdayInMonth(year: number, month: number, weekday: number, week: number): string {
	const first = new Date(Date.UTC(year, month - 1, 1));
	const y = first.getUTCFullYear();
	const m = first.getUTCMonth() + 1;
	if (week === -1) {
		const last = new Date(Date.UTC(y, m - 1, daysInMonth(y, m)));
		return iso(
			new Date(Date.UTC(y, m - 1, last.getUTCDate() - ((last.getUTCDay() - weekday + 7) % 7)))
		);
	}
	const offset = (weekday - first.getUTCDay() + 7) % 7;
	return iso(new Date(Date.UTC(y, m - 1, 1 + offset + (week - 1) * 7)));
}

const validWeekday = (weekday: number | undefined): weekday is number =>
	weekday !== undefined && Number.isInteger(weekday) && weekday >= 0 && weekday <= 6;

/** A monthly cadence by weekday position ("last Friday") rather than a day of the month. */
const byPosition = (cadence: Cadence) =>
	cadence.frequency === 'monthly' && cadence.weekOfMonth !== undefined;

/** Throws unless the cadence is complete and in range. */
export function assertCadence(cadence: Cadence): void {
	const { frequency, interval, dayOfMonth, months, weekday } = cadence;
	if (!Number.isInteger(interval) || interval < 1 || interval > 99) {
		throw new RecurrenceError('The interval must be between 1 and 99');
	}
	if (frequency === 'weekly') {
		if (!validWeekday(weekday)) {
			throw new RecurrenceError('A weekly cadence needs a weekday (0–6)');
		}
		return;
	}
	if (byPosition(cadence)) {
		if (!WEEKS_OF_MONTH.includes(cadence.weekOfMonth!) || !validWeekday(weekday)) {
			throw new RecurrenceError(
				'A monthly cadence by weekday needs a weekday (0–6) and its week (1–4, or -1 for the last)'
			);
		}
		return;
	}
	if (
		dayOfMonth === undefined ||
		!Number.isInteger(dayOfMonth) ||
		dayOfMonth < 1 ||
		dayOfMonth > 31
	) {
		throw new RecurrenceError('A monthly or yearly cadence needs a day of the month (1–31)');
	}
	if (frequency === 'yearly') {
		if (!months?.length || months.some((m) => !Number.isInteger(m) || m < 1 || m > 12)) {
			throw new RecurrenceError('A yearly cadence needs at least one month (1–12)');
		}
	}
}

export function toRrule(cadence: Cadence): string {
	assertCadence(cadence);
	const parts = [`FREQ=${cadence.frequency.toUpperCase()}`, `INTERVAL=${cadence.interval}`];
	if (cadence.frequency === 'weekly') parts.push(`BYDAY=${WEEKDAYS[cadence.weekday!]}`);
	if (byPosition(cadence)) {
		parts.push(`BYDAY=${cadence.weekOfMonth}${WEEKDAYS[cadence.weekday!]}`);
		return parts.join(';');
	}
	if (cadence.frequency === 'yearly') {
		parts.push(`BYMONTH=${[...new Set(cadence.months)].sort((a, b) => a - b).join(',')}`);
	}
	if (cadence.frequency !== 'weekly') parts.push(`BYMONTHDAY=${cadence.dayOfMonth}`);
	return parts.join(';');
}

export function fromRrule(rrule: string): Cadence {
	const fields = new Map(
		rrule.split(';').map((part) => {
			const [key = '', value = ''] = part.split('=');
			return [key.toUpperCase(), value] as const;
		})
	);
	const frequency = fields.get('FREQ')?.toLowerCase();
	if (frequency !== 'weekly' && frequency !== 'monthly' && frequency !== 'yearly') {
		throw new RecurrenceError(`Unsupported rule: ${rrule}`);
	}
	const cadence: Cadence = { frequency, interval: Number(fields.get('INTERVAL') ?? 1) };
	const byDay = fields.get('BYDAY') ?? '';
	const position = /^(-1|[1-4])([A-Z]{2})$/.exec(byDay);
	if (frequency === 'weekly') cadence.weekday = WEEKDAYS.indexOf(byDay);
	else if (frequency === 'monthly' && position) {
		cadence.weekOfMonth = Number(position[1]) as WeekOfMonth;
		cadence.weekday = WEEKDAYS.indexOf(position[2]!);
	} else cadence.dayOfMonth = Number(fields.get('BYMONTHDAY'));
	if (frequency === 'yearly') cadence.months = (fields.get('BYMONTH') ?? '').split(',').map(Number);
	assertCadence(cadence);
	return cadence;
}

/**
 * Dates the schedule falls on in [from, to): never before `startsOn`, never after `endsOn`.
 * Capped at `limit` dates as a guard against huge ranges.
 */
export function occurrences(schedule: Schedule, from: string, to: string, limit = 1000): string[] {
	const { cadence, startsOn } = schedule;
	assertCadence(cadence);
	const lower = from > startsOn ? from : startsOn;
	const endsOn = schedule.endsOn ?? null;
	const upper = endsOn && endsOn < to ? nextDay(endsOn) : to;
	if (lower >= upper) return [];

	const result: string[] = [];
	const push = (date: string) => {
		if (date >= lower && date < upper && result.length < limit) result.push(date);
	};
	const start = parseDate(startsOn);

	if (cadence.frequency === 'weekly') {
		const offset = (cadence.weekday! - start.getUTCDay() + 7) % 7;
		const step = 7 * cadence.interval;
		const first = start.getTime() + offset * 86_400_000;
		// Jump close to `lower` instead of walking from the start.
		const skip = Math.max(
			0,
			Math.floor((parseDate(lower).getTime() - first) / (step * 86_400_000))
		);
		for (let t = first + skip * step * 86_400_000; ; t += step * 86_400_000) {
			const date = iso(new Date(t));
			if (date >= upper || result.length >= limit) break;
			push(date);
		}
		return result;
	}

	const startYear = start.getUTCFullYear();
	const startMonth = start.getUTCMonth() + 1;
	const lowerDate = parseDate(lower);
	if (cadence.frequency === 'monthly') {
		const elapsed =
			(lowerDate.getUTCFullYear() - startYear) * 12 + lowerDate.getUTCMonth() + 1 - startMonth;
		const firstStep = Math.max(0, Math.floor(elapsed / cadence.interval) - 1);
		for (let k = firstStep; ; k++) {
			const month = startMonth + k * cadence.interval;
			const date = byPosition(cadence)
				? weekdayInMonth(startYear, month, cadence.weekday!, cadence.weekOfMonth!)
				: dayInMonth(startYear, month, cadence.dayOfMonth!);
			if (date >= upper || result.length >= limit) break;
			push(date);
		}
		return result;
	}

	const months = [...new Set(cadence.months)].sort((a, b) => a - b);
	const firstStep = Math.max(
		0,
		Math.floor((lowerDate.getUTCFullYear() - startYear) / cadence.interval) - 1
	);
	for (let k = firstStep; ; k++) {
		const year = startYear + k * cadence.interval;
		if (dayInMonth(year, 1, 1) >= upper || result.length >= limit) break;
		for (const month of months) push(dayInMonth(year, month, cadence.dayOfMonth!));
	}
	return result;
}

function nextDay(date: string): string {
	return iso(new Date(parseDate(date).getTime() + 86_400_000));
}

/** The first date on or after `today`, or null once the schedule has ended. */
export function nextOccurrence(schedule: Schedule, today: string): string | null {
	const horizon = iso(new Date(parseDate(today).getTime() + 3 * 366 * 86_400_000));
	return occurrences(schedule, today, horizon, 1)[0] ?? null;
}

/**
 * What an amount billed on this cadence costs per month on average, in minor units, rounded
 * half up: weekly × 52 / 12, monthly / n, yearly × months / (12 n).
 */
export function monthlyEquivalentMinor(amountMinor: number, cadence: Cadence): number {
	assertCadence(cadence);
	const amount = BigInt(amountMinor);
	const interval = BigInt(cadence.interval);
	let numerator: bigint;
	let denominator: bigint;
	if (cadence.frequency === 'weekly') {
		numerator = amount * 52n;
		denominator = 12n * interval;
	} else if (cadence.frequency === 'monthly') {
		numerator = amount;
		denominator = interval;
	} else {
		numerator = amount * BigInt(new Set(cadence.months).size);
		denominator = 12n * interval;
	}
	return Number((numerator * 2n + denominator) / (denominator * 2n));
}
