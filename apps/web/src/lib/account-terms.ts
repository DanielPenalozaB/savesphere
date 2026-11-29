import type { Account, AccountKind, AccountTerms } from '@savesphere/contracts';

export type TermField =
	| 'institution'
	| 'rate'
	| 'creditLimit'
	| 'cutoffDay'
	| 'paymentDueDay'
	| 'minimumPayment'
	| 'originalPrincipal'
	| 'termMonths'
	| 'disbursedOn'
	| 'allowsPrepayment';

/** The conditions each kind of account has, in form order. */
const FIELDS: Record<AccountKind, TermField[]> = {
	credit_card: [
		'institution',
		'rate',
		'creditLimit',
		'minimumPayment',
		'cutoffDay',
		'paymentDueDay'
	],
	loan: [
		'institution',
		'rate',
		'originalPrincipal',
		'disbursedOn',
		'termMonths',
		'minimumPayment',
		'cutoffDay',
		'paymentDueDay',
		'allowsPrepayment'
	],
	checking: ['institution', 'rate'],
	savings: ['institution', 'rate'],
	investment: ['institution', 'rate'],
	other: ['institution', 'rate'],
	cash: []
};

export function termFieldsFor(kind: AccountKind): readonly TermField[] {
	return FIELDS[kind];
}

/** Debts charge interest; everything else earns it. */
export const isDebt = (kind: AccountKind) => kind === 'credit_card' || kind === 'loan';

/** Only savings and checking accounts pay (or can be exempt from) the 4x1000. */
export const hasGmf = (kind: AccountKind) => kind === 'savings' || kind === 'checking';

/**
 * Credit still available on a card: the limit minus what is owed (balances of debts are
 * negative). Null without a limit.
 */
export function availableCreditMinor(account: Account, terms: AccountTerms | null): number | null {
	if (account.kind !== 'credit_card' || !terms?.creditLimitMinor) return null;
	return terms.creditLimitMinor + Math.min(0, account.balanceMinor);
}
