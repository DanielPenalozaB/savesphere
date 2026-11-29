import { REGIONS, savedLocale } from '#lib/locale.ts';
import { isLocale, type Locale } from '#lib/paraglide/runtime.js';

/** Reads the language and region form: the UI language and an optional country. */
export function toLocaleSettings(data: FormData): { language: Locale; locale: string } | null {
	const language = data.get('language');
	const region = data.get('region') || undefined;
	if (!isLocale(language)) return null;
	if (region !== undefined && !(REGIONS as readonly unknown[]).includes(region)) return null;
	return { language, locale: savedLocale(language, region as string | undefined) };
}
