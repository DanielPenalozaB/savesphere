<script lang="ts">
	import IconAdd from '~icons/material-symbols/add';
	import IconCheck from '~icons/material-symbols/check-circle-outline';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import IconList from '~icons/material-symbols/list-alt-outline';
	import IconWarning from '~icons/material-symbols/warning-outline';
	import { enhanced } from '#lib/enhance.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import ItemLines from '#lib/components/ledger/item-lines.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/** What the movement says was paid (expenses are negative entries). */
	const totalMinor = $derived(-data.tx.entries[0]!.amountMinor);
	const currency = $derived(
		data.accounts.find((a) => a.id === data.tx.entries[0]!.accountId)?.currency ?? 'COP'
	);
	const money = (minor: number) => formatMoney(minor, currency, data.locale);
	const fullDate = $derived(
		new Intl.DateTimeFormat(data.locale, {
			day: 'numeric',
			month: 'long',
			timeZone: data.settings.timezone
		})
	);

	// svelte-ignore state_referenced_locally
	let mode = $state<'view' | 'empty' | 'edit'>(
		form && 'lines' in form ? 'edit' : data.detail ? 'view' : 'empty'
	);
	let busy = $state(false);
	let sum = $state(0);
	const errors = { items: m.items_error, generic: m.items_error_generic };
</script>

<svelte:head>
	<title>{m.items_detail()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.items_detail()} intro={m.items_intro()} />

{#snippet check(itemsMinor: number)}
	{const difference = $derived(itemsMinor - totalMinor)}
	<div
		class="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-container-low px-4 py-3"
	>
		<span class="text-body-md text-on-surface-variant">
			{m.items_total()}
			<span class="font-display text-on-surface tabular-nums">{money(totalMinor)}</span>
		</span>
		{#if difference === 0}
			<span
				class="inline-flex items-center gap-1.5 rounded-full bg-tertiary-fixed px-3 py-1 text-label-lg text-tertiary"
			>
				<IconCheck class="size-5" aria-hidden="true" />{m.items_matches()}
			</span>
		{:else}
			<span
				class="inline-flex items-center gap-1.5 rounded-full bg-error-container px-3 py-1 text-label-lg text-on-error-container"
			>
				<IconWarning class="size-5" aria-hidden="true" />{m.items_difference({
					amount: formatMoney(difference, currency, data.locale, { signed: true })
				})}
			</span>
		{/if}
	</div>
{/snippet}

<section class="max-w-3xl card" aria-labelledby="items-title">
	<header class="mb-4 flex flex-wrap items-start justify-between gap-3">
		<div class="flex items-center gap-3">
			<span
				class="flex size-10 items-center justify-center rounded-full bg-primary-fixed text-primary"
			>
				<IconList class="size-5" aria-hidden="true" />
			</span>
			<div>
				<h2 id="items-title" class="text-title-lg">{data.tx.description || m.items_detail()}</h2>
				<p class="text-body-sm text-on-surface-variant">
					{fullDate.format(new Date(data.tx.occurredAt))} · {money(totalMinor)}
				</p>
			</div>
		</div>
		{#if data.detail && mode === 'view'}
			<div class="flex gap-1">
				<form
					method="POST"
					action="?/delete"
					{@attach enhanced(() => async ({ result, update }) => {
						if (result.type === 'success') {
							toast(m.items_deleted());
							mode = 'empty';
						}
						await update();
					})}
				>
					<button
						type="submit"
						class="rounded-xl px-3 py-1.5 text-label-lg text-error hover:bg-error-container"
					>
						{m.items_delete()}
					</button>
				</form>
				<button
					type="button"
					class="inline-flex items-center gap-1.5 rounded-xl bg-primary-container px-4 py-2 text-label-lg text-on-primary shadow-md shadow-primary-container/25 hover:brightness-105"
					onclick={() => (mode = 'edit')}
				>
					<IconEdit class="size-5" aria-hidden="true" />{m.items_edit()}
				</button>
			</div>
		{/if}
	</header>

	{#if data.detail && mode === 'view'}
		<table class="w-full text-body-md">
			<thead class="sr-only">
				<tr>
					<th scope="col">{m.items_product()}</th>
					<th scope="col">{m.items_line_total()}</th>
				</tr>
			</thead>
			<tbody>
				{#each data.detail.items as item, index (index)}
					<tr class="border-t border-surface-container first:border-t-0">
						<td class="py-2">
							{item.label}
							{#if item.quantity > 1}
								<span class="block text-body-sm text-on-surface-variant tabular-nums">
									{m.items_each({ quantity: item.quantity, price: money(item.unitPriceMinor) })}
								</span>
							{/if}
						</td>
						<td class="py-2 text-end tabular-nums">{money(item.amountMinor)}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		<p
			class="mt-3 flex items-baseline justify-between gap-3 border-t border-surface-container pt-3"
		>
			<span class="text-title-md">{m.items_sum()}</span>
			<span class="font-display text-headline-md tabular-nums">
				{money(data.detail.itemsMinor)}
			</span>
		</p>
		<div class="mt-3">{@render check(data.detail.itemsMinor)}</div>
	{:else if mode === 'empty'}
		<p class="text-body-md text-on-surface-variant">{m.items_empty()}</p>
		<button
			type="button"
			class="mt-4 inline-flex items-center gap-1.5 rounded-2xl bg-primary-container px-5 py-2.5 text-label-lg text-on-primary shadow-md shadow-primary-container/25 hover:brightness-105"
			onclick={() => (mode = 'edit')}
		>
			<IconAdd class="size-5" aria-hidden="true" />{m.items_start()}
		</button>
	{:else}
		<form
			method="POST"
			action="?/save"
			class="space-y-5"
			{@attach enhanced(() => {
				busy = true;
				return async ({ result, update }) => {
					if (result.type === 'success') {
						toast(m.items_saved());
						mode = 'view';
					}
					await update({ reset: false });
					busy = false;
				};
			})}
		>
			{#if form && 'error' in form && form.error}
				<FormError message={errors[form.error]()} />
			{/if}
			<ItemLines
				bind:total={sum}
				lines={(form && 'lines' in form ? form.lines : null) ?? data.lines}
				{currency}
				locale={data.locale}
			/>
			{@render check(sum)}
			<div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
				<button
					type="button"
					class="rounded-2xl px-6 py-3 text-label-lg text-on-surface-variant hover:bg-surface-container-low"
					onclick={() => (mode = data.detail ? 'view' : 'empty')}
				>
					{m.items_cancel()}
				</button>
				<button
					type="submit"
					disabled={busy}
					class="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60"
				>
					{#if busy}<Spinner />{/if}{m.items_save()}
				</button>
			</div>
		</form>
	{/if}
</section>
