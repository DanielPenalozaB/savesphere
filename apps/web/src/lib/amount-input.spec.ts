import { describe, expect, it } from 'vitest';
import { formatAmountInput } from './amount-input.ts';
import { parseAmount } from './money.ts';

const typed = (raw: string, locale = 'es-CO', decimals = 2) =>
	formatAmountInput(raw, raw.length, locale, decimals);

describe('formatAmountInput', () => {
	it('groups thousands as the app shows money', () => {
		expect(typed('1234567').text).toBe('1.234.567');
		expect(typed('1234567', 'en-US').text).toBe('1,234,567');
		expect(typed('1234567,5').text).toBe('1.234.567,5');
	});

	it('drops anything but digits and the decimal symbol', () => {
		expect(typed('$ 12a3-4+').text).toBe('1.234');
		// In es-CO "." groups thousands, so typing it does nothing.
		expect(typed('12.5').text).toBe('125');
		expect(typed('12.5', 'en-US').text).toBe('12.5');
		expect(typed('1,2,3').text).toBe('1,23');
	});

	it("keeps at most the currency's decimals", () => {
		expect(typed('10,999').text).toBe('10,99');
		expect(typed('10,5', 'es-CO', 0).text).toBe('105');
	});

	it('tidies leading zeros', () => {
		expect(typed('007').text).toBe('7');
		expect(typed(',5')).toEqual({ text: '0,5', caret: 3 });
		expect(typed('').text).toBe('');
	});

	it('keeps the caret next to the digit just typed', () => {
		// "1.234|" → typed a 5 between 2 and 3: "1.2534" becomes "12.534", caret after the 5.
		expect(formatAmountInput('1.2534', 4, 'es-CO', 2)).toEqual({ text: '12.534', caret: 4 });
		// Deleting the 1 of "1.234": ".234" becomes "234" with the caret at the start.
		expect(formatAmountInput('.234', 0, 'es-CO', 2)).toEqual({ text: '234', caret: 0 });
	});

	it('produces text the server reads back exactly', () => {
		expect(parseAmount(typed('25000000,5').text, 'COP', 'es-CO')).toBe(2_500_000_050);
		expect(parseAmount(typed('1234.56', 'en-US').text, 'USD', 'en-US')).toBe(123_456);
	});
});
