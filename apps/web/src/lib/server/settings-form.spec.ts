import { describe, expect, it } from 'vitest';
import { toLocaleSettings } from './settings-form.ts';

const form = (fields: Record<string, string>) => {
	const data = new FormData();
	for (const [key, value] of Object.entries(fields)) data.set(key, value);
	return data;
};

describe('toLocaleSettings', () => {
	it('saves the language with the country', () => {
		expect(toLocaleSettings(form({ language: 'es', region: 'CO' }))).toEqual({
			language: 'es',
			locale: 'es-CO'
		});
		expect(toLocaleSettings(form({ language: 'en', region: '' }))).toEqual({
			language: 'en',
			locale: 'en'
		});
	});

	it('rejects languages and countries the app does not offer', () => {
		expect(toLocaleSettings(form({ language: 'pt', region: 'BR' }))).toBeNull();
		expect(toLocaleSettings(form({ language: 'es', region: 'XX' }))).toBeNull();
		expect(toLocaleSettings(form({}))).toBeNull();
	});
});
