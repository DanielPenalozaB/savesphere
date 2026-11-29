/**
 * Interest rates as integer parts per million of 1: 22.27 % = 222_700. Rates are not money, so
 * the compounding below uses floating point, rounded once to a whole ppm. Amounts that a rate
 * produces must still be computed and stored in integer minor units.
 */
export const RATE_PPM = 1_000_000;

/** Upper bound accepted for an annual rate (1000 %), enough for any real product. */
export const MAX_ANNUAL_RATE_PPM = 10 * RATE_PPM;

export class RateError extends Error {
	override readonly name = 'RateError';
}

function assertRate(ppm: number): void {
	if (!Number.isSafeInteger(ppm) || ppm < 0) {
		throw new RateError(`A rate must be a non-negative integer in ppm, got ${ppm}`);
	}
}

/** Effective annual rate (E.A.) → equivalent monthly rate (M.V.): i_mv = (1 + i_ea)^(1/12) − 1. */
export function monthlyFromAnnualPpm(annualPpm: number): number {
	assertRate(annualPpm);
	return Math.round(((1 + annualPpm / RATE_PPM) ** (1 / 12) - 1) * RATE_PPM);
}

/** Monthly rate (M.V.) → effective annual rate (E.A.): i_ea = (1 + i_mv)^12 − 1. */
export function annualFromMonthlyPpm(monthlyPpm: number): number {
	assertRate(monthlyPpm);
	return Math.round(((1 + monthlyPpm / RATE_PPM) ** 12 - 1) * RATE_PPM);
}
