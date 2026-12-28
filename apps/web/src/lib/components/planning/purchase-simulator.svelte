<script lang="ts">
	import type { Account, Category, PurchaseSimulation } from '@savesphere/contracts';
	import IconCalculate from '~icons/material-symbols/calculate-outline';
	import IconCard from '~icons/material-symbols/credit-card-outline';
	import IconCheck from '~icons/material-symbols/check-circle-outline';
	import IconWait from '~icons/material-symbols/hourglass-top';
	import IconBlock from '~icons/material-symbols/block';
	import IconClose from '~icons/material-symbols/close';
	import { tick } from 'svelte';
	import { enhanced } from '#lib/enhance.ts';
	import type { SubmitFunction } from '$app/forms';
	import { amountInput } from '#lib/amount-input.ts';
	import { categoryLabel, sortCategories } from '#lib/categories.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';
	import Select from '#lib/components/ui/select.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PurchaseFormError, PurchaseFormValues } from '#lib/server/purchase-form.ts';

	/**
	 * "Can I afford it?": a purchase tried on the projection (rules, no AI, nothing saved). The
	 * verdict, when it would fit, in how many payments, and what it does to the budget envelope.
	 */
	interface Props {
		accounts: Account[];
		categories: Category[];
		locale: string;
		/** The user's today (YYYY-MM-DD). */
		today: string;
		values?: PurchaseFormValues | null;
		error?: PurchaseFormError | 'generic' | null;
		simulation?: PurchaseSimulation | null;
		envelope?: { limitMinor: number; spentMinor: number } | null;
		priceMinor?: number | null;
		onclear: () => void;
		/** Each card's E.A. rate in ppm (null: not saved), for purchases in several payments. */
		cardRates?: Record<string, number | null>;
		/** Where the form posts: the page passes its query along so it isn't lost. */
		action?: string;
	}

	let {
		accounts,
		categories,
		locale,
		today,
		values = null,
		error = null,
		simulation = null,
		envelope = null,
		priceMinor = null,
		onclear,
		cardRates = {},
		action = '?/simulate'
	}: Props = $props();

	let busy = $state(false);
	let dialog = $state<HTMLDialogElement | null>(null);
	/** Opens the simulator: the page's header button calls it. */
	export function open() {
		dialog?.showModal();
	}
	/** Where the result shows in the dialog: beside the inputs, or under them on a phone. */
	let resultBox = $state<HTMLElement | null>(null);
	const submit: SubmitFunction = () => {
		busy = true;
		return async ({ result, update }) => {
			await update({ reset: false });
			busy = false;
			// The dialog stays open with the result; on a phone it's under the inputs.
			if (result.type === 'success') {
				await tick();
				resultBox?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
			}
		};
	};
	// svelte-ignore state_referenced_locally
	let accountId = $state(values?.accountId || accounts[0]?.id || '');
	const account = $derived(accounts.find((a) => a.id === accountId));
	// svelte-ignore state_referenced_locally
	let installments = $state(values?.installments || '1');
	/** A card in several payments may pay interest: its rate shows, editable. */
	const onCard = $derived(account?.kind === 'credit_card');
	const cardRate = $derived(account ? (cardRates[account.id] ?? null) : null);
	const percent = $derived(
		new Intl.NumberFormat(locale, { maximumFractionDigits: 2, useGrouping: false })
	);
	const ratePercent = (ppm: number) => `${percent.format(ppm / 10_000)} %`;

	const accountItems = $derived(
		accounts.map((a) => ({
			value: a.id,
			label: a.name,
			detail: formatMoney(a.balanceMinor, a.currency, locale),
			negative: a.balanceMinor < 0
		}))
	);
	const installmentItems = [1, 2, 3, 4, 6, 12].map((count) => ({
		value: String(count),
		label:
			count === 1 ? m.planning_sim_installments_one() : m.planning_sim_installments_many({ count })
	}));
	const expenseCategories = $derived(
		sortCategories(
			categories.filter((c) => c.kind === 'expense'),
			locale
		)
	);
	const categoryItems = $derived([
		{ value: '', label: m.planning_sim_category_none() },
		...expenseCategories.map((c) => ({ value: c.id, label: categoryLabel(c) }))
	]);
	const categoryName = $derived(expenseCategories.find((c) => c.id === values?.categoryId) ?? null);

	const errors: Record<PurchaseFormError | 'generic', () => string> = {
		item: m.planning_sim_error_item,
		amount: m.planning_sim_error_amount,
		account: m.planning_sim_error_account,
		date: m.planning_sim_error_date,
		rate: m.planning_sim_error_rate,
		generic: m.due_error_generic
	};

	const longDate = $derived(
		new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', timeZone: 'UTC' })
	);
	const shortDate = $derived(
		new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
	);
	const at = (date: string) => new Date(`${date}T00:00:00Z`);
	const money = (minor: number) => formatMoney(minor, simulation?.currency ?? 'COP', locale);

	const verdicts = {
		affordable: {
			label: m.planning_sim_verdict_affordable,
			icon: IconCheck,
			tone: 'bg-tertiary-fixed text-tertiary'
		},
		wait: {
			label: m.planning_sim_verdict_wait,
			icon: IconWait,
			tone: 'bg-primary-fixed text-primary'
		},
		not_recommended: {
			label: m.planning_sim_verdict_not_recommended,
			icon: IconBlock,
			tone: 'bg-error-container text-on-error-container'
		}
	};
	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
