import type { PayslipLine, PutPayslipInput } from '@savesphere/contracts';
import { parseAmount } from '#lib/money.ts';

export type PayslipFormError = 'lines' | 'period';

/** A line as typed, kept to show the form again after an error. */
export interface PayslipFormLine {
	kind: PayslipLine['kind'];
	label: string;
	amount: string;
}

export interface PayslipFormValues {
	employer: string;
	period: string;
	lines: PayslipFormLine[];
}

const text = (value: FormDataEntryValue | null) => (typeof value === 'string' ? value.trim() : '');

/** Reads the form: `earning_label`/`earning_amount` (and the same for deductions), in order. */
export function readPayslipForm(data: FormData): PayslipFormValues {
	const lines = (['earning', 'deduction'] as const).flatMap((kind) => {
		const labels = data.getAll(`${kind}_label`).map(text);
		const amounts = data.getAll(`${kind}_amount`).map(text);
		return labels.map((label, index) => ({ kind, label, amount: amounts[index] ?? '' }));
	});
	return {
		employer: text(data.get('employer')),
		period: text(data.get('period')),
		// Rows left completely empty are ignored.
		lines: lines.filter((line) => line.label !== '' || line.amount !== '')
	};
}

/** Validates the form and turns it into a request; amounts in the deposit's currency. */
export function toPayslipInput(
	values: PayslipFormValues,
	{ currency, locale }: { currency: string; locale: string }
): { input: PutPayslipInput } | { error: PayslipFormError } {
	if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(values.period)) return { error: 'period' };
	const lines: PayslipLine[] = [];
	for (const line of values.lines) {
		const amountMinor = parseAmount(line.amount, currency, locale);
		if (!line.label || amountMinor === null || amountMinor <= 0) return { error: 'lines' };
		lines.push({ kind: line.kind, label: line.label.slice(0, 80), amountMinor });
	}
	if (!lines.some((line) => line.kind === 'earning')) return { error: 'lines' };
	return {
		input: { employer: values.employer.slice(0, 80) || null, period: values.period, lines }
	};
}
