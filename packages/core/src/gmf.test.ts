import { describe, expect, it } from 'vitest';
import { gmfApplies, gmfMinor, hasGmfExemptionConflict } from './gmf.js';

describe('gmfMinor', () => {
	it('charges 4 per 1,000 of the amount moved, whatever its sign', () => {
		// COP 1,000,000.00 → COP 4,000.00
		expect(gmfMinor(100_000_000)).toBe(400_000);
		expect(gmfMinor(-100_000_000)).toBe(400_000);
		expect(gmfMinor(0)).toBe(0);
	});

	it('rounds half up to a whole minor unit', () => {
		expect(gmfMinor(125)).toBe(1); // 0.5
		expect(gmfMinor(124)).toBe(0); // 0.496
		expect(gmfMinor(375)).toBe(2); // 1.5
	});
});

describe('gmfApplies', () => {
	it('applies to savings and checking accounts that are not exempt', () => {
		expect(gmfApplies({ kind: 'savings', gmfExempt: false })).toBe(true);
		expect(gmfApplies({ kind: 'checking', gmfExempt: false })).toBe(true);
		expect(gmfApplies({ kind: 'savings', gmfExempt: true })).toBe(false);
		expect(gmfApplies({ kind: 'credit_card', gmfExempt: false })).toBe(false);
		expect(gmfApplies({ kind: 'cash', gmfExempt: false })).toBe(false);
	});
});

describe('hasGmfExemptionConflict', () => {
	it('flags more than one active exempt account', () => {
		expect(hasGmfExemptionConflict([{ gmfExempt: true }, { gmfExempt: false }])).toBe(false);
		expect(hasGmfExemptionConflict([{ gmfExempt: true }, { gmfExempt: true }])).toBe(true);
		expect(
			hasGmfExemptionConflict([
				{ gmfExempt: true },
				{ gmfExempt: true, archivedAt: '2026-01-01T00:00:00Z' }
			])
		).toBe(false);
		expect(hasGmfExemptionConflict([])).toBe(false);
	});
});
