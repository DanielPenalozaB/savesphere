import type { Cookies } from '@sveltejs/kit';
import { cookieMaxAge, cookieName, type Locale } from '#lib/paraglide/runtime.js';

/** Stores the UI language in the cookie Paraglide reads first; it applies from the next request. */
export function rememberLanguage(cookies: Cookies, language: Locale): void {
	cookies.set(cookieName, language, {
		path: '/',
		maxAge: cookieMaxAge,
		// Paraglide's browser runtime reads it too.
		httpOnly: false,
		sameSite: 'lax'
	});
}
