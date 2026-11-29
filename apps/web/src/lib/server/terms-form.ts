import type {
	AccountKind,
	AccountTermsInput,
	ChargeKind,
	CreateAccountChargeInput
} from '@savesphere/contracts';
import { annualFromMonthlyPpm } from '@savesphere/core';
import { parseAmount } from '#lib/money.ts';
import { parseRatePercent } from '#lib/rates.ts';
import { termFieldsFor, type TermField } from '#lib/account-terms.ts';

export type TermsFormError = 'rate' | 'amount' | 'day' | 'term' | 'date';

const text = (data: FormData, name: string) => {
	const value = data.get(name);
	return typeof value === 'string' ? value.trim() : '';
};

/**
 * Reads the conditions form of an account. Only the fields that the account kind shows are
 * sent; the rest go as null, so switching a field off clears it. Rates typed as monthly (M.V.)
 * are stored as their effective annual equivalent (E.A.).
 */
export function toTermsInput(
	data: FormData,
	kind: AccountKind,
	currency: string,
	locale: string
): { input: AccountTermsInput } | { error: TermsFormError } {
	const fields = new Set<TermField>(termFieldsFor(kind));
	const input: AccountTermsInput = {};
	const field = (name: TermField) => (fields.has(name) ? text(data, name) : '');

	input.institution = field('institution').slice(0, 80) || null;

	const rate = field('rate');
	if (rate) {
		const ppm = parseRatePercent(rate, locale);
		if (ppm === null) return { error: 'rate' };
		const annual = text(data, 'rateType') === 'mv' ? annualFromMonthlyPpm(ppm) : ppm;
		if (annual > 10_000_000) return { error: 'rate' };
		input.annualRatePpm = annual;
	} else input.annualRatePpm = null;

	for (const name of ['creditLimit', 'minimumPayment', 'originalPrincipal'] as const) {
		const value = field(name);
		let minor: number | null = null;
		if (value) {
			minor = parseAmount(value, currency, locale);
			if (minor === null) return { error: 'amount' };
		}
		input[`${name}Minor`] = minor;
	}

	for (const name of ['cutoffDay', 'paymentDueDay'] as const) {
		const value = field(name);
		if (value && !/^(?:[1-9]|[12]\d|3[01])$/.test(value)) return { error: 'day' };
		input[name] = value ? Number(value) : null;
	}

	const term = field('termMonths');
	if (term && (!/^\d{1,3}$/.test(term) || Number(term) < 1 || Number(term) > 600)) {
		return { error: 'term' };
	}
	input.termMonths = term ? Number(term) : null;

	const disbursed = field('disbursedOn');
	if (disbursed && !/^\d{4}-\d{2}-\d{2}$/.test(disbursed)) return { error: 'date' };
	input.disbursedOn = disbursed || null;

	input.allowsPrepayment = fields.has('allowsPrepayment')
		? data.get('allowsPrepayment') === 'on'
		: null;
	return { input };
}

export type ChargeFormError = 'name' | 'amount';

const CHARGE_KINDS: ChargeKind[] = ['fee', 'insurance', 'other'];

export function toChargeInput(
	data: FormData,
	currency: string,
	locale: string
): { input: CreateAccountChargeInput } | { error: ChargeFormError } {
	const name = text(data, 'name').slice(0, 80);
	if (!name) return { error: 'name' };
	const monthlyMinor = parseAmount(text(data, 'amount'), currency, locale);
	if (monthlyMinor === null) return { error: 'amount' };
	const kind = CHARGE_KINDS.find((k) => k === text(data, 'kind')) ?? 'other';
	return { input: { name, kind, monthlyMinor, mandatory: data.get('mandatory') === 'on' } };
}
