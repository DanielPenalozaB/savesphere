<script lang="ts">
	import type { Account, AutomaticRecord, Category, DueRecurring } from '@savesphere/contracts';
	import IconAuto from '~icons/material-symbols/autorenew';
	import IconPending from '~icons/material-symbols/pending-actions';
	import { enhance } from '$app/forms';
	import { amountInput } from '#lib/amount-input.ts';
	import { categoryIcon } from '#lib/categories.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';
	import Select from '#lib/components/ui/select.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { DueActionError } from '#lib/server/due-actions.ts';
	import { toast } from '#lib/toast.svelte.ts';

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
	}

	let { due, recorded = [], accounts, categories, locale, today, form = null }: Props = $props();

	const SHORT_LIST = 5;
	let expanded = $state(false);
	/** "id|dueOn" of the row being recorded. */
	let recording = $state<string | null>(null);
	let busy = $state(false);

	const key = (item: Pick<DueRecurring, 'recurringId' | 'dueOn'>) =>
		`${item.recurringId}|${item.dueOn}`;
	const visible = $derived(expanded ? due : due.slice(0, SHORT_LIST));
	const accountItems = $derived(
		accounts
			.filter((a) => !a.archivedAt)
			.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))
	);
	const accountName = $derived(new Map(accounts.map((a) => [a.id, a.name])));
	const icons = $derived(new Map(categories.map((c) => [c.id, categoryIcon(c.icon)])));

	const daysBetween = (from: string, to: string) =>
		Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
	/** "hoy", "ayer", "hace 3 días". */
	const when = $derived.by(() => {
		const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
		return (dueOn: string) => relative.format(-daysBetween(dueOn, today), 'day');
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

	const submit: Parameters<typeof enhance>[1] = ({ action }) => {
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

{#if due.length > 0 || recorded.length > 0}
	<section class="card" aria-labelledby="due-title">
		<header class="mb-3 flex items-start gap-3">
			<span
				class="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary-fixed text-primary"
			>
				{#if due.length > 0}<IconPending class="size-5" aria-hidden="true" />{:else}<IconAuto
						class="size-5"
						aria-hidden="true"
					/>{/if}
			</span>
			<div class="flex-1">
				<h2 id="due-title" class="flex items-center gap-2 text-headline-md">
					{due.length > 0 ? m.due_title() : m.due_recorded_title()}
					{#if due.length > 0}
						<span
							class="rounded-lg bg-primary-container px-2 py-0.5 text-label-md text-on-primary tabular-nums"
						>
							{due.length}
						</span>
					{/if}
				</h2>
				<p class="text-body-sm text-on-surface-variant">
					{due.length > 0 ? m.due_intro() : m.due_recorded_empty_intro()}
				</p>
			</div>
		</header>

		<ul class="divide-y divide-surface-container">
			{#each visible as item (key(item))}
				{@const Icon = icons.get(item.categoryId) ?? categoryIcon(null)}
				{@const error = errorFor(item)}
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
								{when(item.dueOn)} · {accountName.get(item.accountId) ?? ''}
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
								<form method="POST" action="?/skipDue" use:enhance={submit}>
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
						<form
							method="POST"
							action="?/postDue"
							use:enhance={submit}
							class="mt-3 space-y-3 rounded-2xl bg-surface-container-low p-3 sm:ml-12"
						>
							<input type="hidden" name="id" value={item.recurringId} />
							<input type="hidden" name="dueOn" value={item.dueOn} />
							<div class="grid gap-3 sm:grid-cols-3">
								<label class="block space-y-1">
									<span class="text-label-lg">{m.due_amount()}</span>
									<input
										name="amount"
										use:amountInput={{ locale, currency: item.currency }}
										inputmode="decimal"
										required
										value={formatMoney(item.amountMinor, item.currency, locale, { plain: true })}
										class="w-full rounded-2xl border-0 bg-surface-container-lowest px-4 py-3 text-body-lg text-on-surface tabular-nums focus:ring-2 focus:ring-primary-container"
									/>
								</label>
								<label class="block space-y-1">
									<span class="text-label-lg">{m.due_account()}</span>
									<Select name="accountId" items={accountItems} value={item.accountId} />
								</label>
								<DatePicker
									label={m.due_date()}
									name="date"
									value={item.dueOn}
									max={today}
									{today}
									{locale}
									required
								/>
							</div>
							{#if error}<FormError message={error} />{/if}
							<div class="flex justify-end gap-1">
								<button type="button" class={secondary} onclick={() => (recording = null)}>
									{m.due_cancel()}
								</button>
								<button type="submit" class={primary} disabled={busy}>{m.due_confirm()}</button>
							</div>
						</form>
					{:else if error}
						<div class="mt-2"><FormError message={error} /></div>
					{/if}
				</li>
			{/each}
		</ul>

		{#if due.length > SHORT_LIST}
			<button
				type="button"
				class="mt-1 w-full rounded-xl px-2 py-2 text-start text-label-lg text-primary hover:bg-primary-fixed"
				aria-expanded={expanded}
				onclick={() => (expanded = !expanded)}
			>
				{expanded ? m.due_show_less() : m.due_show_all({ count: due.length })}
			</button>
		{/if}

		{#if recorded.length > 0}
			<div class={due.length > 0 ? 'mt-4 border-t border-surface-container pt-3' : ''}>
				{#if due.length > 0}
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
									{when(record.dueOn)} · {accountName.get(record.accountId) ?? ''}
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
						</li>
					{/each}
				</ul>
			</div>
		{/if}
	</section>
{/if}
