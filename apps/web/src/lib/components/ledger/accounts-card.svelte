<script lang="ts">
	import type { Account } from '@savesphere/contracts';
	import IconAdd from '~icons/material-symbols/add';
	import IconExpand from '~icons/material-symbols/keyboard-arrow-down';
	import { resolve } from '$app/paths';
	import { splitByDebt, subtotalMinor } from '#lib/accounts-overview.ts';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import AccountRow from './account-row.svelte';

	/**
	 * Accounts grouped into what the user has and what they owe, each with its subtotal; debts
	 * fold away so a long list stays short.
	 */
	interface Props {
		accounts: Account[];
		locale: string;
		/** Currency the subtotals are in; other currencies are listed but never added. */
		currency: string;
	}

	let { accounts, locale, currency }: Props = $props();

	const groups = $derived(splitByDebt(accounts));
	const money = (minor: number) => formatMoney(minor, currency, locale);
</script>

{#snippet subtotal(label: string, minor: number)}
	<span class="flex items-baseline justify-between gap-2 px-2">
		<span class="text-label-md tracking-wider text-on-surface-variant uppercase">{label}</span>
		<span
			class={[
				'font-display text-label-lg tabular-nums',
				minor < 0 ? 'text-error' : 'text-on-surface-variant'
			]}
		>
			{money(minor)}
		</span>
	</span>
{/snippet}

<section class="flex flex-col card">
	<header class="mb-3">
		<h2 class="text-headline-md">{m.home_accounts()}</h2>
		<p class="text-body-sm text-on-surface-variant">
			{m.home_accounts_intro()}
		</p>
	</header>

	<div class="flex-1 space-y-4">
		{#if groups.available.length > 0}
			<div class="space-y-1">
				{@render subtotal(m.home_accounts_available(), subtotalMinor(groups.available, currency))}
				<ul>
					{#each groups.available as account (account.id)}
						<li><AccountRow {account} {locale} /></li>
					{/each}
				</ul>
			</div>
		{/if}
		{#if groups.debts.length > 0}
			<details class="group space-y-1">
				<summary
					class="flex list-none items-center gap-1 rounded-xl hover:bg-surface-container-low [&::-webkit-details-marker]:hidden"
				>
					<span class="flex-1">
						{@render subtotal(m.home_accounts_debts(), subtotalMinor(groups.debts, currency))}
					</span>
					<IconExpand
						class="size-5 shrink-0 text-on-surface-variant transition group-open:rotate-180"
						aria-hidden="true"
					/>
				</summary>
				<ul>
					{#each groups.debts as account (account.id)}
						<li><AccountRow {account} {locale} /></li>
					{/each}
				</ul>
			</details>
		{/if}
	</div>

	<a
		href={resolve('accounts/new')}
		class="mt-4 inline-flex items-center gap-1 self-start rounded-2xl px-3 py-1.5 text-label-lg text-primary hover:bg-primary-fixed"
	>
		<IconAdd class="size-5" aria-hidden="true" />
		{m.home_add_account()}
	</a>
</section>
