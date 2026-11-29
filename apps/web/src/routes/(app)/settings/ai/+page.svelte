<script lang="ts">
	import type { AiProviderCode } from '@savesphere/contracts';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconKey from '~icons/material-symbols/key-outline';
	import IconOn from '~icons/material-symbols/check-circle-outline';
	import IconOff from '~icons/material-symbols/block';
	import IconDelete from '~icons/material-symbols/delete-outline';
	import { resolve } from '$app/paths';
	import FormError from '#lib/components/form/form-error.svelte';
	import PasswordField from '#lib/components/form/password-field.svelte';
	import TextField from '#lib/components/form/text-field.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import Select from '#lib/components/ui/select.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const PROVIDERS: Record<AiProviderCode, string> = {
		anthropic: 'Anthropic',
		openai: 'OpenAI',
		google: 'Google',
		openai_compatible: m.ai_provider_compatible()
	};
	const providerItems = Object.entries(PROVIDERS).map(([value, label]) => ({ value, label }));

	// svelte-ignore state_referenced_locally
	let provider = $state(
		form?.action === 'save' && form.values ? form.values.provider : 'anthropic'
	);
	// svelte-ignore state_referenced_locally
	let baseUrl = $state(form?.action === 'save' && form.values ? form.values.baseUrl : '');
	let apiKey = $state('');
	let modelFast = $state('');
	let modelSmart = $state('');

	const disabledByUser = $derived(data.ai.reason === 'disabled_by_user');
	const status = $derived(
		data.ai.available
			? data.ai.source === 'instance'
				? m.ai_status_on_instance()
				: m.ai_status_on()
			: data.ai.reason === 'invalid_key'
				? m.ai_status_invalid_key()
				: disabledByUser
					? m.ai_locked_disabled_by_user()
					: m.ai_status_not_configured()
	);
	const saveError = $derived(
		form?.action === 'save' && 'error' in form
			? {
					invalid: m.ai_error_invalid(),
					base_url: m.ai_error_base_url(),
					rejected: m.ai_error_rejected(),
					generic: m.ai_error_generic()
				}[form.error ?? 'generic']
			: null
	);
	const dateFormat = $derived(new Intl.DateTimeFormat(data.locale, { dateStyle: 'medium' }));
</script>

<svelte:head>
	<title>{m.ai_settings_title()} · {m.app_name()}</title>
</svelte:head>

<a
	href={resolve('settings')}
	class="mb-4 inline-flex items-center gap-1 rounded-xl py-1 text-label-lg text-on-surface-variant hover:text-on-surface"
>
	<IconBack class="size-5" aria-hidden="true" />
	{m.nav_settings()}
</a>
<PageHeader title={m.ai_settings_title()} intro={m.ai_settings_intro()} />

