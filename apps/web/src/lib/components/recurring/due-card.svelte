<script lang="ts">
	import type { Account, AutomaticRecord, Category, DueRecurring } from '@savesphere/contracts';
	import IconAuto from '~icons/material-symbols/autorenew';
	import IconPending from '~icons/material-symbols/pending-actions';
	import { enhanced } from '#lib/enhance.ts';
	import type { SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import IconReceipt from '~icons/material-symbols/receipt-long-outline';
	import { categoryIcon } from '#lib/categories.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DueActionError } from '#lib/server/due-actions.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import DueRecordForm from './due-record-form.svelte';
	import IconExpand from '~icons/material-symbols/keyboard-arrow-down';

	/**
	 * Recurring items whose date has come: record each one as a movement (amount, account and
	 * date can be changed, e.g. for a utility bill) or skip it. Below, what was recorded
	 * automatically in the last days. Hidden when there's neither.
	 */
	interface Props {
		due: DueRecurring[];
		/** Recorded automatically lately, newest first. */
		recorded?: AutomaticRecord[];
		accounts: Account[];
		categories: Category[];
		locale: string;
		/** The user's today (YYYY-MM-DD). */
		today: string;
		/** The page's last action result, to show an error on the right row. */
		form?: { action?: string; id?: string; dueOn?: string; error?: DueActionError } | null;
		/**
		 * Offer the next days' dates to record early, folded in one line. Off where the page
		 * already lists them (Subscriptions' timeline).
		 */
		upcoming?: boolean;
	}

	let {
		due,
		recorded = [],
		accounts,
		categories,
		locale,
		today,
		form = null,
		upcoming = true
	}: Props = $props();

	/** Dates that came, and upcoming ones that can be recorded early (paid ahead). */
	const pending = $derived(due.filter((item) => item.dueOn <= today));
	const soon = $derived(upcoming ? due.filter((item) => item.dueOn > today) : []);
	let soonOpen = $state(false);

	const SHORT_LIST = 5;
	let expanded = $state(false);
	/** "id|dueOn" of the row being recorded. */
	let recording = $state<string | null>(null);
	let busy = $state(false);

	const key = (item: Pick<DueRecurring, 'recurringId' | 'dueOn'>) =>
		`${item.recurringId}|${item.dueOn}`;
	const visible = $derived(expanded ? pending : pending.slice(0, SHORT_LIST));
	const accountName = $derived(new Map(accounts.map((a) => [a.id, a.name])));
	const icons = $derived(new Map(categories.map((c) => [c.id, categoryIcon(c.icon)])));

	const daysBetween = (from: string, to: string) =>
		Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
	/** "hoy", "ayer", "hace 3 días". */
	const when = $derived.by(() => {
		const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
		return (dueOn: string) => relative.format(-daysBetween(dueOn, today), 'day');
	});
	/** "5 dic", "Dec 5": the date itself, next to how far it is. */
	const dayMonth = $derived.by(() => {
		const format = new Intl.DateTimeFormat(locale, {
			day: 'numeric',
			month: 'short',
			timeZone: 'UTC'
		});
		return (date: string) => format.format(new Date(`${date}T00:00:00Z`)).replace('.', '');
	});
	const money = (item: Pick<DueRecurring, 'kind' | 'amountMinor' | 'currency'>) =>
		formatMoney(
			item.kind === 'expense' ? -item.amountMinor : item.amountMinor,
			item.currency,
			locale,
			{
				signed: true
			}
		);
	const errorFor = (item: DueRecurring) =>
		form?.error && form.id === item.recurringId && form.dueOn === item.dueOn
			? {
					invalid: m.due_error_generic(),
					amount: m.due_error_amount(),
					handled: m.due_error_handled(),
					generic: m.due_error_generic()
				}[form.error]
			: null;

	const submit: SubmitFunction = ({ action }) => {
		busy = true;
		const skipped = action.search.includes('skipDue');
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toast(skipped ? m.due_skipped() : m.due_recorded());
				recording = null;
			}
			await update({ reset: false });
			busy = false;
		};
	};
	const secondary =
		'rounded-xl px-3 py-1.5 text-label-lg text-on-surface-variant transition hover:bg-surface-container-low disabled:opacity-60';
	const primary =
		'rounded-xl bg-primary-container px-3 py-1.5 text-label-lg text-on-primary transition hover:brightness-105 disabled:opacity-60';
