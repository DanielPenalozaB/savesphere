<script lang="ts">
	import { amountInput } from '#lib/amount-input.ts';
	import type { Account, Category, Payslip } from '@savesphere/contracts';
	import { enhanced } from '#lib/enhance.ts';
	import { resolve } from '$app/paths';
	import { categoryIcon, categoryLabel, sortCategories } from '#lib/categories.ts';
	import { page } from '$app/state';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import FormError from '#lib/components/form/form-error.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import IconWarning from '~icons/material-symbols/warning-outline';
	import { formatMoney, parseAmount } from '#lib/money.ts';
	import { overdraftAfter } from '#lib/transactions.ts';
	import Spinner from '#lib/components/spinner.svelte';
	import type {
		TransactionFormError,
		TransactionFormValues
	} from '#lib/server/transaction-form.ts';
	import Select from '#lib/components/ui/select.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';
	import PayslipLines from '#lib/components/payroll/payslip-lines.svelte';
	import ItemLines from '#lib/components/ledger/item-lines.svelte';
	import IconList from '~icons/material-symbols/list-alt-outline';
	import { blankPayslip, payslipToValues } from '#lib/payroll.ts';
	import type { PayslipFormValues } from '#lib/server/payslip-form.ts';
	import IconReceipt from '~icons/material-symbols/receipt-long-outline';
	import IconCopy from '~icons/material-symbols/content-copy-outline';

	interface Props {
		accounts: Account[];
		categories: Category[];
		/** Today in the user's time zone (YYYY-MM-DD). */
		today: string;
		clientRef: string;
		values?: TransactionFormValues | null;
		error?: TransactionFormError | 'generic' | null;
		/** Called after a successful save instead of navigating (the sheet closes itself). */
		onsaved?: () => void;
		oncancel?: () => void;
		/** On a full page: "Cancel" links back to Activity (works before the page loads). */
		cancelLink?: boolean;
		/** Where it posts: a new movement by default, or an edit page's action. */
		action?: string;
		submitLabel?: string;
		/** When editing: the movement's current entries, left out of the balances it checks. */
		excluded?: { accountId: string; amountMinor: number }[];
	}

	let {
		accounts,
		categories,
		today,
		clientRef,
		values = null,
		error = $bindable(null),
		onsaved,
		oncancel,
		cancelLink = false,
		action = resolve('activity/new'),
		submitLabel = m.tx_save(),
		excluded = []
	}: Props = $props();

	// svelte-ignore state_referenced_locally
	const initial = values;
	let kind = $state<TransactionFormValues['kind']>(initial?.kind ?? 'expense');
	// svelte-ignore state_referenced_locally
	const firstAccounts = accounts;
	let accountId = $state(initial?.accountId || firstAccounts[0]?.id || '');
	let toAccountId = $state(
		initial?.toAccountId || firstAccounts.find((a) => a.id !== accountId)?.id || ''
	);
	let categoryId = $state(initial?.categoryId ?? '');
	// svelte-ignore state_referenced_locally
	let date = $state(initial?.date || today);
	/** An income recorded with its payslip: the amount is the payslip's net. */
	let withPayslip = $state(Boolean(initial?.payslip));
	const payslipMode = $derived(kind === 'income' && withPayslip);
	let payslipNet = $state(0);
	/** An expense recorded with its detail: the amount is the sum of what was bought. */
	let withItems = $state(Boolean(initial?.items));
	const itemsMode = $derived(kind === 'expense' && withItems);
	let itemsSum = $state(0);
	/** The amount comes from the payslip's net or the detail's sum, not typed. */
	const derivedAmount = $derived(payslipMode ? payslipNet : itemsMode ? itemsSum : null);
	/** The latest payslip of an income in this category, offered as a copy. */
	let latestPayslip = $state<Payslip | null>(null);
	// svelte-ignore state_referenced_locally
	let payslipStart = $state<PayslipFormValues>(initial?.payslip ?? blankPayslip(today.slice(0, 7)));
	let payslipVersion = $state(0);
	$effect(() => {
		if (!payslipMode || !categoryId) {
			latestPayslip = null;
			return;
		}
		const category = categoryId;
		fetch(`/api/payslips/latest?categoryId=${category}`)
			.then((response) => (response.ok ? response.json() : null))
			.then((body: { data: Payslip | null } | null) => {
				if (categoryId === category) latestPayslip = body?.data ?? null;
			})
			.catch(() => (latestPayslip = null));
	});
	function copyPayslip() {
		if (!latestPayslip) return;
		payslipStart = payslipToValues(latestPayslip, locale, date.slice(0, 7));
		payslipVersion++;
	}
	let busy = $state(false);
	let amountText = $state(initial?.amount ?? '');

	const account = $derived(accounts.find((a) => a.id === accountId));
	const toAccount = $derived(accounts.find((a) => a.id === toAccountId));
	const crossCurrency = $derived(
		kind === 'transfer' && account && toAccount && account.currency !== toAccount.currency
	);
	const visibleCategories = $derived(
		sortCategories(
			categories.filter((c) => c.kind === kind),
			getLocale()
		)
	);
	const kinds = [
		{ value: 'expense', label: m.kind_expense },
		{ value: 'income', label: m.kind_income },
		{ value: 'transfer', label: m.kind_transfer }
	] as const;
	const errors: Record<NonNullable<Props['error']>, () => string> = {
		amount: m.tx_error_amount,
		amount_received: m.tx_error_amount,
		account: m.tx_error_account,
		category: m.tx_error_category,
		same_account: m.tx_error_same_account,
		payslip: m.tx_error_payslip,
		items: m.tx_error_items,
		generic: m.tx_error_generic
	};
	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
	const locale = $derived(page.data.locale ?? getLocale());
	/** Below zero after this movement: warn, but let it through (it happened at the bank). */
	/** Balances without this movement, when editing it. */
	const balanceOf = (a: Account) =>
		a.balanceMinor -
		excluded.filter((e) => e.accountId === a.id).reduce((t, e) => t + e.amountMinor, 0);
	const overdraft = $derived(
		overdraftAfter(
			account && { kind: account.kind, balanceMinor: balanceOf(account) },
			kind,
			derivedAmount ?? (account ? parseAmount(amountText, account.currency, locale) : null)
		)
	);

	/** Each account with its balance, and its currency only when the user has more than one. */
	const accountItems = $derived.by(() => {
		const mixed = new Set(accounts.map((a) => a.currency)).size > 1;
		return accounts.map((a) => ({
			value: a.id,
			label: mixed ? `${a.name} · ${a.currency}` : a.name,
			detail: formatMoney(a.balanceMinor, a.currency, locale),
			negative: a.balanceMinor < 0
		}));
	});
