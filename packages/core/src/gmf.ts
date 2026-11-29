/**
 * Colombia's financial transactions tax (GMF, "4x1000"): 4 per 1,000 of every withdrawal,
 * transfer or payment made from a savings or checking account, unless the account is the
 * holder's one exempt account.
 */

const GMF_PER_MILLE = 4n;

/** Account kinds whose outflows pay GMF. */
const GMF_KINDS: ReadonlySet<string> = new Set(['checking', 'savings']);

/** GMF on an outflow of `amountMinor` (sign ignored), rounded half up to a whole minor unit. */
export function gmfMinor(amountMinor: number): number {
	const amount = BigInt(Math.abs(amountMinor));
	return Number((amount * GMF_PER_MILLE + 500n) / 1000n);
}

export function gmfApplies(account: { kind: string; gmfExempt: boolean }): boolean {
	return GMF_KINDS.has(account.kind) && !account.gmfExempt;
}

/**
 * Only one account per holder can be exempt. True when more than one active account is
 * marked exempt, so the app can warn (the rule isn't enforced: a mistake here is the user's
 * to fix with their bank).
 */
export function hasGmfExemptionConflict(
	accounts: readonly { gmfExempt: boolean; archivedAt?: string | null }[]
): boolean {
	return accounts.filter((a) => a.gmfExempt && !a.archivedAt).length > 1;
}
