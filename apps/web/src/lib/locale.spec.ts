import { describe, expect, it } from 'vitest';
import { formatLocale, languageOf, regionOf, savedLocale } from './locale.ts';

describe('locale', () => {
	it('formats in the UI language with the saved country', () => {
		expect(formatLocale('es', 'es-CO')).toBe('es-CO');
		expect(formatLocale('en', 'es-CO')).toBe('en-CO');
		expect(formatLocale('es', 'en-US')).toBe('es-US');
		expect(formatLocale('es', 'es')).toBe('es');
		expect(formatLocale('es', undefined)).toBe('es');
		expect(formatLocale('en', 'not a locale!')).toBe('en');
	});

	it('reads the language and country of a saved locale', () => {
		expect(languageOf('es-CO')).toBe('es');
		expect(languageOf('pt-BR')).toBeNull();
		expect(languageOf(undefined)).toBeNull();
		expect(regionOf('es-CO')).toBe('CO');
		expect(regionOf('en')).toBeUndefined();
	});

	it('saves the language with the country', () => {
		expect(savedLocale('es', 'CO')).toBe('es-CO');
		expect(savedLocale('en', undefined)).toBe('en');
	});
});
