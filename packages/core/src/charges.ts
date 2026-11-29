/**
 * Recurring charges a financial product bills on its own: management fees and insurances.
 * Optional ones are "leaks": money the user can stop paying by calling the bank.
 */
export interface ProductCharge {
	monthlyMinor: number;
	mandatory: boolean;
	/** Set once the user cancelled it; cancelled charges cost nothing any more. */
	cancelledOn: string | null;
}

export interface ChargeCosts {
	monthlyMinor: number;
	annualMinor: number;
	/** The part of the monthly cost that can be cancelled. */
	avoidableMonthlyMinor: number;
	avoidableAnnualMinor: number;
}

export function chargeCosts(charges: readonly ProductCharge[]): ChargeCosts {
	let monthly = 0n;
	let avoidable = 0n;
	for (const charge of charges) {
		if (charge.cancelledOn) continue;
		monthly += BigInt(charge.monthlyMinor);
		if (!charge.mandatory) avoidable += BigInt(charge.monthlyMinor);
	}
	return {
		monthlyMinor: Number(monthly),
		annualMinor: Number(monthly * 12n),
		avoidableMonthlyMinor: Number(avoidable),
		avoidableAnnualMinor: Number(avoidable * 12n)
	};
}