</script>

<!-- One date that came: record it (amount, account and date can change) or skip it. -->
{#snippet dueRow(item: DueRecurring)}
	{const Icon = $derived(icons.get(item.categoryId) ?? categoryIcon(null))}
	{const error = $derived(errorFor(item))}
	<li class="py-3">
		<div class="flex flex-wrap items-center gap-x-3 gap-y-2">
			<span
				class="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant"
			>
				<Icon class="size-5" aria-hidden="true" />
			</span>
			<div class="min-w-0 flex-1">
				<p class="truncate text-title-sm">{item.description}</p>
				<p class="truncate text-body-sm text-on-surface-variant first-letter:uppercase">
					{when(item.dueOn)} · {dayMonth(item.dueOn)} · {accountName.get(item.accountId) ?? ''}
				</p>
			</div>
			<span
				class={[
					'font-display text-title-sm whitespace-nowrap tabular-nums',
					item.kind === 'income' ? 'text-tertiary' : 'text-on-surface'
				]}
			>
				{money(item)}
			</span>
			{#if recording !== key(item)}
				<div class="flex w-full justify-end gap-1 sm:w-auto">
					<form method="POST" action="?/skipDue" {@attach enhanced(submit)}>
						<input type="hidden" name="id" value={item.recurringId} />
						<input type="hidden" name="dueOn" value={item.dueOn} />
						<button
							type="submit"
							class={secondary}
							disabled={busy}
							aria-label={m.due_skip_label({ description: item.description })}
						>
							{m.due_skip()}
						</button>
					</form>
					<button
						type="button"
						class={primary}
						disabled={busy}
						onclick={() => (recording = key(item))}
					>
						{m.due_record()}
					</button>
				</div>
			{/if}
		</div>

		{#if recording === key(item)}
			<DueRecordForm
				{item}
				{accounts}
				{locale}
				{today}
				{error}
				class="mt-3 sm:ml-12"
				oncancel={() => (recording = null)}
				ondone={() => (recording = null)}
			/>
		{:else if error}
			<div class="mt-2"><FormError message={error} /></div>
		{/if}
	</li>
{/snippet}

<!-- A compact upcoming date: one line, recorded early with a text button. -->
{#snippet compactRow(item: DueRecurring)}
	<li class="py-1.5">
		<div class="flex items-center gap-3">
			<span class="min-w-0 flex-1 truncate text-label-lg">{item.description}</span>
			<span class="shrink-0 text-body-sm text-on-surface-variant first-letter:uppercase">
				{when(item.dueOn)} · {dayMonth(item.dueOn)}
			</span>
			<span
				class={[
					'w-28 shrink-0 text-end text-label-lg tabular-nums',
					item.kind === 'income' ? 'text-tertiary' : 'text-on-surface'
				]}
			>
				{money(item)}
			</span>
			{#if recording !== key(item)}
				<button
					type="button"
					class="shrink-0 rounded-lg px-2 py-1 text-label-md text-primary hover:bg-primary-fixed"
					onclick={() => (recording = key(item))}
				>
					{m.due_record_early()}
				</button>
			{/if}
		</div>
		{#if recording === key(item)}
			<DueRecordForm
				{item}
				early
				{accounts}
				{locale}
				{today}
				error={errorFor(item)}
				class="mt-2"
				oncancel={() => (recording = null)}
				ondone={() => (recording = null)}
			/>
		{/if}
	</li>
{/snippet}

{#if pending.length > 0 || soon.length > 0 || recorded.length > 0}
	<section class="card" aria-labelledby="due-title">
		<header class="mb-3 flex items-start gap-3">
			<span
				class="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-fixed text-primary"
			>
				{#if pending.length > 0 || recorded.length === 0}<IconPending
						class="size-5"
						aria-hidden="true"
					/>{:else}<IconAuto class="size-5" aria-hidden="true" />{/if}
			</span>
			<div class="flex-1">
				<h2 id="due-title" class="flex items-center gap-2 text-headline-md">
					{pending.length > 0
						? m.due_title()
						: recorded.length > 0
							? m.due_recorded_title()
							: m.due_soon_title()}
					{#if pending.length > 0}
						<span
							class="rounded-lg bg-primary-container px-2 py-0.5 text-label-md text-on-primary tabular-nums"
						>
							{pending.length}
						</span>
					{/if}
				</h2>
				<p class="text-body-sm text-on-surface-variant">
					{pending.length > 0
						? m.due_intro()
						: recorded.length > 0
							? m.due_recorded_empty_intro()
							: m.due_soon_intro()}
				</p>
			</div>
		</header>

		<ul class="divide-y divide-surface-container">
			{#each visible as item (key(item))}
				{@render dueRow(item)}
			{/each}
		</ul>

		{#if pending.length > SHORT_LIST}
			<button
				type="button"
				class="mt-1 w-full rounded-xl px-2 py-2 text-start text-label-lg text-primary hover:bg-primary-fixed"
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
			>
				{expanded ? m.due_show_less() : m.due_show_all({ count: pending.length })}
			</button>
		{/if}

		{#if soon.length > 0}
			<div class={pending.length > 0 ? 'mt-4 border-t border-surface-container pt-3' : ''}>
				<button
					type="button"
					class="flex w-full items-center justify-between rounded-xl px-2 py-2 text-label-lg text-on-surface-variant hover:bg-surface-container-low"
					aria-expanded={soonOpen}
					onclick={() => (soonOpen = !soonOpen)}
				>
					{m.due_soon_heading()} ({soon.length})
					<IconExpand class={['size-5 transition', soonOpen && 'rotate-180']} aria-hidden="true" />
				</button>
				{#if soonOpen}
					<ul class="px-2">
						{#each soon as item (key(item))}{@render compactRow(item)}{/each}
					</ul>
				{/if}
			</div>
		{/if}

		{#if recorded.length > 0}
			<div
				class={pending.length > 0 || soon.length > 0
					? 'mt-4 border-t border-surface-container pt-3'
					: ''}
			>
				{#if pending.length > 0 || soon.length > 0}
					<h3 class="mb-1 text-label-md tracking-wider text-on-surface-variant uppercase">
						{m.due_recorded_title()}
					</h3>
				{/if}
				<ul>
					{#each recorded as record (record.transactionId)}
						<li class="flex items-center gap-3 py-2">
							<IconAuto class="size-5 shrink-0 text-tertiary" aria-hidden="true" />
							<div class="min-w-0 flex-1">
								<p class="truncate text-label-lg">{record.description}</p>
								<p class="truncate text-body-sm text-on-surface-variant first-letter:uppercase">
									{when(record.dueOn)} · {dayMonth(record.dueOn)} · {accountName.get(
										record.accountId
									) ?? ''}
								</p>
							</div>
							<span
								class={[
									'font-display text-label-lg whitespace-nowrap tabular-nums',
									record.kind === 'income' ? 'text-tertiary' : 'text-on-surface-variant'
								]}
							>
								{money(record)}
							</span>
							{#if record.kind === 'income'}
								<!-- A salary recorded on its own: add its payslip from here. -->
								<a
									href={resolve('/(app)/activity/[id]/payslip', { id: record.transactionId })}
									class="flex size-8 shrink-0 items-center justify-center rounded-full text-primary hover:bg-primary-fixed"
									aria-label={m.due_payslip({ description: record.description })}
									title={m.payslip_title()}
								>
									<IconReceipt class="size-5" aria-hidden="true" />
								</a>
							{/if}
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</section>
{/if}
