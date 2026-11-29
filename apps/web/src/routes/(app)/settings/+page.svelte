<script lang="ts">
	import { onMount } from 'svelte';
	import IconLanguage from '~icons/material-symbols/language';
	import IconAi from '~icons/material-symbols/neurology-outline';
	import IconMoney from '~icons/material-symbols/payments-outline';
	import IconDevice from '~icons/material-symbols/my-location-outline';
	import { SUPPORTED_CURRENCIES } from '@savesphere/contracts';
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

	// svelte-ignore state_referenced_locally
	let baseCurrency = $state(data.settings.baseCurrency);
	// svelte-ignore state_referenced_locally
	let timezone = $state(data.settings.timezone);
	const currencyNames = new Intl.DisplayNames([getLocale()], { type: 'currency' });
	const currencyItems = SUPPORTED_CURRENCIES.map(({ code }) => ({
		value: code,
		label: `${code} · ${currencyNames.of(code) ?? code}`
	}));

	/** "Bogota (America) · GMT-5", city first so typing a letter jumps to it. */
	const zoneLabel = (zone: string) => {
		const parts = zone.split('/');
		const city = (parts.pop() ?? zone).replaceAll('_', ' ');
		const area = parts.join(' / ').replaceAll('_', ' ');
		const offset = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' })
			.formatToParts(new Date())
			.find((part) => part.type === 'timeZoneName')?.value;
		return `${city}${area ? ` (${area})` : ''}${offset ? ` · ${offset}` : ''}`;
	};
	const timezoneItems = $derived(
		[...new Set([...Intl.supportedValuesOf('timeZone'), data.settings.timezone])]
			.map((zone) => ({ value: zone, label: zoneLabel(zone) }))
			.sort((a, b) => a.label.localeCompare(b.label, getLocale()))
	);
	// Only the browser knows the device's zone; the server's would be wrong.
	let deviceZone = $state<string | null>(null);
	onMount(() => {
		deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
	});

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

{#if page.url.searchParams.has('saved') && !form}
	<p role="status" class="mb-6 rounded-2xl bg-primary-fixed px-4 py-3 text-label-lg text-primary">
		{m.settings_saved()}
	</p>
{/if}

{#snippet formError(action: 'locale' | 'money')}
	{#if form?.action === action}
		<FormError
			message={form.error === 'invalid' ? m.settings_error_invalid() : m.settings_error()}
		/>
	{/if}
{/snippet}

<div class="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
	<div class="space-y-6">
		<section class="card" aria-labelledby="settings-locale">
			<div class="mb-1 flex items-center gap-2">
				<IconLanguage class="size-6 text-primary" aria-hidden="true" />
				<h2 id="settings-locale" class="text-headline-md">{m.settings_locale_title()}</h2>
			</div>
			<p class="mb-5 text-body-sm text-on-surface-variant">{m.settings_locale_intro()}</p>

			<!-- No `enhance`: a full page load renders everything in the new language. -->
			<form method="POST" action="?/locale" class="space-y-4">
				{@render formError('locale')}
				<div class="grid gap-4 sm:grid-cols-2">
					<label class="block space-y-1">
						<span class="text-label-lg">{m.settings_language()}</span>
						<Select
							name="language"
							items={locales.map((code) => ({
								value: code,
								label: languageName(code),
								lang: code
							}))}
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

				<div class="flex justify-end">
					<button
						type="submit"
						class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 sm:w-auto"
					>
						{m.settings_save()}
					</button>
				</div>
			</form>
		</section>

		<section class="card" aria-labelledby="settings-money">
			<div class="mb-1 flex items-center gap-2">
				<IconMoney class="size-6 text-primary" aria-hidden="true" />
				<h2 id="settings-money" class="text-headline-md">{m.settings_money_title()}</h2>
			</div>
			<p class="mb-5 text-body-sm text-on-surface-variant">{m.settings_money_intro()}</p>

			<form method="POST" action="?/money" class="space-y-4">
				{@render formError('money')}
				<div class="grid gap-4 sm:grid-cols-2">
					<label class="block space-y-1">
						<span class="text-label-lg">{m.settings_base_currency()}</span>
						<Select name="baseCurrency" items={currencyItems} bind:value={baseCurrency} />
						<span class="block text-body-sm text-on-surface-variant">
							{m.settings_base_currency_hint()}
						</span>
					</label>
					<label class="block space-y-1">
						<span class="text-label-lg">{m.settings_timezone_label()}</span>
						<Select name="timezone" items={timezoneItems} bind:value={timezone} />
						{#if deviceZone && deviceZone !== timezone}
							<button
								type="button"
								class="inline-flex items-center gap-1 rounded-lg py-1 text-label-lg text-primary hover:underline"
								onclick={() => (timezone = deviceZone ?? timezone)}
							>
								<IconDevice class="size-4" aria-hidden="true" />
								{m.settings_timezone_device({ timezone: zoneLabel(deviceZone) })}
							</button>
						{/if}
					</label>
				</div>
				<div class="flex justify-end">
					<button
						type="submit"
						class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 sm:w-auto"
					>
						{m.settings_save()}
					</button>
				</div>
			</form>
		</section>
	</div>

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
