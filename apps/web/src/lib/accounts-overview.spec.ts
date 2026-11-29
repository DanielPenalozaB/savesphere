import { describe, expect, it } from 'vitest';
import { splitByDebt, subtotalMinor } from './accounts-overview.ts';

const accounts = [
	{ kind: 'savings' as const, currency: 'COP', balanceMinor: 450_000_000 },
	{ kind: 'credit_card' as const, currency: 'COP', balanceMinor: -920_959_747 },
	{ kind: 'cash' as const, currency: 'USD', balanceMinor: 10_000 },
	{ kind: 'loan' as const, currency: 'COP', balanceMinor: -1_950_286_949 }
];

describe('accounts overview', () => {
	it('splits what the user has from what they owe', () => {
		const { available, debts } = splitByDebt(accounts);
		expect(available.map((a) => a.kind)).toEqual(['savings', 'cash']);
		expect(debts.map((a) => a.kind)).toEqual(['credit_card', 'loan']);
	});

	it('adds only the balances in the given currency', () => {
		expect(subtotalMinor(accounts, 'COP')).toBe(450_000_000 - 920_959_747 - 1_950_286_949);
		expect(subtotalMinor(accounts, 'USD')).toBe(10_000);
		expect(subtotalMinor([], 'COP')).toBe(0);
	});
});
