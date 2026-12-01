/**
 * Payslips ("desprendibles"): what an employer paid (earnings) and withheld (deductions), in
 * minor units. The net is what should arrive; the movement it explains is what did.
 */

export interface PayslipLine {
	kind: 'earning' | 'deduction';
	label: string;
	/** Always positive: the kind says which way it goes. */
	amountMinor: number;
}

export interface PayslipTotals {
	earningsMinor: number;
	deductionsMinor: number;
	/** Earnings minus deductions. */
	netMinor: number;
}

export function payslipTotals(lines: readonly PayslipLine[]): PayslipTotals {
	let earnings = 0n;
	let deductions = 0n;
	for (const line of lines) {
		if (!Number.isSafeInteger(line.amountMinor) || line.amountMinor <= 0) {
			throw new RangeError(`A payslip line must be a positive whole amount: ${line.label}`);
		}
		if (line.kind === 'earning') earnings += BigInt(line.amountMinor);
		else deductions += BigInt(line.amountMinor);
	}
	return {
		earningsMinor: Number(earnings),
		deductionsMinor: Number(deductions),
		netMinor: Number(earnings - deductions)
	};
}

/**
 * Adds up lines by kind and label (trimmed, case-insensitive, first spelling kept), largest
 * first: e.g. how much went to health or pension across a year's payslips.
 */
export function sumByLabel(
	lines: readonly PayslipLine[]
): { kind: PayslipLine['kind']; label: string; amountMinor: number }[] {
	const totals = new Map<string, { kind: PayslipLine['kind']; label: string; amount: bigint }>();
	for (const line of lines) {
		const key = `${line.kind}|${line.label.trim().toLocaleLowerCase()}`;
		const entry = totals.get(key);
		if (entry) entry.amount += BigInt(line.amountMinor);
		else
			totals.set(key, {
				kind: line.kind,
				label: line.label.trim(),
				amount: BigInt(line.amountMinor)
			});
	}
	return [...totals.values()]
		.sort((a, b) =>
			b.amount > a.amount ? 1 : b.amount < a.amount ? -1 : a.label.localeCompare(b.label)
		)
		.map(({ kind, label, amount }) => ({ kind, label, amountMinor: Number(amount) }));
}
