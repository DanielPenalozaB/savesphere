<script lang="ts">
	import IconCheck from '~icons/material-symbols/check-circle-outline';
	import IconAdd from '~icons/material-symbols/add';
	import IconCopy from '~icons/material-symbols/content-copy-outline';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import IconReceipt from '~icons/material-symbols/receipt-long-outline';
	import IconWarning from '~icons/material-symbols/warning-outline';
	import { enhanced } from '#lib/enhance.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { plural } from '#lib/plural.ts';
	import PayslipLines from '#lib/components/payroll/payslip-lines.svelte';
	import type { PayslipFormValues } from '#lib/server/payslip-form.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const deposit = $derived(data.tx.entries[0]!);
	const currency = $derived(
		data.accounts.find((a) => a.id === deposit.accountId)?.currency ?? 'COP'
	);
	const money = (minor: number) => formatMoney(minor, currency, data.locale);
	const monthName = $derived(
		new Intl.DateTimeFormat(data.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
	);
	const monthOf = (period: string) => monthName.format(new Date(`${period}-01T00:00:00Z`));
	const fullDate = $derived(
		new Intl.DateTimeFormat(data.locale, {
			day: 'numeric',
			month: 'long',
			timeZone: data.settings.timezone
		})
	);

	/**
	 * 'view' a saved payslip; 'empty' when there's none yet (start blank or from a copy); 'edit'.
	 */
	// svelte-ignore state_referenced_locally
	let mode = $state<'view' | 'empty' | 'edit'>(
		form?.values ? 'edit' : data.payslip ? 'view' : 'empty'
	);
	let busy = $state(false);
	let net = $state(0);
	/** Whether the editor starts from the copy (it reads its values when it opens). */
	let copied = $state(false);
	const startValues = $derived<PayslipFormValues>(
		form?.values ?? (copied && data.copy ? data.copy : data.values)
	);

	function start(fromCopy: boolean) {
		copied = fromCopy && data.copy !== null;
		mode = 'edit';
	}

	const errors = {
		lines: m.payslip_error_lines,
		period: m.payslip_error_period,
		generic: m.payslip_error_generic
	};
	const deductionConcepts = $derived(
		(data.year.totals.find((t) => t.currency === currency)?.concepts ?? [])
			.filter((c) => c.kind === 'deduction')
			.slice(0, 6)
	);
	const yearTotals = $derived(data.year.totals.find((t) => t.currency === currency) ?? null);
</script>

<svelte:head>
	<title>{m.payslip_title()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.payslip_title()} intro={m.payslip_intro()} />

{#snippet check(netMinor: number)}
	{const difference = $derived(netMinor - deposit.amountMinor)}
	<div
		class="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-container-low px-4 py-3"
	>
		<span class="text-body-md text-on-surface-variant">
			{m.payslip_deposit()} · {fullDate.format(new Date(data.tx.occurredAt))}
			<span class="font-display text-on-surface tabular-nums">{money(deposit.amountMinor)}</span>
		</span>
		{#if difference === 0}
			<span
				class="inline-flex items-center gap-1.5 rounded-full bg-tertiary-fixed px-3 py-1 text-label-lg text-tertiary"
			>
				<IconCheck class="size-5" aria-hidden="true" />{m.payslip_matches()}
			</span>
		{:else}
			<span
				class="inline-flex items-center gap-1.5 rounded-full bg-error-container px-3 py-1 text-label-lg text-on-error-container"
			>
				<IconWarning class="size-5" aria-hidden="true" />{m.payslip_difference({
					amount: formatMoney(difference, currency, data.locale, { signed: true })
				})}
			</span>
		{/if}
	</div>
{/snippet}

<div class="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
	<section class="card" aria-labelledby="payslip-title">
		<header class="mb-4 flex flex-wrap items-start justify-between gap-3">
			<div class="flex items-center gap-3">
				<span
					class="flex size-10 items-center justify-center rounded-full bg-primary-fixed text-primary"
				>
					<IconReceipt class="size-5" aria-hidden="true" />
				</span>
				<div>
					<h2 id="payslip-title" class="text-title-lg">
						{data.tx.description || m.payslip_title()}
					</h2>
					<p class="text-body-sm text-on-surface-variant first-letter:uppercase">
						{data.payslip
							? [data.payslip.employer, monthOf(data.payslip.period)].filter(Boolean).join(' · ')
							: fullDate.format(new Date(data.tx.occurredAt))}
					</p>
				</div>
			</div>
			{#if data.payslip && mode === 'view'}
				<div class="flex gap-1">
					<form
						method="POST"
						action="?/delete"
						{@attach enhanced(() => async ({ result, update }) => {
							if (result.type === 'success') {
								toast(m.payslip_deleted());
								mode = 'empty';
							}
							await update();
						})}
					>
						<button
							type="submit"
							class="rounded-xl px-3 py-1.5 text-label-lg text-error hover:bg-error-container"
						>
							{m.payslip_delete()}
						</button>
					</form>
					<button
						type="button"
						class="inline-flex items-center gap-1.5 rounded-xl bg-primary-container px-4 py-2 text-label-lg text-on-primary shadow-md shadow-primary-container/25 hover:brightness-105"
						onclick={() => (mode = 'edit')}
					>
						<IconEdit class="size-5" aria-hidden="true" />{m.payslip_edit()}
					</button>
				</div>
			{/if}
		</header>

		{#if data.payslip && mode === 'view'}
			{const p = $derived(data.payslip)}
			<div class="grid gap-6 sm:grid-cols-2">
				{#each [['earning', m.payslip_earnings, p.earningsMinor, m.payslip_total_earnings], ['deduction', m.payslip_deductions, p.deductionsMinor, m.payslip_total_deductions]] as const as [kind, title, total, totalLabel] (kind)}
					<div>
						<h3 class="mb-2 text-label-md tracking-wider text-on-surface-variant uppercase">
							{title()}
						</h3>
						<ul class="space-y-1.5 text-body-md">
							{#each p.lines.filter((line) => line.kind === kind) as line, index (index)}
								<li class="flex justify-between gap-3">
									<span class="min-w-0 truncate">{line.label}</span>
									<span class="shrink-0 tabular-nums">{money(line.amountMinor)}</span>
								</li>
							{/each}
						</ul>
						<p
							class="mt-2 flex justify-between gap-3 border-t border-surface-container pt-2 text-label-lg"
						>
							<span>{totalLabel()}</span>
							<span class={['tabular-nums', kind === 'deduction' && 'text-error']}>
								{kind === 'deduction' ? '-' : ''}{money(total)}
							</span>
						</p>
					</div>
				{/each}
			</div>
			<p class="mt-4 flex items-baseline justify-between gap-3">
				<span class="text-title-md">{m.payslip_net()}</span>
				<span class="font-display text-headline-md tabular-nums">{money(p.netMinor)}</span>
			</p>
			<div class="mt-3">{@render check(p.netMinor)}</div>
		{:else if mode === 'empty'}
			<p class="text-body-md text-on-surface-variant">{m.payslip_empty()}</p>
			<div class="mt-4 flex flex-wrap gap-2">
				<button
					type="button"
					class="inline-flex items-center gap-1.5 rounded-2xl bg-primary-container px-5 py-2.5 text-label-lg text-on-primary shadow-md shadow-primary-container/25 hover:brightness-105"
					onclick={() => start(false)}
				>
					<IconAdd class="size-5" aria-hidden="true" />{m.payslip_add()}
				</button>
				{#if data.copiedFrom}
					<button
						type="button"
						class="inline-flex items-center gap-1.5 rounded-2xl bg-surface-container-low px-5 py-2.5 text-label-lg text-on-surface hover:bg-surface-container"
						onclick={() => start(true)}
					>
						<IconCopy class="size-5" aria-hidden="true" />{m.payslip_copy({
							period: monthOf(data.copiedFrom)
						})}
					</button>
				{/if}
			</div>
		{:else}
			<form
				method="POST"
				action="?/save"
				class="space-y-5"
				{@attach enhanced(() => {
					busy = true;
					return async ({ result, update }) => {
						if (result.type === 'success') {
							toast(m.payslip_saved());
							mode = 'view';
						}
						await update({ reset: false });
						busy = false;
					};
				})}
			>
				{#if form?.error}<FormError message={errors[form.error]()} />{/if}
				{#if copied && data.copiedFrom}
					<p
						class="rounded-2xl bg-primary-fixed px-4 py-3 text-body-md text-on-primary-fixed-variant"
					>
						{m.payslip_copied({ period: monthOf(data.copiedFrom) })}
					</p>
				{/if}
				<PayslipLines bind:net values={startValues} {currency} locale={data.locale} />
				{@render check(net)}
				<div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
					<button
						type="button"
						class="rounded-2xl px-6 py-3 text-label-lg text-on-surface-variant hover:bg-surface-container-low"
						onclick={() => (mode = data.payslip ? 'view' : 'empty')}
					>
						{m.payslip_cancel()}
					</button>
					<button
						type="submit"
						disabled={busy}
						class="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60"
					>
						{#if busy}<Spinner />{/if}{m.payslip_save()}
					</button>
				</div>
			</form>
		{/if}
	</section>

	{#if yearTotals}
		<aside class="h-fit card" aria-labelledby="payslip-year-title">
			<h2 id="payslip-year-title" class="text-title-lg">
				{m.payslip_year_title({ year: data.year.year })}
			</h2>
			<p class="mb-4 text-body-sm text-on-surface-variant">
				{plural(
					yearTotals.count,
					(p) => m.payslip_year_count_one({ ...p, net: money(yearTotals.netMinor) }),
					(p) => m.payslip_year_count({ ...p, net: money(yearTotals.netMinor) })
				)}
			</p>
			<h3 class="mb-2 text-label-md tracking-wider text-on-surface-variant uppercase">
				{m.payslip_year_deductions()}
			</h3>
			<ul class="space-y-1.5 text-body-md">
				{#each deductionConcepts as concept (concept.label)}
					<li class="flex justify-between gap-3">
						<span class="min-w-0 truncate">{concept.label}</span>
						<span class="shrink-0 tabular-nums">{money(concept.amountMinor)}</span>
					</li>
				{/each}
			</ul>
			<p
				class="mt-3 flex justify-between gap-3 border-t border-surface-container pt-2 text-label-lg"
			>
				<span>{m.payslip_total_deductions()}</span>
				<span class="text-error tabular-nums">-{money(yearTotals.deductionsMinor)}</span>
			</p>
		</aside>
	{/if}
</div>