</script>

{#snippet mainFields()}
	<label class="block space-y-1">
		<span class="text-label-lg">{m.planning_sim_item()}</span>
		<input
			name="itemName"
			required
			maxlength="80"
			value={values?.itemName ?? ''}
			placeholder={m.planning_sim_item_placeholder()}
			class={inputClass}
		/>
	</label>
	<label class="block space-y-1">
		<span class="text-label-lg">{m.planning_sim_price()}</span>
		<input
			name="price"
			required
			inputmode="decimal"
			autocomplete="off"
			{@attach amountInput({ locale, currency: account?.currency })}
			value={values?.price ?? ''}
			class={[inputClass, 'tabular-nums']}
		/>
	</label>
	<label class="block space-y-1">
		<span class="text-label-lg">{m.planning_sim_account()}</span>
		<Select name="accountId" items={accountItems} bind:value={accountId} />
	</label>
{/snippet}

{#snippet moreFields()}
	<DatePicker
		label={m.planning_sim_date()}
		name="on"
		value={values?.on || today}
		min={today}
		{today}
		{locale}
		required
	/>
	<label class="block space-y-1">
		<span class="text-label-lg">{m.planning_sim_installments()}</span>
		<Select name="installments" items={installmentItems} bind:value={installments} />
	</label>
	{#if onCard && installments !== '1'}
		{#key accountId}
			<label class="block space-y-1 sm:col-span-3">
				<span class="text-label-lg">{m.planning_sim_rate()}</span>
				<input
					name="rate"
					inputmode="decimal"
					autocomplete="off"
					value={values?.accountId === accountId && values.rate !== ''
						? values.rate
						: cardRate !== null
							? percent.format(cardRate / 10_000)
							: ''}
					class={[inputClass, 'tabular-nums']}
				/>
				<span class="block text-body-sm text-on-surface-variant">
					{cardRate === null ? m.planning_sim_rate_missing() : m.planning_sim_rate_hint()}
				</span>
			</label>
		{/key}
	{/if}
	<label class="block space-y-1">
		<span class="text-label-lg">{m.planning_sim_category()}</span>
		<Select name="categoryId" items={categoryItems} value={values?.categoryId ?? ''} />
	</label>
{/snippet}

{#snippet submitButton(full: boolean)}
	<button
		type="submit"
		disabled={busy}
		class={[
			'inline-flex items-center justify-center gap-2 rounded-2xl bg-inverse-surface px-6 py-3 text-title-sm text-inverse-on-surface transition hover:brightness-110 disabled:opacity-60',
			full && 'w-full'
		]}
	>
		{#if busy}<Spinner />{/if}{m.planning_sim_submit()}
	</button>
{/snippet}

<!-- The verdict, why, the payments and the budget envelope. -->
{#snippet result()}
	{#if simulation && values}
		{const verdict = $derived(verdicts[simulation.verdict])}
		<div class="space-y-4" aria-live="polite">
			<span
				class={[
					'inline-flex items-center gap-2 rounded-full px-3 py-1 text-label-lg',
					verdict.tone
				]}
			>
				<verdict.icon class="size-5" aria-hidden="true" />{verdict.label()}
			</span>
			<p class="text-body-lg">
				{#if simulation.verdict === 'affordable'}
					{m.planning_sim_affordable_detail({
						date: longDate.format(at(values.on || today)),
						amount: money(simulation.lowest.balanceMinor),
						lowestDate: longDate.format(at(simulation.lowest.date))
					})}
				{:else if simulation.verdict === 'wait' && simulation.recommendedOn}
					{m.planning_sim_wait_detail({
						date: longDate.format(at(values.on || today)),
						recommended: longDate.format(at(simulation.recommendedOn))
					})}
				{:else}
					{m.planning_sim_not_recommended_detail({ cushion: money(simulation.cushionMinor) })}
				{/if}
			</p>
			{#if simulation.alternativeInstallments}
				<p class="text-body-md text-on-surface-variant">
					{m.planning_sim_alternative({ count: simulation.alternativeInstallments })}
				</p>
			{/if}
			<div>
				<h3 class="mb-1 text-label-md tracking-wider text-on-surface-variant uppercase">
					{m.planning_sim_payments()}
				</h3>
				<ul class="space-y-1 text-body-md">
					{#each simulation.payments as payment (payment.date)}
						<li class="flex justify-between gap-3">
							<span class="first-letter:uppercase">
								{shortDate.format(at(payment.date)).replace('.', '')}
							</span>
							<span class="text-end tabular-nums">
								-{money(payment.amountMinor)}
								{#if payment.interestMinor > 0}
									<span class="block text-body-sm text-on-surface-variant">
										{m.planning_sim_payment_interest({ amount: money(payment.interestMinor) })}
									</span>
								{/if}
							</span>
						</li>
					{/each}
				</ul>
				{#if simulation.onCredit}
					<p class="mt-2 flex items-start gap-2 text-body-sm text-on-surface-variant">
						<IconCard class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
						<span>
							{m.planning_sim_on_credit()}
							{#if simulation.payments.length > 1}
								{simulation.interestMinor > 0 && priceMinor !== null
									? m.planning_sim_interest({
											rate: ratePercent(simulation.annualRatePpm),
											interest: money(simulation.interestMinor),
											total: money(priceMinor + simulation.interestMinor)
										})
									: m.planning_sim_no_interest()}
							{/if}
						</span>
					</p>
				{/if}
			</div>
			{#if envelope && categoryName && priceMinor !== null}
				{const left = $derived(envelope.limitMinor - envelope.spentMinor - priceMinor)}
				<p
					class={[
						'rounded-2xl px-4 py-3 text-body-md',
						left < 0 ? 'bg-error-container text-on-error-container' : 'bg-surface-container-lowest'
					]}
				>
					{left < 0
						? m.planning_sim_envelope_over({
								category: categoryLabel(categoryName),
								over: money(-left),
								limit: money(envelope.limitMinor)
							})
						: m.planning_sim_envelope({
								category: categoryLabel(categoryName),
								left: money(left),
								limit: money(envelope.limitMinor)
							})}
				</p>
			{/if}
			<button
				type="button"
				class="rounded-xl px-3 py-1.5 text-label-lg text-on-surface-variant hover:bg-surface-container"
				onclick={onclear}
			>
				{m.planning_sim_clear()}
			</button>
		</div>
	{/if}
{/snippet}

{#snippet heading()}
	<div>
		<h2 id="simulator-title" class="flex items-center gap-2 text-headline-md">
			<IconCalculate class="size-6 text-primary" aria-hidden="true" />{m.planning_sim_title()}
		</h2>
		<p class="text-body-sm text-on-surface-variant">{m.planning_sim_intro()}</p>
	</div>
{/snippet}

<!-- The simulator opens in a dialog (the page's header button calls `open()`). Its result shows in
     the dialog, and stays above the chart once it's closed. -->
{#if simulation}
	<div class="mb-4 rounded-3xl bg-surface-container-low p-5">{@render result()}</div>
{/if}
<dialog
	bind:this={dialog}
	aria-labelledby="simulator-title"
	class={[
		'mx-auto my-auto max-h-[92dvh] w-full overflow-y-auto rounded-card bg-surface-container-lowest p-6 shadow-2xl backdrop:bg-inverse-surface/40',
		simulation ? 'max-w-5xl' : 'max-w-xl'
	]}
>
	<div class="mb-4 flex items-start justify-between gap-3">
		{@render heading()}
		<button
			type="button"
			onclick={() => dialog?.close()}
			aria-label={m.planning_sim_close()}
			class="flex size-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low"
		>
			<IconClose class="size-5" aria-hidden="true" />
		</button>
	</div>
	<div class={['grid gap-6', simulation && 'lg:grid-cols-2']}>
		<form method="POST" {action} {@attach enhanced(submit)} class="space-y-4">
			{#if error}<FormError message={errors[error]()} />{/if}
			{@render mainFields()}
			<div class="grid gap-4 sm:grid-cols-3">{@render moreFields()}</div>
			{@render submitButton(true)}
		</form>
		{#if simulation}
			<div bind:this={resultBox} class="h-fit scroll-mt-4 rounded-3xl bg-surface-container-low p-5">
				{@render result()}
				<p class="mt-4 text-body-sm text-on-surface-variant">{m.planning_sim_chart_hint()}</p>
			</div>
		{/if}
	</div>
</dialog>
