import { RATE_PPM } from '@savesphere/core';

/** ppm per percentage point: 1 % = 10 000 ppm. */
const PPM_PER_PERCENT = RATE_PPM / 100;
const MAX_DECIMALS = 4;

/**
 * Parses a percentage typed by the user ("22,27" in es, "22.27" in en, an optional "%") into
 * ppm without floats: "22.27" → 222 700. Returns null for anything else, including more than
 * four decimals.
 */
export function parseRatePercent(input: string, locale: string): number | null {
	const decimal =
		new Intl.NumberFormat(locale).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ??
		'.';
	let text = input.trim().replace(/[\s\u00a0%]/g, '');
	if (decimal !== '.') text = text.replace(decimal, '.');
	const match = /^(\d+)(?:\.(\d+))?$/.exec(text);
	if (!match) return null;
	const [, whole = '0', fraction = ''] = match;
	if (fraction.length > MAX_DECIMALS) return null;
	const ppm = Number(whole) * PPM_PER_PERCENT + Number(fraction.padEnd(MAX_DECIMALS, '0'));
	return Number.isSafeInteger(ppm) ? ppm : null;
}

/** ppm → "22.27 %" for display (a rate, not money, so a float is fine here). */
export function formatRatePercent(ppm: number, locale: string): string {
	return new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 2 }).format(
		ppm / RATE_PPM
	);
}

/** ppm → the plain number a form field shows ("22,27" in es). */
export function rateInputValue(ppm: number, locale: string): string {
	return new Intl.NumberFormat(locale, {
		maximumFractionDigits: MAX_DECIMALS,
		useGrouping: false
	}).format(ppm / PPM_PER_PERCENT);
}
