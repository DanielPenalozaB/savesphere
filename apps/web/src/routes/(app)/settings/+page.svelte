<script lang="ts">
	import IconLanguage from '~icons/material-symbols/language';
	import IconAi from '~icons/material-symbols/neurology-outline';
	import IconRight from '~icons/material-symbols/chevron-right';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import { formatLocale, languageOf, REGIONS, regionOf, savedLocale } from '#lib/locale.ts';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, locales, type Locale } from '#lib/paraglide/runtime.js';
	import type { PageProps } from './$types';
	import Select from '#lib/components/ui/select.svelte';

	let { data, form }: PageProps = $props();

	// svelte-ignore state_referenced_locally
	let language: Locale = $state(languageOf(data.settings.locale) ?? getLocale());
	// svelte-ignore state_referenced_locally
	let region: string = $state(regionOf(data.settings.locale) ?? '');

	const capitalize = (text: string) => text.charAt(0).toLocaleUpperCase() + text.slice(1);
	/** Each language in its own words, so anyone can find theirs. */
	const languageName = (code: string) =>
		capitalize(new Intl.DisplayNames([code], { type: 'language' }).of(code) ?? code);
	const regionNames = new Intl.DisplayNames([getLocale()], { type: 'region' });
	const regions = [...REGIONS]
		.map((code) => ({ code, name: regionNames.of(code) ?? code }))
		.sort((a, b) => a.name.localeCompare(b.name, getLocale()));

	const preview = $derived.by(() => {
		const locale = formatLocale(language, savedLocale(language, region || undefined));
		return {
			money: formatMoney(123_456_789, data.settings.baseCurrency, locale),
			date: new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(new Date())
		};
	});
</script>

<svelte:head>
	<title>{m.nav_settings()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.nav_settings()} intro={m.settings_intro()} />

<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
	<section class="card" aria-labelledby="settings-locale">
		<div class="mb-1 flex items-center gap-2">
			<IconLanguage class="size-6 text-primary" aria-hidden="true" />
			<h2 id="settings-locale" class="text-headline-md">{m.settings_locale_title()}</h2>
		</div>
		<p class="mb-5 text-body-sm text-on-surface-variant">{m.settings_locale_intro()}</p>

		<!-- No `enhance`: a full page load renders everything in the new language. -->
		<form method="POST" action="?/locale" class="space-y-4">
			{#if form?.error}
				<FormError
					message={form.error === 'invalid' ? m.settings_error_invalid() : m.settings_error()}
				/>
			{:else if page.url.searchParams.has('saved')}
				<p role="status" class="rounded-2xl bg-primary-fixed px-4 py-3 text-label-lg text-primary">
					{m.settings_saved()}
				</p>
			{/if}
			<div class="grid gap-4 sm:grid-cols-2">
				<label class="block space-y-1">
					<span class="text-label-lg">{m.settings_language()}</span>
					<Select
						name="language"
						items={locales.map((code) => ({ value: code, label: languageName(code), lang: code }))}
						bind:value={() => language, (v) => (language = v as Locale)}
					/>
				</label>
				<label class="block space-y-1">
					<span class="text-label-lg">{m.settings_region()}</span>
					<Select
						name="region"
						items={[
							{ value: '', label: m.settings_region_none() },
							...regions.map((r) => ({ value: r.code, label: r.name }))
						]}
						bind:value={region}
					/>
				</label>
			</div>

			<div class="rounded-2xl bg-surface-container-low p-4" aria-live="polite">
				<p class="text-label-md text-on-surface-variant">{m.settings_preview()}</p>
				<p class="mt-1 font-mono text-title-sm" data-testid="preview-money">{preview.money}</p>
				<p class="text-body-md text-on-surface-variant">{preview.date}</p>
			</div>

			<div class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
				<p class="text-body-sm text-on-surface-variant">
					{m.settings_timezone({ timezone: data.settings.timezone })}
				</p>
				<button
					type="submit"
					class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 sm:w-auto"
				>
					{m.settings_save()}
				</button>
			</div>
		</form>
	</section>

	<nav aria-label={m.nav_settings()} class="self-start card p-2">
		<a
			href={resolve('settings/ai')}
			class="flex items-center gap-3 rounded-2xl p-3 transition hover:bg-surface-container-low"
		>
			<IconAi class="size-6 text-primary" aria-hidden="true" />
			<span class="flex-1">
				<span class="block text-title-sm">{m.ai_settings_title()}</span>
				<span class="block text-body-sm text-on-surface-variant">{m.settings_ai_hint()}</span>
			</span>
			<IconRight class="size-5 text-on-surface-variant" aria-hidden="true" />
		</a>
	</nav>
</div>
