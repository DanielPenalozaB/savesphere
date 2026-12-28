<script lang="ts">
	import { amountInput } from '#lib/amount-input.ts';
	import { page } from '$app/state';
	import { SUPPORTED_CURRENCIES, type AccountKind } from '@savesphere/contracts';
	import { enhanced } from '#lib/enhance.ts';
	import { resolve } from '$app/paths';
	import { accountKindLabels } from '#lib/accounts.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import Spinner from '#lib/components/spinner.svelte';
	import { toast } from '#lib/toast.svelte.ts';
	import type { AccountFormError } from '#lib/server/account-form.ts';
	import Select from '#lib/components/ui/select.svelte';

	interface Props {
		defaultCurrency: string;
		error?: AccountFormError | null;
		/** Called after a successful save instead of navigating. */
		onsaved?: () => void;
	}

	let { defaultCurrency, error = $bindable(null), onsaved }: Props = $props();
	let busy = $state(false);

	const kinds: AccountKind[] = [
		'savings',
		'checking',
		'cash',
		'credit_card',
		'investment',
		'other'
	];
	const errors: Record<AccountFormError, () => string> = {
		name: m.account_error_name,
		amount: m.tx_error_amount,
		duplicate: m.account_error_duplicate,
		generic: m.account_error_generic
	};
	const currencyItems = SUPPORTED_CURRENCIES.map((c) => ({ value: c.code, label: c.code }));
	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
</script>

<form
	method="POST"
	action={resolve('accounts/new')}
	class="space-y-4"
	{@attach enhanced(() => {
		busy = true;
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'redirect') toast(m.account_created());
			if (result.type === 'redirect' && onsaved) return onsaved();
			if (result.type === 'failure') {
				error = (result.data?.error as AccountFormError) ?? 'generic';
				return;
			}
			await update();
		};
	})}
>
	{#if error}<FormError message={errors[error]()} />{/if}
	<label class="block space-y-1">
		<span class="text-label-lg">{m.account_name()}</span>
		<input
			name="name"
			required
			maxlength="80"
			placeholder={m.account_name_placeholder()}
			class={inputClass}
		/>
	</label>
	<div class="grid gap-4 sm:grid-cols-2">
		<label class="block space-y-1">
			<span class="text-label-lg">{m.account_kind()}</span>
			<Select
				name="kind"
				items={kinds.map((kind) => ({ value: kind, label: accountKindLabels[kind]() }))}
			/>
		</label>
		<label class="block space-y-1">
			<span class="text-label-lg">{m.account_currency()}</span>
			<Select name="currency" items={currencyItems} value={defaultCurrency} />
		</label>
	</div>
	<label class="block space-y-1">
		<span class="text-label-lg">{m.account_opening()}</span>
		<input
			name="opening"
			{@attach amountInput({ locale: page.data.locale })}
			inputmode="decimal"
			placeholder="0"
			class={inputClass}
		/>
		<span class="block px-4 text-body-sm text-on-surface-variant">{m.account_opening_hint()}</span>
	</label>
	<button
		type="submit"
		disabled={busy}
		aria-busy={busy}
		class="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60 sm:w-auto"
	>
		{#if busy}<Spinner />{/if}{m.account_save()}
	</button>
</form>