</script>

<form
	method="POST"
	{action}
	class="space-y-5"
	{@attach enhanced(() => {
		busy = true;
		return async ({ result, update }) => {
			busy = false;
			if (result.type === 'redirect' && onsaved) {
				onsaved();
				return;
			}
			if (result.type === 'failure') {
				error = (result.data?.error as Props['error']) ?? 'generic';
				return;
			}
			await update();
		};
	})}
>
	<input type="hidden" name="clientRef" value={clientRef} />
	{#if error}<FormError message={errors[error]()} />{/if}

	<fieldset>
		<legend class="sr-only">{m.tx_form_title()}</legend>
		<div class="grid grid-cols-3 gap-1 rounded-2xl bg-surface-container-low p-1">
			{#each kinds as option (option.value)}
				<label
					class="cursor-pointer rounded-2xl px-3 py-2 text-center text-label-lg text-on-surface-variant transition has-checked:bg-primary-container has-checked:text-on-primary has-checked:shadow-sm"
				>
					<input type="radio" name="kind" value={option.value} bind:group={kind} class="sr-only" />
					{option.label()}
				</label>
			{/each}
		</div>
	</fieldset>

	<label class="block rounded-3xl bg-surface-container-low px-5 py-4">
		<span class="text-label-sm tracking-wider text-on-surface-variant uppercase">
			{m.tx_amount()}
		</span>
		<span class="mt-1 flex items-baseline gap-2">
			<span class="font-display text-headline-lg text-primary-container">$</span>
			<!-- The amount is what people type first; the quick-add dialog focuses it on open. -->
			<!-- svelte-ignore a11y_autofocus -->
			{#if derivedAmount !== null}
				<input
					name="amount"
					readonly
					value={formatMoney(derivedAmount, account?.currency ?? 'COP', locale, { plain: true })}
					aria-describedby="amount-derived"
					class="w-full border-0 bg-transparent p-0 font-display text-headline-xl text-on-surface focus:ring-0"
				/>
			{:else}
				<input
					name="amount"
					{@attach amountInput({ locale: page.data.locale, currency: account?.currency })}
					autofocus
					inputmode="decimal"
					autocomplete="off"
					required
					value={initial?.amount ?? ''}
					oninput={(event) => (amountText = event.currentTarget.value)}
					placeholder="0"
					class="w-full border-0 bg-transparent p-0 font-display text-headline-xl text-on-surface placeholder:text-on-surface-variant/40 focus:ring-0"
				/>
			{/if}
			<span class="text-title-sm text-on-surface-variant">{account?.currency}</span>
		</span>
	</label>
	{#if derivedAmount !== null}
		<span id="amount-derived" class="-mt-3 block px-5 text-body-sm text-on-surface-variant">
			{payslipMode ? m.tx_amount_from_payslip() : m.tx_amount_from_items()}
		</span>
	{/if}
	{#if overdraft !== null && account}
		<p
			role="status"
			class="-mt-2 flex items-start gap-2 rounded-2xl bg-error-container px-4 py-3 text-body-md text-on-error-container"
		>
			<IconWarning class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
			{m.tx_overdraft_warning({
				account: account.name,
				amount: formatMoney(overdraft, account.currency, locale)
			})}
		</p>
	{/if}

	{#if kind === 'transfer'}
		<div class="grid gap-4 sm:grid-cols-2">
			<label class="block space-y-1">
				<span class="text-label-lg">{m.tx_from_account()}</span>
				<Select name="accountId" items={accountItems} bind:value={accountId} />
			</label>
			<label class="block space-y-1">
				<span class="text-label-lg">{m.tx_to_account()}</span>
				<Select name="toAccountId" items={accountItems} bind:value={toAccountId} />
			</label>
		</div>
		{#if crossCurrency}
			<label class="block space-y-1">
				<span class="text-label-lg">{m.tx_amount_received()} ({toAccount?.currency})</span>
				<input
					name="amountReceived"
					{@attach amountInput({ locale: page.data.locale, currency: toAccount?.currency })}
					inputmode="decimal"
					required
					value={initial?.amountReceived ?? ''}
					class={inputClass}
				/>
				<span class="block px-4 text-body-sm text-on-surface-variant">
					{m.tx_amount_received_hint()}
				</span>
			</label>
		{/if}
	{:else}
		<fieldset>
			<legend class="mb-2 text-label-lg">{m.tx_category()}</legend>
			<div class="grid grid-cols-3 gap-2 sm:grid-cols-4">
				{#each visibleCategories as category (category.id)}
					{const Icon = $derived(categoryIcon(category.icon))}
					<label
						class="flex cursor-pointer flex-col items-center gap-1 rounded-2xl bg-surface-container-low px-2 py-3 text-center text-label-md text-on-surface-variant transition hover:bg-surface-container has-checked:bg-primary-fixed has-checked:text-on-primary-fixed-variant has-checked:ring-2 has-checked:ring-primary-container"
					>
						<input
							type="radio"
							name="categoryId"
							value={category.id}
							bind:group={categoryId}
							required
							class="sr-only"
						/>
						<Icon class="size-6" aria-hidden="true" />
						<span class="line-clamp-2">{categoryLabel(category)}</span>
					</label>
				{/each}
			</div>
		</fieldset>
		<label class="block space-y-1">
			<span class="text-label-lg">{m.tx_account()}</span>
			<Select name="accountId" items={accountItems} bind:value={accountId} />
		</label>
		{#if kind === 'expense'}
			<div class="rounded-3xl bg-surface-container-low p-4">
				<div class="flex items-start gap-3">
					<input
						id="with-items"
						type="checkbox"
						name="withItems"
						bind:checked={withItems}
						aria-describedby="with-items-hint"
						class="mt-1 size-5 cursor-pointer rounded border-outline text-primary-container focus:ring-primary-container"
					/>
					<div>
						<label for="with-items" class="flex cursor-pointer items-center gap-1.5 text-label-lg">
							<IconList class="size-5 text-primary" aria-hidden="true" />{m.tx_with_items()}
						</label>
						<p id="with-items-hint" class="text-body-sm text-on-surface-variant">
							{m.tx_with_items_hint()}
						</p>
					</div>
				</div>
				{#if itemsMode}
					<div class="mt-3">
						<ItemLines
							bind:total={itemsSum}
							lines={initial?.items ?? []}
							currency={account?.currency ?? 'COP'}
							{locale}
						/>
					</div>
				{/if}
			</div>
		{/if}
		{#if kind === 'income'}
			<div class="rounded-3xl bg-surface-container-low p-4">
				<div class="flex items-start gap-3">
					<input
						id="with-payslip"
						type="checkbox"
						name="withPayslip"
						bind:checked={withPayslip}
						aria-describedby="with-payslip-hint"
						class="mt-1 size-5 cursor-pointer rounded border-outline text-primary-container focus:ring-primary-container"
					/>
					<div>
						<label
							for="with-payslip"
							class="flex cursor-pointer items-center gap-1.5 text-label-lg"
						>
							<IconReceipt class="size-5 text-primary" aria-hidden="true" />{m.tx_with_payslip()}
						</label>
						<p id="with-payslip-hint" class="text-body-sm text-on-surface-variant">
							{m.tx_with_payslip_hint()}
						</p>
					</div>
				</div>
				{#if payslipMode}
					{#if latestPayslip}
						<button
							type="button"
							class="mt-3 inline-flex items-center gap-1.5 rounded-xl px-2 py-1 text-label-lg text-primary hover:bg-primary-fixed"
							onclick={copyPayslip}
						>
							<IconCopy class="size-5" aria-hidden="true" />{m.payslip_copy({
								period: new Intl.DateTimeFormat(locale, {
									month: 'long',
									year: 'numeric',
									timeZone: 'UTC'
								}).format(new Date(`${latestPayslip.period}-01T00:00:00Z`))
							})}
						</button>
					{/if}
					<div class="mt-3">
						{#key payslipVersion}
							<PayslipLines
								bind:net={payslipNet}
								values={payslipStart}
								currency={account?.currency ?? 'COP'}
								{locale}
								period={date.slice(0, 7)}
							/>
						{/key}
					</div>
				{/if}
			</div>
		{/if}
	{/if}

	<div class="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
		<DatePicker
			label={m.tx_date()}
			name="date"
			bind:value={date}
			max={today}
			{today}
			locale={page.data.locale}
			required
		/>
		<label class="block space-y-1">
			<span class="text-label-lg">{m.tx_description()}</span>
			<input
				name="description"
				maxlength="200"
				value={initial?.description ?? ''}
				placeholder={m.tx_description_placeholder()}
				class={inputClass}
			/>
		</label>
	</div>

	<div class="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
		{#if oncancel}
			<button
				type="button"
				onclick={oncancel}
				class="rounded-2xl px-6 py-3 text-label-lg text-on-surface-variant hover:bg-surface-container-low"
			>
				{m.tx_cancel()}
			</button>
		{:else if cancelLink}
			<a
				href={resolve('activity')}
				class="rounded-2xl px-6 py-3 text-center text-label-lg text-on-surface-variant hover:bg-surface-container-low"
			>
				{m.tx_cancel()}
			</a>
		{/if}
		<button
			type="submit"
			disabled={busy}
			aria-busy={busy}
			class="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60"
		>
			{#if busy}<Spinner />{/if}{overdraft !== null ? m.tx_save_anyway() : submitLabel}
		</button>
	</div>
</form>
