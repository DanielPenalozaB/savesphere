// Fails when the message files drift apart: every locale must have the base locale's keys, the
// same {placeholders} in each message, and no empty text. Run by `pnpm lint`.
import { readFileSync } from 'node:fs';

const settings = JSON.parse(
	readFileSync(new URL('../project.inlang/settings.json', import.meta.url))
);
const load = (locale) =>
	JSON.parse(readFileSync(new URL(`../messages/${locale}.json`, import.meta.url), 'utf8'));

/** @param {unknown} message */
const placeholders = (message) =>
	[...new Set(JSON.stringify(message).match(/\{[^{}]+\}/g) ?? [])].sort().join(' ');

const base = settings.baseLocale;
const reference = load(base);
const problems = [];
const keys = (messages) => Object.keys(messages).filter((key) => key !== '$schema');

for (const locale of settings.locales) {
	const messages = load(locale);
	for (const key of keys(messages)) {
		const value = messages[key];
		if (typeof value === 'string' && !value.trim()) problems.push(`${locale}: "${key}" is empty`);
		if (locale === base) continue;
		if (!(key in reference)) problems.push(`${locale}: "${key}" is not in ${base}.json`);
		else if (placeholders(value) !== placeholders(reference[key])) {
			problems.push(
				`${locale}: "${key}" has "${placeholders(value)}", ${base} has "${placeholders(reference[key])}"`
			);
		}
	}
	if (locale === base) continue;
	for (const key of keys(reference)) {
		if (!(key in messages)) problems.push(`${locale}: "${key}" is missing`);
	}
}

if (problems.length) {
	console.error(`Message files are out of sync:\n  ${problems.join('\n  ')}`);
	process.exit(1);
}
console.log(
	`Messages in sync: ${keys(reference).length} keys × ${settings.locales.length} locales.`
);
