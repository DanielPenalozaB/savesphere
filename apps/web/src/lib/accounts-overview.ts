import type { Account } from '@savesphere/contracts';
import { isDebt } from '#lib/account-terms.ts';

type Listed = Pick<Account, 'kind' | 'currency' | 'balanceMinor'>;

/** Money the user has (cash, savings…) apart from what they owe (cards, loans). */
export function splitByDebt<T extends Listed>(accounts: T[]): { available: T[]; debts: T[] } {
	return {
		available: accounts.filter((a) => !isDebt(a.kind)),
		debts: accounts.filter((a) => isDebt(a.kind))
	};
}

/** Sum of the balances in `currency`; accounts in other currencies are never converted. */
export function subtotalMinor(accounts: Listed[], currency: string): number {
	return accounts
		.filter((a) => a.currency === currency)
		.reduce((sum, a) => sum + a.balanceMinor, 0);
}
