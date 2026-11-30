import type { CadenceInput, RecurringItem } from '@savesphere/contracts';
import { occurrences } from '@savesphere/core';
import { m } from '#lib/paraglide/messages.js';

function monthNames(months: number[], locale: string): string {
	const format = new Intl.DateTimeFormat(locale, { month: 'long', timeZone: 'UTC' });
	const names = months.map((month) => format.format(new Date(Date.UTC(2026, month - 1, 1))));
	return new Intl.ListFormat(locale, { type: 'conjunction' }).format(names);
}

function weekdayName(weekday: number, locale: string): string {
	// 2026-11-01 is a Sunday.
	return new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
		new Date(Date.UTC(2026, 10, 1 + weekday))
	);
}

/** "first", "second"… "last": the position of a weekday in the month. */
export function weekOfMonthName(week: 1 | 2 | 3 | 4 | -1): string {
	return {
		1: m.recurring_week_1,
		2: m.recurring_week_2,
		3: m.recurring_week_3,
		4: m.recurring_week_4,
		[-1]: m.recurring_week_last
	}[week]();
}

/** "Monthly · day 5", "Monthly · last Friday", "Every 3 months · day 10", "June and December · day 20", "Weekly · Friday". */
export function cadenceLabel(cadence: CadenceInput, locale: string): string {
	if (cadence.frequency === 'weekly') {
		const day = weekdayName(cadence.weekday, locale);
		return cadence.interval === 1
			? m.recurring_cadence_weekly({ day })
			: m.recurring_cadence_every_weeks({ count: cadence.interval, day });
	}
	if (cadence.frequency === 'monthly' && 'weekOfMonth' in cadence) {
		const position = weekOfMonthName(cadence.weekOfMonth);
		const day = weekdayName(cadence.weekday, locale);
		return cadence.interval === 1
			? m.recurring_cadence_monthly_position({ position, day })
			: m.recurring_cadence_every_months_position({ count: cadence.interval, position, day });
	}
	if (cadence.frequency === 'monthly') {
		return cadence.interval === 1
			? m.recurring_cadence_monthly({ day: cadence.dayOfMonth })
			: m.recurring_cadence_every_months({ count: cadence.interval, day: cadence.dayOfMonth });
	}
	const months = monthNames(
		[...cadence.months].sort((a, b) => a - b),
		locale
	);
	return cadence.interval === 1
		? m.recurring_cadence_yearly({ months, day: cadence.dayOfMonth })
		: m.recurring_cadence_every_years({
				count: cadence.interval,
				months,
				day: cadence.dayOfMonth
			});
}

export interface RecurringTotals {
	/** Average per month of the active expenses / incomes, in `currency`. */
	expensesMinor: number;
	incomeMinor: number;
	/** Expenses as a share of income, in tenths of a percent; null without income. */
	permilleOfIncome: number | null;
	/** Items in other currencies, left out of the totals. */
	skipped: number;
}

/** Totals in one currency (amounts are never converted). Paused and ended items don't count. */
export function recurringTotals(
	items: readonly RecurringItem[],
	currency: string
): RecurringTotals {
	let expenses = 0n;
	let income = 0n;
	let skipped = 0;
	for (const item of items) {
		if (item.paused || item.nextOn === null) continue;
		if (item.currency !== currency) {
			skipped++;
			continue;
		}
		if (item.kind === 'expense') expenses += BigInt(item.monthlyEquivalentMinor);
		else income += BigInt(item.monthlyEquivalentMinor);
	}
	return {
		expensesMinor: Number(expenses),
		incomeMinor: Number(income),
		permilleOfIncome: income > 0n ? Number((expenses * 1000n) / income) : null,
		skipped
	};
}

export interface UpcomingCharge {
	item: RecurringItem;
	date: string;
}

/**
 * Dates active items fall on in [today, today + days), soonest first, without the ones already
 * recorded early or skipped.
 */
export function upcoming(
	items: readonly RecurringItem[],
	today: string,
	days: number
): UpcomingCharge[] {
	const end = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000)
		.toISOString()
		.slice(0, 10);
	return items
		.filter((item) => !item.paused)
		.flatMap((item) =>
			occurrences(
				{ cadence: item.cadence, startsOn: item.startsOn, endsOn: item.endsOn },
				today,
				end
			)
				.filter((date) => !item.handledAhead.includes(date))
				.map((date) => ({ item, date }))
		)
		.sort(
			(a, b) => a.date.localeCompare(b.date) || a.item.description.localeCompare(b.item.description)
		);
}
