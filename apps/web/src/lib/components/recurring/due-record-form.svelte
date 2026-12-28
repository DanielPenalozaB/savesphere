<script lang="ts">
	import type { Account, DueRecurring } from '@savesphere/contracts';
	import { enhanced } from '#lib/enhance.ts';
	import { amountInput } from '#lib/amount-input.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';
	import Select from '#lib/components/ui/select.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from '#lib/toast.svelte.ts';

	/**
	 * Records one date of a recurring item as a movement (posts to `?/postDue`): amount, account and
	 * date can change, e.g. a utility bill. `early`: an upcoming date paid ahead, dated today.
	 */
	interface Props {
		item: DueRecurring;
		early?: boolean;
		accounts: Account[];
		locale: string;
		/** The user's today (YYYY-MM-DD). */
		today: string;
		error?: string | null;
		oncancel: () => void;
		/** After it was saved. */
		ondone: () => void;
		class?: string;
	}

	let {
		item,
		early = false,
		accounts,
		locale,
		today,
		error = null,
		oncancel,
		ondone,
		class: className = ''
	}: Props = $props();

	let busy = $state(false);
	const accountItems = $derived(
		accounts
			.filter((a) => !a.archivedAt)
			.map((a) => ({
				value: a.id,
				label: a.name,
				detail: formatMoney(a.balanceMinor, a.currency, locale),
				negative: a.balanceMinor < 0
			}))
	);
	const secondary =
		'rounded-xl px-3 py-1.5 text-label-lg text-on-surface-variant transition hover:bg-surface-container-low disabled:opacity-60';
	const primary =
		'rounded-xl bg-primary-container px-3 py-1.5 text-label-lg text-on-primary transition hover:brightness-105 disabled:opacity-60';
</script>

<form
	method="POST"
	action="?/postDue"
	{@attach enhanced(() => {
		busy = true;
		return async ({ result, update }) => {
			if (result.type === 'success') {
				toast(m.due_recorded());
				ondone();
			}
			await update({ reset: false });
			busy = false;
		};
	})}
	class={['space-y-3 rounded-2xl bg-surface-container-low p-3', className]}
>
	<input type="hidden" name="id" value={item.recurringId} />
	<input type="hidden" name="dueOn" value={item.dueOn} />
	<div class="grid gap-3 sm:grid-cols-3">
		<label class="block space-y-1">
			<span class="text-label-lg">{m.due_amount()}</span>
			<input
				name="amount"
				{@attach amountInput({ locale, currency: item.currency })}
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
			value={early ? today : item.dueOn}
			max={today}
			{today}
			{locale}
			required
		/>
	</div>
	{#if error}<FormError message={error} />{/if}
	<div class="flex justify-end gap-1">
		<button type="button" class={secondary} onclick={oncancel}>{m.due_cancel()}</button>
		<button type="submit" class={primary} disabled={busy}>{m.due_confirm()}</button>
	</div>
</form>
