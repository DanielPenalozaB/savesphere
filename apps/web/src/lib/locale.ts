import { isLocale, type Locale } from '#lib/paraglide/runtime.js';

/** Countries offered for number and date formats, as ISO 3166 codes. */
export const REGIONS = ['AR', 'BR', 'CA', 'CL', 'CO', 'ES', 'GB', 'MX', 'PE', 'US'] as const;

function parse(locale: string | undefined): Intl.Locale | null {
	if (!locale) return null;
	try {
		return new Intl.Locale(locale);
	} catch {
		return null;
	}
}

/** The country of a saved locale, e.g. "CO" for "es-CO"; undefined when it has none. */
export function regionOf(locale: string | undefined): string | undefined {
	return parse(locale)?.region;
}

/** The UI language of a saved locale ("es" for "es-CO"), or null when the app isn't translated to it. */
export function languageOf(locale: string | undefined): Locale | null {
	const language = parse(locale)?.language;
	return language && isLocale(language) ? language : null;
}

/** What Settings saves: the UI language and the country, e.g. "es-CO". */
export function savedLocale(language: Locale, region: string | undefined): string {
	return region ? `${language}-${region}` : language;
}

/**
 * The locale for numbers and dates: the UI language with the user's country, so a Spanish UI in
 * Colombia shows "$ 47.320.000", while words like month names stay in the UI language.
 */
export function formatLocale(uiLocale: string, saved: string | undefined): string {
	const region = regionOf(saved);
	return region ? `${uiLocale}-${region}` : uiLocale;
}
