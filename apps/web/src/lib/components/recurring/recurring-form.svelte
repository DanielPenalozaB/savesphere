<script lang="ts">
	import { amountInput } from '#lib/amount-input.ts';
	import type { Account, Category, RecurringItem, RecurringKind } from '@savesphere/contracts';
	import { enhanced } from '#lib/enhance.ts';
	import { categoryLabel, sortCategories } from '#lib/categories.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { weekOfMonthName } from '#lib/recurring.ts';
	import type { RecurringFormError } from '#lib/server/recurring-form.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import Select from '#lib/components/ui/select.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';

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
	// svelte-ignore state_referenced_locally
	let monthlyBy = $state<'day' | 'weekday'>(
		item?.cadence.frequency === 'monthly' && 'weekOfMonth' in item.cadence ? 'weekday' : 'day'
	);
	let busy = $state(false);

	const kindCategories = $derived(
		sortCategories(
			categories.filter((c) => c.kind === kind),
			locale
		)
	);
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
		item && 'dayOfMonth' in item.cadence ? item.cadence.dayOfMonth : Number(today.slice(8))
	);
	/** The weekday the item falls on: its own, or today's for a new one. */
	const weekday = $derived(
		item && 'weekday' in item.cadence
			? item.cadence.weekday
			: new Date(`${today}T00:00:00Z`).getUTCDay()
	);
	/** Its position in the month: its own, or today's (the last one in the month's last week). */
	const weekOfMonth = $derived.by(() => {
		if (item && 'weekOfMonth' in item.cadence) return item.cadence.weekOfMonth;
		const date = new Date(`${today}T00:00:00Z`);
		const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
		return date.getUTCDate() > last - 7 ? -1 : Math.ceil(date.getUTCDate() / 7);
	});
	const weeks = $derived(
		([1, 2, 3, 4, -1] as const).map((week) => {
			const name = weekOfMonthName(week);
			return { value: String(week), label: name.charAt(0).toUpperCase() + name.slice(1) };
		})
	);
	const weekdayItems = $derived(weekdays.map((w) => ({ value: String(w.value), label: w.label })));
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

{#snippet monthlyByField()}
	<label class="block space-y-1">
		<span class="text-label-lg">{m.recurring_monthly_by()}</span>
		<Select
			name="monthlyBy"
			items={[
				{ value: 'day', label: m.recurring_monthly_by_day() },
				{ value: 'weekday', label: m.recurring_monthly_by_weekday() }
			]}
			bind:value={monthlyBy}
		/>
	</label>
{/snippet}

<form
	method="POST"
	class="space-y-4"
	{@attach enhanced(() => {
		busy = true;
		return async ({ result, update }) => {
			if (result.type === 'redirect') toast(savedMessage);
			await update({ reset: false });
			busy = false;
		};
	})}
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
				{@attach amountInput({ locale, currency: item?.currency })}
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
			<Select
				name="accountId"
				items={accounts.map((a) => ({ value: a.id, label: `${a.name} · ${a.currency}` }))}
				value={item?.accountId ?? accounts[0]?.id}
			/>
		</label>
	</div>

	<label class="block space-y-1">
		<span class="text-label-lg">{m.recurring_category()}</span>
		<Select
			name="categoryId"
			items={kindCategories.map((c) => ({ value: c.id, label: categoryLabel(c) }))}
			value={item?.kind === kind ? item.categoryId : kindCategories[0]?.id}
		/>
		{#if kind === 'expense'}
			<span class="block text-body-sm text-on-surface-variant">{m.recurring_category_hint()}</span>
		{/if}
	</label>

	<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_7rem]">
		<label class="block space-y-1">
			<span class="text-label-lg">{m.recurring_frequency()}</span>
			<Select
				name="frequency"
				items={[
					{ value: 'monthly', label: m.recurring_frequency_monthly() },
					{ value: 'yearly', label: m.recurring_frequency_yearly() },
					{ value: 'weekly', label: m.recurring_frequency_weekly() }
				]}
				bind:value={frequency}
			/>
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
			<Select name="weekday" items={weekdayItems} value={String(weekday)} />
		</label>
	{:else if frequency === 'monthly' && monthlyBy === 'weekday'}
		{@render monthlyByField()}
		<div class="grid gap-4 sm:grid-cols-2">
			<label class="block space-y-1">
				<span class="text-label-lg">{m.recurring_week()}</span>
				<Select name="weekOfMonth" items={weeks} value={String(weekOfMonth)} />
			</label>
			<label class="block space-y-1">
				<span class="text-label-lg">{m.recurring_weekday()}</span>
				<Select name="weekday" items={weekdayItems} value={String(weekday)} />
			</label>
		</div>
		<p class="-mt-2 text-body-sm text-on-surface-variant">{m.recurring_weekday_hint()}</p>
	{:else}
		{#if frequency === 'monthly'}
			{@render monthlyByField()}
		{/if}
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
		<DatePicker
			label={m.recurring_starts()}
			name="startsOn"
			value={item?.startsOn ?? today}
			{today}
			{locale}
			required
		/>
		<DatePicker
			label={m.recurring_ends()}
			name="endsOn"
			value={item?.endsOn ?? ''}
			hint={m.recurring_ends_hint()}
			{today}
			{locale}
		/>
	</div>

	<label class="flex cursor-pointer items-start gap-3 rounded-2xl bg-surface-container-low p-4">
		<input
			type="checkbox"
			name="autoPost"
			checked={item?.autoPost ?? false}
			class="mt-0.5 size-5 shrink-0 rounded accent-primary"
		/>
		<span>
			<span class="block text-label-lg">{m.recurring_auto_post()}</span>
			<span class="block text-body-sm text-on-surface-variant">{m.recurring_auto_post_hint()}</span>
		</span>
	</label>

	<button
		type="submit"
		disabled={busy}
		aria-busy={busy}
		class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60 sm:w-auto"
	>
		{#if busy}<Spinner />{/if}{submitLabel}
	</button>
</form>
