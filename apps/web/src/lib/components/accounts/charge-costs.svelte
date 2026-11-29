<script lang="ts">
	import type { ChargeCosts } from '@savesphere/core';
	import IconSavings from '~icons/material-symbols/savings-outline';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';

	let { costs, currency, locale }: { costs: ChargeCosts; currency: string; locale: string } =
		$props();

	const money = (minor: number) => formatMoney(minor, currency, locale);
</script>

<div class="space-y-3">
	<dl class="grid grid-cols-2 gap-3">
		<div class="rounded-2xl bg-surface-container-low px-4 py-3">
			<dt class="text-label-md text-on-surface-variant">{m.account_charges_monthly()}</dt>
			<dd class="text-title-lg font-display tabular-nums">{money(costs.monthlyMinor)}</dd>
		</div>
		<div class="rounded-2xl bg-surface-container-low px-4 py-3">
			<dt class="text-label-md text-on-surface-variant">{m.account_charges_annual()}</dt>
			<dd class="text-title-lg font-display tabular-nums">{money(costs.annualMinor)}</dd>
		</div>
	</dl>
	{#if costs.avoidableAnnualMinor > 0}
		<p
			class="flex items-start gap-2 rounded-2xl bg-primary-fixed px-4 py-3 text-body-md text-on-primary-fixed-variant"
		>
			<IconSavings class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
			{m.account_charges_avoidable({ amount: money(costs.avoidableAnnualMinor) })}
		</p>
	{:else if costs.monthlyMinor > 0}
		<p class="text-body-sm text-on-surface-variant">{m.account_charges_none_avoidable()}</p>
	{/if}
</div>
