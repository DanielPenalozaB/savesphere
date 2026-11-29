import { SUPPORTED_CURRENCIES } from '@savesphere/contracts';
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

const isTimeZone = (zone: string) => {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: zone });
		return true;
	} catch {
		return false;
	}
};

/** Reads the money and time form: the main currency and an IANA time zone. */
export function toMoneySettings(data: FormData): { baseCurrency: string; timezone: string } | null {
	const baseCurrency = data.get('baseCurrency');
	const timezone = data.get('timezone');
	if (typeof baseCurrency !== 'string' || typeof timezone !== 'string') return null;
	if (!SUPPORTED_CURRENCIES.some((c) => c.code === baseCurrency)) return null;
	if (!timezone || !isTimeZone(timezone)) return null;
	return { baseCurrency, timezone };
}
