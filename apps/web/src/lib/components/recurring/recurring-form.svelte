<script lang="ts">
	import type { Account, Category, RecurringItem, RecurringKind } from '@savesphere/contracts';
	import { enhance } from '$app/forms';
	import FormError from '#lib/components/form/form-error.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { RecurringFormError } from '#lib/server/recurring-form.ts';
	import { toast } from '#lib/toast.svelte.ts';

	interface Props {
		/** The item being edited; omitted when creating one. */
		item?: RecurringItem;
		accounts: Account[];
		categories: Category[];
		locale: string;
		today: string;
		error?: RecurringFormError | null;
		submitLabel: string;
		savedMessage: string;
	}

	let { item, accounts, categories, locale, today, error, submitLabel, savedMessage }: Props =
		$props();

	// svelte-ignore state_referenced_locally
	let kind = $state<RecurringKind>(item?.kind ?? 'expense');
	// svelte-ignore state_referenced_locally
	let frequency = $state(item?.cadence.frequency ?? 'monthly');
	let busy = $state(false);

	const kindCategories = $derived(categories.filter((c) => c.kind === kind));
	const months = $derived(
		Array.from({ length: 12 }, (_, index) => ({
			value: index + 1,
			label: new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' }).format(
				new Date(Date.UTC(2026, index, 1))
			)
		}))
	);
	const weekdays = $derived(
		Array.from({ length: 7 }, (_, index) => ({
			value: index,
			label: new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' }).format(
				new Date(Date.UTC(2026, 10, 1 + index))
			)
		}))
	);
	const selectedMonths = $derived(
		new Set(item?.cadence.frequency === 'yearly' ? item.cadence.months : [])
	);
	const day = $derived(
		item && item.cadence.frequency !== 'weekly' ? item.cadence.dayOfMonth : Number(today.slice(8))
	);
	const amountValue = $derived(
		item ? formatMoney(item.amountMinor, item.currency, locale, { plain: true }) : ''
	);

	const errors: Record<RecurringFormError, () => string> = {
		description: m.recurring_error_description,
		amount: m.tx_error_amount,
		account: m.recurring_error_account,
		category: m.recurring_error_category,
		cadence: m.recurring_error_cadence,
		date: m.recurring_error_date,
		generic: m.recurring_error_generic
	};

	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
</script>

<form
	method="POST"
	class="space-y-4"
	use:enhance={() => {
		busy = true;
		return async ({ result, update }) => {
			if (result.type === 'redirect') toast(savedMessage);
			await update({ reset: false });
			busy = false;
		};
	}}
>
	{#if error}<FormError message={errors[error]()} />{/if}

	<fieldset class="grid grid-cols-2 gap-2 rounded-2xl bg-surface-container-low p-1">
		<legend class="sr-only">{m.recurring_kind()}</legend>
		{#each [['expense', m.recurring_kind_expense], ['income', m.recurring_kind_income]] as const as [value, label] (value)}
			<label
				class="cursor-pointer rounded-2xl px-3 py-2 text-center text-label-lg text-on-surface-variant transition has-checked:bg-surface-container-lowest has-checked:text-on-surface has-checked:shadow-sm"
			>
				<input
					type="radio"
					name="kind"
					{value}
					bind:group={kind}
					disabled={item !== undefined}
					class="sr-only"
				/>{label()}
			</label>
		{/each}
	</fieldset>

	<label class="block space-y-1">
		<span class="text-label-lg">{m.recurring_description()}</span>
		<input
			name="description"
			required
			maxlength="80"
			placeholder={kind === 'income'
				? m.recurring_description_income_placeholder()
				: m.recurring_description_placeholder()}
			value={item?.description ?? ''}
			class={inputClass}
		/>
	</label>

	<div class="grid gap-4 sm:grid-cols-2">
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_amount()}</span>
			<input
				name="amount"
				inputmode="decimal"
				required
				placeholder="0"
				value={amountValue}
				class={inputClass}
			/>
		</label>
		<label class="block space-y-1">
			<span class="text-label-lg">
				{kind === 'income' ? m.recurring_account_income() : m.recurring_account()}
			</span>
			<select
				name="accountId"
				required
				value={item?.accountId ?? accounts[0]?.id}
				class={inputClass}
			>
				{#each accounts as account (account.id)}
					<option value={account.id}>{account.name} · {account.currency}</option>
				{/each}
			</select>
		</label>
	</div>

	<label class="block space-y-1">
		<span class="text-label-lg">{m.recurring_category()}</span>
		<select
			name="categoryId"
			required
			value={item?.kind === kind ? item.categoryId : kindCategories[0]?.id}
			class={inputClass}
		>
			{#each kindCategories as category (category.id)}
				<option value={category.id}>{category.name}</option>
			{/each}
		</select>
		{#if kind === 'expense'}
			<span class="block text-body-sm text-on-surface-variant">{m.recurring_category_hint()}</span>
		{/if}
	</label>

	<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_frequency()}</span>
			<select name="frequency" bind:value={frequency} class={inputClass}>
				<option value="monthly">{m.recurring_frequency_monthly()}</option>
				<option value="yearly">{m.recurring_frequency_yearly()}</option>
				<option value="weekly">{m.recurring_frequency_weekly()}</option>
			</select>
		</label>
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_interval()}</span>
			<input
				name="interval"
				inputmode="numeric"
				value={item?.cadence.interval ?? 1}
				class={inputClass}
			/>
		</label>
	</div>

	{#if frequency === 'weekly'}
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_weekday()}</span>
			<select
				name="weekday"
				value={item?.cadence.frequency === 'weekly'
					? item.cadence.weekday
					: new Date(`${today}T00:00:00Z`).getUTCDay()}
				class={inputClass}
			>
				{#each weekdays as weekday (weekday.value)}
					<option value={weekday.value}>{weekday.label}</option>
				{/each}
			</select>
		</label>
	{:else}
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_day()}</span>
			<input name="dayOfMonth" inputmode="numeric" value={day} class={inputClass} />
			<span class="block text-body-sm text-on-surface-variant">{m.recurring_day_hint()}</span>
		</label>
	{/if}

	{#if frequency === 'yearly'}
		<fieldset class="space-y-2">
			<legend class="text-label-lg">{m.recurring_months()}</legend>
			<div class="grid grid-cols-4 gap-2 sm:grid-cols-6">
				{#each months as month (month.value)}
					<label
						class="cursor-pointer rounded-2xl bg-surface-container-low px-2 py-2 text-center text-label-lg text-on-surface-variant transition has-checked:bg-primary-container has-checked:text-on-primary"
					>
						<input
							type="checkbox"
							name="months"
							value={month.value}
							checked={selectedMonths.has(month.value)}
							class="sr-only"
						/>{month.label}
					</label>
				{/each}
			</div>
		</fieldset>
	{/if}

	<div class="grid gap-4 sm:grid-cols-2">
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_starts()}</span>
			<input
				type="date"
				name="startsOn"
				required
				value={item?.startsOn ?? today}
				class={inputClass}
			/>
		</label>
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_ends()}</span>
			<input type="date" name="endsOn" value={item?.endsOn ?? ''} class={inputClass} />
			<span class="block text-body-sm text-on-surface-variant">{m.recurring_ends_hint()}</span>
		</label>
	</div>

	<button
		type="submit"
		disabled={busy}
		aria-busy={busy}
		class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60 sm:w-auto"
	>
		{#if busy}<Spinner />{/if}{submitLabel}
	</button>
</form>
