<script lang="ts">
	import IconCapacity from '~icons/material-symbols/savings-outline';
	import IconWallet from '~icons/material-symbols/account-balance-wallet-outline';
	import IconLow from '~icons/material-symbols/trending-down';
	import IconGoals from '~icons/material-symbols/flag-outline';
	import IconChart from '~icons/material-symbols/show-chart';
	import IconCalculator from '~icons/material-symbols/calculate-outline';
	import IconCard from '~icons/material-symbols/credit-card-outline';
	import IconWarning from '~icons/material-symbols/warning-outline';
	import IconUp from '~icons/material-symbols/arrow-upward';
	import IconDown from '~icons/material-symbols/arrow-downward';
	import { enhance } from '$app/forms';
	import { replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { amountInput } from '#lib/amount-input.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import KpiCard from '#lib/components/ledger/kpi-card.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import CashFlowChart from '#lib/components/planning/cash-flow-chart.svelte';
	import PurchaseSimulator from '#lib/components/planning/purchase-simulator.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { plural } from '#lib/plural.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const p = $derived(data.projection);
	const money = (minor: number, signed = false) =>
		formatMoney(minor, p.currency, data.locale, { signed });
	const capacity = $derived(p.monthlyIncomeMinor - p.monthlyExpensesMinor);
	const inGoals = $derived(
		data.goals.filter((g) => g.currency === p.currency).reduce((sum, g) => sum + g.savedMinor, 0)
	);
	const belowCushion = $derived(p.lowest.balanceMinor < p.cushionMinor);
	const longDate = $derived(
		new Intl.DateTimeFormat(data.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' })
	);
	const weekday = $derived(
		new Intl.DateTimeFormat(data.locale, {
			weekday: 'short',
			day: 'numeric',
			month: 'short',
			timeZone: 'UTC'
		})
	);
	const at = (date: string) => new Date(`${date}T00:00:00Z`);
	/** The chart can start on the last payday, to see the whole pay cycle (`?from=payday`). */
	const hasHistory = $derived(p.lastPayday !== null && p.history.length > 0);
	let fromPayday = $state(page.url.searchParams.get('from') === 'payday');
	const showHistory = $derived(fromPayday && hasHistory);
	function setRange(payday: boolean) {
		fromPayday = payday;
		// Same page, only the query changes: the path still comes from resolve().
		// eslint-disable-next-line svelte/no-navigation-without-resolve
		replaceState(`${resolve('planning')}${payday ? '?from=payday' : ''}`, page.state);
	}
	/** Days money moves, for the list under the chart (the chart's text view). */
	const days = $derived(
		[...(showHistory ? p.history : []), ...p.points].filter((point) => point.events.length > 0)
	);

	/** The last "Can I afford it?" result, until it's cleared. */
	const purchase = $derived(form && 'purchase' in form ? form : null);
	// Raw: a proxy would never be the same object as `form`.
	let cleared = $state.raw<object | null>(null);
	const simulation = $derived(
		purchase && purchase !== cleared && 'simulation' in purchase ? purchase.simulation : null
	);

	let simulatorRef = $state<{ open: () => void } | null>(null);

	let editing = $state(false);
	let busy = $state(false);

	/** Day by day: incomes in a soft chip, expenses in red, each with an arrow. */
	const tone = (amountMinor: number) =>
		amountMinor > 0
			? 'rounded-full bg-tertiary-fixed px-2 font-semibold text-tertiary'
			: 'text-error';
</script>

<svelte:head>
	<title>{m.nav_planning()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.planning_title()} intro={m.planning_intro()}>
	<button
		type="button"
		class="inline-flex items-center gap-2 self-start rounded-2xl bg-primary-container px-5 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 md:self-auto"
		onclick={() => simulatorRef?.open()}
	>
		<IconCalculator class="size-5" aria-hidden="true" />{m.planning_sim_title()}
	</button>
</PageHeader>

<div class="mb-4 grid grid-cols-2 gap-3 md:mb-6 md:gap-4 xl:grid-cols-4">
	<KpiCard
		label={m.planning_kpi_capacity()}
		value={money(capacity, true)}
		icon={IconCapacity}
		variant="dark"
	>
		{m.planning_kpi_capacity_hint()}
	</KpiCard>
	<KpiCard label={m.planning_kpi_available()} value={money(p.startMinor)} icon={IconWallet}>
		{m.planning_kpi_available_hint()}
	</KpiCard>
	<KpiCard
		label={m.planning_kpi_lowest()}
		value={money(p.lowest.balanceMinor)}
		icon={IconLow}
		tone="expense"
	>
		<span class={belowCushion ? 'font-semibold text-error' : ''}>
			{belowCushion
				? m.planning_kpi_lowest_below({ date: longDate.format(at(p.lowest.date)) })
				: m.planning_kpi_lowest_hint({ date: longDate.format(at(p.lowest.date)) })}
		</span>
	</KpiCard>
	<KpiCard label={m.planning_kpi_goals()} value={money(inGoals)} icon={IconGoals} tone="income">
		{plural(data.goals.length, m.planning_kpi_goals_one, m.planning_kpi_goals_hint)}
	</KpiCard>
</div>

{#snippet simulator()}
	<PurchaseSimulator
		accounts={data.accounts}
		categories={data.categories}
		locale={data.locale}
		today={p.today}
		values={purchase?.purchase}
		error={purchase && 'purchaseError' in purchase ? purchase.purchaseError : null}
		{simulation}
		envelope={purchase && 'envelope' in purchase ? purchase.envelope : null}
		priceMinor={purchase && 'priceMinor' in purchase ? purchase.priceMinor : null}
		onclear={() => (cleared = purchase)}
		bind:this={simulatorRef}
		cardRates={data.cardRates}
	/>
{/snippet}

<section class="card" aria-labelledby="projection-title">
	<header class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
		<div>
			<h2 id="projection-title" class="flex items-center gap-2 text-headline-md">
				<IconChart class="size-6 text-primary" aria-hidden="true" />{showHistory
					? m.planning_payday_title()
					: m.planning_projection_title()}
			</h2>
			<p class="text-body-sm text-on-surface-variant">
				{showHistory && p.lastPayday
					? m.planning_payday_intro({ date: longDate.format(at(p.lastPayday)) })
					: m.planning_projection_intro()}
			</p>
			{#if hasHistory}
				<div class="mt-3 flex gap-2" role="group" aria-label={m.planning_range_label()}>
					{#each [[false, m.planning_range_next], [true, m.planning_range_payday]] as const as [payday, label] (payday)}
						<button
							type="button"
							aria-pressed={showHistory === payday}
							onclick={() => setRange(payday)}
							class={[
								'rounded-2xl px-4 py-2 text-label-lg transition',
								showHistory === payday
									? 'bg-inverse-surface text-inverse-on-surface'
									: 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
							]}
						>
							{label()}
						</button>
					{/each}
				</div>
			{/if}
		</div>

		<div class="rounded-2xl bg-surface-container-low px-4 py-3 sm:min-w-64">
			{#if editing}
				<form
					method="POST"
					action="?/cushion"
					class="space-y-2"
					use:enhance={() => {
						busy = true;
						return async ({ result, update }) => {
							if (result.type === 'success') {
								toast(m.planning_cushion_saved());
								editing = false;
							}
							await update({ reset: false });
							busy = false;
						};
					}}
				>
					<label class="block space-y-1">
						<span class="text-label-md text-on-surface-variant">{m.planning_cushion()}</span>
						<input
							name="cushion"
							use:amountInput={{ locale: data.locale, currency: p.currency }}
							inputmode="decimal"
							value={formatMoney(p.cushionMinor, p.currency, data.locale, { plain: true })}
							class="w-full rounded-xl border-0 bg-surface-container-lowest px-3 py-2 text-body-lg tabular-nums focus:ring-2 focus:ring-primary-container"
						/>
					</label>
					{#if form?.error}
						<FormError
							message={form.error === 'amount' ? m.planning_cushion_error() : m.due_error_generic()}
						/>
					{/if}
					<div class="flex flex-wrap justify-end gap-1">
						{#if !p.cushionIsDefault}
							<button
								type="submit"
								name="reset"
								value="1"
								disabled={busy}
								class="rounded-xl px-3 py-1.5 text-label-lg text-on-surface-variant hover:bg-surface-container"
							>
								{m.planning_cushion_reset()}
							</button>
						{/if}
						<button
							type="button"
							class="rounded-xl px-3 py-1.5 text-label-lg text-on-surface-variant hover:bg-surface-container"
							onclick={() => (editing = false)}
						>
							{m.due_cancel()}
						</button>
						<button
							type="submit"
							disabled={busy}
							class="rounded-xl bg-primary-container px-3 py-1.5 text-label-lg text-on-primary hover:brightness-105 disabled:opacity-60"
						>
							{m.planning_cushion_save()}
						</button>
					</div>
				</form>
			{:else}
				<div class="flex items-center justify-between gap-3">
					<div>
						<p class="text-label-md text-on-surface-variant">{m.planning_cushion()}</p>
						<p class="text-title-md font-display tabular-nums">{money(p.cushionMinor)}</p>
						<p class="text-body-sm text-on-surface-variant">
							{p.cushionIsDefault ? m.planning_cushion_default() : m.planning_cushion_custom()}
						</p>
					</div>
					<button
						type="button"
						class="rounded-xl px-3 py-1.5 text-label-lg text-primary hover:bg-primary-fixed"
						onclick={() => (editing = true)}
					>
						{m.planning_cushion_change()}
					</button>
				</div>
			{/if}
		</div>
	</header>

	{@render simulator()}

	{#if belowCushion}
		<p
			class="mb-4 flex items-start gap-2 rounded-2xl bg-error-container px-4 py-3 text-body-md text-on-error-container"
		>
			<IconWarning class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
			{m.planning_alert_below({
				date: longDate.format(at(p.lowest.date)),
				amount: money(p.lowest.balanceMinor)
			})}
		</p>
	{/if}

	<CashFlowChart
		points={p.points}
		history={showHistory ? p.history : []}
		simulated={simulation?.points}
		cushionMinor={p.cushionMinor}
		lowest={p.lowest}
		currency={p.currency}
		locale={data.locale}
	/>

	{#if p.onDebtCount > 0}
		<p class="mt-3 flex items-center gap-2 text-body-sm text-on-surface-variant">
			<IconCard class="size-4 shrink-0" aria-hidden="true" />
			{plural(p.onDebtCount, m.planning_on_debt_one, m.planning_on_debt)}
		</p>
	{/if}

	<!-- The chart's text view: every day money moves, with the balance after it. -->
	<details class="group mt-4 rounded-2xl bg-surface-container-low">
		<summary class="px-4 py-3 text-label-lg text-on-surface-variant">
			{m.planning_days_title({ count: days.length })}
		</summary>
		<table class="w-full text-body-sm">
			<thead class="sr-only">
				<tr>
					<th scope="col">{m.due_date()}</th>
					<th scope="col">{m.planning_days_movements()}</th>
					<th scope="col">{m.planning_days_balance()}</th>
				</tr>
			</thead>
			<tbody>
				{#each days as day (day.date)}
					<tr
						class={[
							'border-t border-surface-container align-top',
							day.date < p.today && 'text-on-surface-variant'
						]}
					>
						<th
							scope="row"
							class="py-2 pl-4 text-start font-normal whitespace-nowrap first-letter:uppercase"
						>
							{weekday.format(at(day.date)).replaceAll('.', '')}
						</th>
						<td class="px-3 py-2">
							{#each day.events as event (event.id)}
								<span class="flex items-center justify-between gap-2 py-0.5">
									<span class="flex min-w-0 items-center gap-1.5">
										{#if event.amountMinor > 0}
											<IconUp class="size-4 shrink-0 text-tertiary" aria-hidden="true" />
										{:else}
											<IconDown class="size-4 shrink-0 text-error" aria-hidden="true" />
										{/if}
										<span class="truncate">{event.label || m.planning_movement()}</span>
									</span>
									<span class={['shrink-0 tabular-nums', tone(event.amountMinor)]}>
										{money(event.amountMinor, true)}
									</span>
								</span>
							{/each}
						</td>
						<td
							class={[
								'py-2 pr-4 text-end font-display whitespace-nowrap tabular-nums',
								day.balanceMinor < p.cushionMinor && 'text-error'
							]}
						>
							{money(day.balanceMinor)}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</details>
</section>