<div class="grid max-w-4xl gap-6">
	<section class="card" aria-labelledby="ai-status">
		<div class="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
			<div class="flex items-start gap-3">
				<span
					class={[
						'flex size-10 shrink-0 items-center justify-center rounded-full',
						data.ai.available
							? 'text-on-tertiary-container bg-tertiary-container'
							: 'bg-surface-container-low text-on-surface-variant'
					]}
				>
					{#if data.ai.available}<IconOn class="size-6" aria-hidden="true" />{:else}<IconOff
							class="size-6"
							aria-hidden="true"
						/>{/if}
				</span>
				<div>
					<h2 id="ai-status" class="text-title-md">
						{data.ai.available ? m.ai_status_title_on() : m.ai_status_title_off()}
					</h2>
					<p class="text-body-sm text-on-surface-variant">{status}</p>
				</div>
			</div>
			{#if data.ai.available || disabledByUser}
				<form method="POST" action="?/toggle">
					<input type="hidden" name="enabled" value={disabledByUser ? 'true' : 'false'} />
					<button
						type="submit"
						class={[
							'w-full rounded-2xl px-5 py-2.5 text-label-lg transition sm:w-auto',
							disabledByUser
								? 'bg-primary-container text-on-primary hover:brightness-105'
								: 'bg-surface-container-low text-on-surface hover:bg-surface-container'
						]}
					>
						{disabledByUser ? m.ai_turn_on() : m.ai_turn_off()}
					</button>
				</form>
			{/if}
		</div>
		{#if (form?.action === 'toggle' || form?.action === 'remove') && 'error' in form}
			<div class="mt-4"><FormError message={m.ai_error_generic()} /></div>
		{/if}
	</section>

	{#if data.credentials.length > 0}
		<section class="card" aria-labelledby="ai-keys">
			<h2 id="ai-keys" class="mb-3 text-headline-md">{m.ai_keys_title()}</h2>
			<ul class="divide-y divide-surface-container">
				{#each data.credentials as credential (credential.id)}
					<li class="flex items-center gap-3 py-3">
						<IconKey class="size-5 shrink-0 text-primary" aria-hidden="true" />
						<div class="min-w-0 flex-1">
							<p class="flex flex-wrap items-center gap-2 text-title-sm">
								{PROVIDERS[credential.provider]}
								<span class="font-mono text-body-sm text-on-surface-variant">
									••••{credential.keyHint}
								</span>
								{#if credential.isPrimary}
									<span
										class="rounded-lg bg-primary-fixed px-2 py-0.5 text-label-sm text-on-primary-fixed-variant"
									>
										{m.ai_key_primary()}
									</span>
								{/if}
								{#if credential.status !== 'active'}
									<span
										class="rounded-lg bg-error-container px-2 py-0.5 text-label-sm text-on-error-container"
									>
										{m.ai_key_invalid()}
									</span>
								{/if}
							</p>
							<p class="truncate text-body-sm text-on-surface-variant">
								{credential.baseUrl ?? ''}
								{m.ai_key_added({ date: dateFormat.format(new Date(credential.createdAt)) })}
							</p>
						</div>
						<form method="POST" action="?/remove">
							<input type="hidden" name="id" value={credential.id} />
							<button
								type="submit"
								class="flex size-9 items-center justify-center rounded-xl text-on-surface-variant hover:bg-error-container hover:text-on-error-container"
								aria-label={m.ai_key_remove({ provider: PROVIDERS[credential.provider] })}
							>
								<IconDelete class="size-5" aria-hidden="true" />
							</button>
						</form>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<section class="card" aria-labelledby="ai-add">
		<h2 id="ai-add" class="text-headline-md">
			{data.credentials.length > 0 ? m.ai_add_another_title() : m.ai_add_title()}
		</h2>
		<p class="mb-5 text-body-sm text-on-surface-variant">{m.ai_add_intro()}</p>

		<!-- No `enhance`: the key never stays in the page after saving. -->
		<form method="POST" action="?/save" class="space-y-4" autocomplete="off">
			{#if saveError}<FormError message={saveError} />{/if}
			{#if form?.action === 'save' && 'saved' in form}
				<p role="status" class="rounded-2xl bg-primary-fixed px-4 py-3 text-label-lg text-primary">
					{m.ai_saved()}
				</p>
			{/if}
			<div class="grid gap-4 sm:grid-cols-2">
				<label class="block space-y-1">
					<span class="text-label-lg">{m.ai_provider()}</span>
					<Select
						name="provider"
						items={providerItems}
						bind:value={() => provider, (v) => (provider = v as AiProviderCode)}
					/>
				</label>
				<PasswordField
					label={m.ai_api_key()}
					name="apiKey"
					bind:value={apiKey}
					autocomplete="off"
					required
					hint={m.ai_api_key_hint()}
				/>
			</div>
			{#if provider === 'openai_compatible'}
				<TextField
					label={m.ai_base_url()}
					name="baseUrl"
					type="url"
					inputmode="url"
					placeholder="http://localhost:11434/v1"
					bind:value={baseUrl}
					required
					hint={m.ai_base_url_hint()}
				/>
			{/if}
			<details class="group rounded-2xl bg-surface-container-low px-4 py-3">
				<summary class="text-label-lg text-on-surface-variant">{m.ai_models_title()}</summary>
				<p class="mt-2 mb-3 text-body-sm text-on-surface-variant">{m.ai_models_intro()}</p>
				<div class="grid gap-4 sm:grid-cols-2">
					<TextField label={m.ai_model_fast()} name="modelFast" bind:value={modelFast} />
					<TextField label={m.ai_model_smart()} name="modelSmart" bind:value={modelSmart} />
				</div>
			</details>
			<div class="flex justify-end">
				<button
					type="submit"
					class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 sm:w-auto"
				>
					{m.ai_save()}
				</button>
			</div>
		</form>
	</section>
</div>
