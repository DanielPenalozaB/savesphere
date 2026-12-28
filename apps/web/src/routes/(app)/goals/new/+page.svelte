<script lang="ts">
	import { amountInput } from '#lib/amount-input.ts';
	import { SUPPORTED_CURRENCIES } from '@savesphere/contracts';
	import { enhanced } from '#lib/enhance.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Spinner from '#lib/components/spinner.svelte';
	import { toast } from '#lib/toast.svelte.ts';
	import { isLiability } from '#lib/goals.ts';
	import type { GoalFormError } from '#lib/server/goal-form.ts';
	import type { PageProps } from './$types';
	import Select from '#lib/components/ui/select.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';

	let { data, form }: PageProps = $props();
	let busy = $state(false);

	const errors: Record<GoalFormError, () => string> = {
		name: m.goal_error_name,
		amount: m.tx_error_amount,
		date: m.goal_error_date,
		account: m.goal_error_account,
		generic: m.goal_error_generic
	};
	/** Savings-type accounts; the server checks the currency matches the goal's. */
	const holders = $derived(data.accounts.filter((a) => !a.archivedAt && !isLiability(a)));
	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
</script>

<svelte:head>
	<title>{m.goal_new_title()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.goal_new_title()} intro={m.goal_new_intro()} />
<div class="max-w-xl card">
	<form
		method="POST"
		class="space-y-4"
		{@attach enhanced(() => {
			busy = true;
			return async ({ result, update }) => {
				if (result.type === 'redirect') toast(m.goal_created());
				await update({ reset: false });
				busy = false;
			};
		})}
	>
		{#if form?.error}<FormError message={errors[form.error]()} />{/if}
		<label class="block space-y-1">
			<span class="text-label-lg">{m.goal_name()}</span>
			<input
				name="name"
				required
				maxlength="80"
				placeholder={m.goal_name_placeholder()}
				class={inputClass}
			/>
		</label>
		<div class="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
			<label class="block space-y-1">
				<span class="text-label-lg">{m.goal_target()}</span>
				<input
					name="target"
					{@attach amountInput({ locale: data.locale })}
					inputmode="decimal"
					required
					placeholder="0"
					class={inputClass}
				/>
			</label>
			<label class="block space-y-1">
				<span class="text-label-lg">{m.account_currency()}</span>
				<Select
					name="currency"
					items={SUPPORTED_CURRENCIES.map((c) => ({ value: c.code, label: c.code }))}
					value={data.settings.baseCurrency}
				/>
			</label>
		</div>
		<DatePicker
			label={m.goal_date()}
			name="targetDate"
			min={data.today}
			today={data.today}
			locale={data.locale}
		/>
		{#if holders.length > 0}
			<label class="block space-y-1">
				<span class="text-label-lg">{m.goal_account()}</span>
				<Select
					name="accountId"
					items={[
						{ value: '', label: m.goal_account_none() },
						...holders.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))
					]}
				/>
				<span class="block text-body-sm text-on-surface-variant">{m.goal_account_hint()}</span>
			</label>
		{/if}
		<button
			type="submit"
			disabled={busy}
			aria-busy={busy}
			class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60 sm:w-auto"
		>
			{#if busy}<Spinner />{/if}{m.goal_save()}
		</button>
	</form>
</div>
