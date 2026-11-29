import { minorUnitOf } from '@savesphere/contracts';

interface Separators {
	group: string;
	decimal: string;
}

const separators = (locale: string): Separators => {
	const parts = new Intl.NumberFormat(locale).formatToParts(12345.6);
	return {
		group: parts.find((p) => p.type === 'group')?.value ?? ',',
		decimal: parts.find((p) => p.type === 'decimal')?.value ?? '.'
	};
};

/**
 * Formats an amount while it's typed: keeps only digits and the locale's decimal symbol (at most
 * one, with no more decimals than the currency has), and groups the thousands the way the app shows
 * money ("1234567,5" → "1.234.567,5" in es-CO). Also returns where the caret goes, so typing in the
 * middle of the number doesn't jump to the end.
 */
export function formatAmountInput(
	raw: string,
	caret: number,
	locale: string,
	maxDecimals: number
): { text: string; caret: number } {
	const { decimal } = separators(locale);
	let whole = '';
	let fraction = '';
	let hasDecimal = false;
	// Digits and decimal symbol before the caret: the caret goes back after the same count.
	let kept = 0;
	for (let i = 0; i < raw.length; i++) {
		const char = raw[i]!;
		let keep = false;
		if (/\d/.test(char)) {
			if (!hasDecimal) {
				whole += char;
				keep = true;
			} else if (fraction.length < maxDecimals) {
				fraction += char;
				keep = true;
			}
		} else if (char === decimal && !hasDecimal && maxDecimals > 0) {
			hasDecimal = true;
			keep = true;
		}
		if (keep && i < caret) kept++;
	}

	// "007" → "7", but "0,5" keeps its zero.
	const trimmed = whole.replace(/^0+(?=\d)/, '');
	kept = Math.max(0, kept - (whole.length - trimmed.length));
	// ",5" → "0,5": the added zero sits before anything the caret could be after.
	whole = trimmed || (hasDecimal ? '0' : '');
	if (hasDecimal && !trimmed && kept > 0) kept++;

	// Intl takes the digits as a string, so no amount is ever too long or rounded.
	const grouped = whole
		? new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(whole as unknown as number)
		: '';
	const text = grouped + (hasDecimal ? decimal + fraction : '');

	let position = 0;
	for (let seen = 0; position < text.length && seen < kept; position++) {
		if (/\d/.test(text[position]!) || text[position] === decimal) seen++;
	}
	return { text, caret: position };
}

/**
 * Svelte action for amount fields: `<input use:amountInput={{ locale, currency }} />`. Formats as
 * the user types or pastes, before any other listener reads the value.
 */
export function amountInput(
	input: HTMLInputElement,
	options: { locale: string; currency?: string }
) {
	let current = options;
	const apply = () => {
		const decimals = current.currency ? minorUnitOf(current.currency) : 2;
		const caret = input.selectionStart ?? input.value.length;
		const { text, caret: next } = formatAmountInput(input.value, caret, current.locale, decimals);
		if (text === input.value) return;
		input.value = text;
		if (document.activeElement === input) input.setSelectionRange(next, next);
	};
	input.addEventListener('input', apply, { capture: true });
	apply();
	return {
		update(next: { locale: string; currency?: string }) {
			current = next;
			apply();
		},
		destroy() {
			input.removeEventListener('input', apply, { capture: true });
		}
	};
}
