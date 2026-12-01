import type { Payslip } from '@savesphere/contracts';
import { formatMoney } from '#lib/money.ts';
import type { PayslipFormValues } from '#lib/server/payslip-form.ts';

/** A new payslip for `period`: one empty earning and one empty deduction to fill in. */
export function blankPayslip(period: string): PayslipFormValues {
	return {
		employer: '',
		period,
		lines: [
			{ kind: 'earning', label: '', amount: '' },
			{ kind: 'deduction', label: '', amount: '' }
		]
	};
}

/** A saved payslip as form values (amounts as typed), optionally for another month (a copy). */
export function payslipToValues(
	payslip: Payslip,
	locale: string,
	period = payslip.period
): PayslipFormValues {
	return {
		employer: payslip.employer ?? '',
		period,
		lines: payslip.lines.map((line) => ({
			kind: line.kind,
			label: line.label,
			amount: formatMoney(line.amountMinor, payslip.currency, locale, { plain: true })
		}))
	};
}
