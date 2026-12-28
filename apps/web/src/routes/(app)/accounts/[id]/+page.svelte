<script lang="ts">
	import { amountInput } from '#lib/amount-input.ts';
	import type { AccountKind, ChargeKind } from '@savesphere/contracts';
	import { chargeCosts, hasGmfExemptionConflict, monthlyFromAnnualPpm } from '@savesphere/core';
	import IconBack from '~icons/material-symbols/arrow-back';
	import IconDelete from '~icons/material-symbols/delete-outline';
	import IconReceipt from '~icons/material-symbols/receipt-long-outline';
	import IconUndo from '~icons/material-symbols/undo';
	import IconCancel from '~icons/material-symbols/do-not-disturb-on-outline';
	import IconWarning from '~icons/material-symbols/warning-outline';
	import { enhanced } from '#lib/enhance.ts';
	import { resolve } from '$app/paths';
	import { accountKindIcons, accountKindLabels } from '#lib/accounts.ts';
	import {
		availableCreditMinor,
		hasGmf,
		isDebt,
		termFieldsFor,
		type TermField
	} from '#lib/account-terms.ts';
	import ChargeCosts from '#lib/components/accounts/charge-costs.svelte';
	import FormError from '#lib/components/form/form-error.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { formatRatePercent, rateInputValue } from '#lib/rates.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps, SubmitFunction } from './$types';
	import Select from '#lib/components/ui/select.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';

	let { data, form }: PageProps = $props();
	let busy = $state<string | null>(null);

	const account = $derived(data.account);
	const terms = $derived(data.terms);
	const KindIcon = $derived(accountKindIcons[account.kind]);
	const fields = $derived(new Set<TermField>(termFieldsFor(account.kind)));
	const debt = $derived(isDebt(account.kind));
	const costs = $derived(chargeCosts(data.charges));
	const available = $derived(availableCreditMinor(account, terms));
	const gmfConflict = $derived(hasGmfExemptionConflict(data.accounts));

	const money = (minor: number) => formatMoney(minor, account.currency, data.locale);
	const plain = (minor: number | null | undefined) =>
		minor ? formatMoney(minor, account.currency, data.locale, { plain: true }) : '';
	const day = (date: string) =>
		new Intl.DateTimeFormat(data.locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(
			new Date(`${date}T00:00:00Z`)
		);

	const chargeKinds: Record<ChargeKind, () => string> = {
		fee: m.account_charge_kind_fee,
		insurance: m.account_charge_kind_insurance,
		other: m.account_charge_kind_other
	};
	const termsErrors = {
		rate: m.account_terms_error_rate,
		amount: m.tx_error_amount,
		day: m.account_terms_error_day,
		term: m.account_terms_error_term,
		date: m.account_terms_error_date,
		generic: m.account_terms_error_generic
	};
	const chargeErrors = {
		name: m.account_charge_error_name,
		amount: m.tx_error_amount,
		generic: m.account_charge_error_generic
	};
	const accountErrors = {
		name: m.account_error_name,
		duplicate: m.account_error_duplicate,
		kind: m.account_edit_error_kind,
		goals: m.account_edit_error_goals,
		generic: m.account_edit_error_generic
	};
	const adjustErrors = {
		amount: m.tx_error_amount,
		same: m.account_adjust_error_same,
		generic: m.account_adjust_error_generic
	};
	const accountError = $derived(
		form?.action === 'account' && 'error' in form && form.error ? accountErrors[form.error]() : null
	);
	const adjustError = $derived(
		form?.action === 'adjust' && 'error' in form && form.error ? adjustErrors[form.error]() : null
	);
	const kinds = Object.keys(accountKindLabels) as AccountKind[];
	const termsError = $derived(
		form?.action === 'terms' && 'error' in form && form.error ? termsErrors[form.error]() : null
	);
	const chargeError = $derived(
		form?.action === 'charge' && 'error' in form && form.error ? chargeErrors[form.error]() : null
	);

	const submit =
		(name: string, success: () => string, reset = false): SubmitFunction =>
		() => {
			busy = name;
			return async ({ result, update }) => {
				if (result.type === 'success') toast(success());
				await update({ reset: reset && result.type === 'success' });
				busy = null;
			};
		};

	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
	const primaryButton =
		'inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60';
	const iconButton =
		'inline-flex size-9 items-center justify-center rounded-full text-on-surface-variant transition hover:bg-surface-container-high disabled:opacity-60';
</script>

<svelte:head>
	<title>{account.name} · {m.app_name()}</title>
</svelte:head>

<a
	href={resolve('')}
	class="mb-4 inline-flex items-center gap-1 text-label-lg text-on-surface-variant transition hover:text-primary"
>
	<IconBack class="size-5" aria-hidden="true" />{m.account_detail_back()}
</a>

<header class="mb-6 card">
	<div class="flex items-center gap-3">
		<span
			class="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary-fixed text-primary"
		>
			<KindIcon class="size-6" aria-hidden="true" />
		</span>
		<div class="min-w-0">
			<h1 class="truncate text-headline-lg md:text-headline-xl">{account.name}</h1>
			<p class="text-body-md text-on-surface-variant">
				{accountKindLabels[account.kind]()}{terms?.institution ? ` · ${terms.institution}` : ''}
			</p>
		</div>
	</div>
	<p class="mt-4 text-label-md text-on-surface-variant">
		{debt ? m.account_detail_owed() : m.account_detail_balance()}
	</p>
	<p
		class={[
			'font-display text-headline-lg tabular-nums',
			account.balanceMinor < 0 ? 'text-error' : 'text-on-surface'
		]}
	>
		{money(debt ? Math.abs(account.balanceMinor) : account.balanceMinor)}
	</p>
	<div class="mt-3 flex flex-wrap gap-2 text-label-md">
		{#if terms?.annualRatePpm != null}
			<span class="rounded-2xl bg-surface-container-high px-3 py-1 text-on-surface-variant">
				{m.account_terms_rate_equivalent({
					ea: formatRatePercent(terms.annualRatePpm, data.locale),
					mv: formatRatePercent(monthlyFromAnnualPpm(terms.annualRatePpm), data.locale)
				})}
			</span>
		{/if}
		{#if terms?.creditLimitMinor}
			<span class="rounded-2xl bg-surface-container-high px-3 py-1 text-on-surface-variant">
				{m.account_detail_limit({ amount: money(terms.creditLimitMinor) })}
			</span>
		{/if}
		{#if available !== null}
			<span class="rounded-2xl bg-surface-container-high px-3 py-1 text-on-surface-variant">
				{m.account_detail_available({ amount: money(available) })}
			</span>
		{/if}
		{#if account.gmfExempt}
			<span class="text-on-tertiary-container rounded-2xl bg-tertiary-container px-3 py-1">
				{m.account_detail_gmf_chip()}
			</span>
		{/if}
	</div>
</header>

<div class="grid gap-6 lg:grid-cols-2">
	<section class="card" aria-labelledby="terms-title">
		<h2 id="terms-title" class="text-title-lg">{m.account_terms_title()}</h2>
		{#if fields.size === 0}
			<p class="mt-1 text-body-sm text-on-surface-variant">{m.account_terms_none()}</p>
		{:else}
			<p class="mb-4 text-body-sm text-on-surface-variant">
				{debt ? m.account_terms_intro_debt() : m.account_terms_intro_saving()}
			</p>
			<form
				method="POST"
				action="?/terms"
				class="space-y-4"
				{@attach enhanced(submit('terms', m.account_terms_saved))}
			>
				{#if termsError}<FormError message={termsError} />{/if}
				{#if fields.has('institution')}
					<label class="block space-y-1">
						<span class="text-label-lg">{m.account_terms_institution()}</span>
						<input
							name="institution"
							maxlength="80"
							value={terms?.institution ?? ''}
							class={inputClass}
						/>
					</label>
				{/if}
				{#if fields.has('rate')}
					<div class="grid grid-cols-[1fr_auto] items-end gap-2">
						<label class="block space-y-1">
							<span class="text-label-lg">
								{debt ? m.account_terms_rate_debt() : m.account_terms_rate_saving()}
							</span>
							<input
								name="rate"
								inputmode="decimal"
								placeholder="0"
								value={terms?.annualRatePpm != null
									? rateInputValue(terms.annualRatePpm, data.locale)
									: ''}
								class={inputClass}
							/>
						</label>
						<label class="block space-y-1">
							<span class="sr-only">{m.account_terms_rate_type()}</span>
							<Select
								name="rateType"
								items={[
									{ value: 'ea', label: m.account_terms_rate_ea() },
									{ value: 'mv', label: m.account_terms_rate_mv() }
								]}
							/>
						</label>
					</div>
				{/if}
				{#if fields.has('creditLimit')}
					<label class="block space-y-1">
						<span class="text-label-lg">{m.account_terms_credit_limit()} ({account.currency})</span>
						<input
							name="creditLimit"
							{@attach amountInput({ locale: data.locale, currency: account.currency })}
							inputmode="decimal"
							value={plain(terms?.creditLimitMinor)}
							class={inputClass}
						/>
					</label>
				{/if}
				{#if fields.has('originalPrincipal')}
					<label class="block space-y-1">
						<span class="text-label-lg">{m.account_terms_principal()} ({account.currency})</span>
						<input
							name="originalPrincipal"
							{@attach amountInput({ locale: data.locale, currency: account.currency })}
							inputmode="decimal"
							value={plain(terms?.originalPrincipalMinor)}
							class={inputClass}
						/>
					</label>
				{/if}
				{#if fields.has('disbursedOn') || fields.has('termMonths')}
					<div class="grid grid-cols-2 gap-2">
						<DatePicker
							label={m.account_terms_disbursed()}
							name="disbursedOn"
							value={terms?.disbursedOn ?? ''}
							locale={data.locale}
						/>
						<label class="block space-y-1">
							<span class="text-label-lg">{m.account_terms_term()}</span>
							<input
								name="termMonths"
								inputmode="numeric"
								value={terms?.termMonths ?? ''}
								class={inputClass}
							/>
						</label>
					</div>
				{/if}
				{#if fields.has('minimumPayment')}
					<label class="block space-y-1">
						<span class="text-label-lg">
							{account.kind === 'loan'
								? m.account_terms_minimum_loan()
								: m.account_terms_minimum_card()}
							({account.currency})
						</span>
						<input
							name="minimumPayment"
							{@attach amountInput({ locale: data.locale, currency: account.currency })}
							inputmode="decimal"
							value={plain(terms?.minimumPaymentMinor)}
							class={inputClass}
						/>
					</label>
				{/if}
				{#if fields.has('cutoffDay')}
					<div class="grid grid-cols-2 gap-2">
						<label class="block space-y-1">
							<span class="text-label-lg">{m.account_terms_cutoff_day()}</span>
							<input
								name="cutoffDay"
								inputmode="numeric"
								placeholder="1–31"
								value={terms?.cutoffDay ?? ''}
								class={inputClass}
							/>
						</label>
						<label class="block space-y-1">
							<span class="text-label-lg">{m.account_terms_payment_day()}</span>
							<input
								name="paymentDueDay"
								inputmode="numeric"
								placeholder="1–31"
								value={terms?.paymentDueDay ?? ''}
								class={inputClass}
							/>
						</label>
					</div>
				{/if}
				{#if fields.has('allowsPrepayment')}
					<label class="flex items-start gap-3">
						<input
							type="checkbox"
							name="allowsPrepayment"
							checked={terms?.allowsPrepayment ?? false}
							class="mt-1 size-5 rounded accent-primary"
						/>
						<span class="text-body-md">{m.account_terms_prepayment()}</span>
					</label>
				{/if}
				{#if hasGmf(account.kind)}
					<div class="space-y-2">
						<label class="flex items-start gap-3">
							<input
								type="checkbox"
								name="gmfExempt"
								checked={account.gmfExempt}
								class="mt-1 size-5 rounded accent-primary"
							/>
							<span>
								<span class="block text-body-md">{m.account_terms_gmf()}</span>
								<span class="block text-body-sm text-on-surface-variant">
									{m.account_terms_gmf_hint()}
								</span>
							</span>
						</label>
						{#if account.gmfExempt && gmfConflict}
							<p
								role="alert"
								class="flex items-start gap-2 rounded-2xl bg-error-container px-4 py-3 text-body-sm text-on-error-container"
							>
								<IconWarning class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
								{m.account_terms_gmf_conflict()}
							</p>
						{/if}
					</div>
				{/if}
				<button
					type="submit"
					disabled={busy !== null}
					aria-busy={busy === 'terms'}
					class={primaryButton}
				>
					{#if busy === 'terms'}<Spinner />{/if}{m.account_terms_save()}
				</button>
			</form>
		{/if}
	</section>

	{#if account.kind !== 'cash'}
		<section class="card" aria-labelledby="charges-title">
			<h2 id="charges-title" class="text-title-lg">{m.account_charges_title()}</h2>
			<p class="mb-4 text-body-sm text-on-surface-variant">{m.account_charges_intro()}</p>

			{#if data.charges.length === 0}
				<div class="mb-6 flex flex-col items-start gap-3 rounded-2xl bg-surface-container-low p-4">
					<span
						class="flex size-10 items-center justify-center rounded-full bg-primary-fixed text-primary"
					>
						<IconReceipt class="size-5" aria-hidden="true" />
					</span>
					<div>
						<h3 class="text-title-md">{m.account_charges_empty_title()}</h3>
						<p class="mt-1 text-body-sm text-on-surface-variant">
							{m.account_charges_empty_body()}
						</p>
					</div>
				</div>
			{:else}
				<ChargeCosts {costs} currency={account.currency} locale={data.locale} />
				<ul class="my-4 space-y-2">
					{#each data.charges as charge (charge.id)}
						<li
							class={[
								'flex items-center gap-3 rounded-2xl bg-surface-container-low px-4 py-3',
								charge.cancelledOn && 'opacity-60'
							]}
						>
							<div class="min-w-0 flex-1">
								<p class={['truncate text-label-lg', charge.cancelledOn && 'line-through']}>
									{charge.name}
								</p>
								<p class="text-body-sm text-on-surface-variant">
									{chargeKinds[charge.kind]()} ·
									{charge.cancelledOn
										? m.account_charge_cancelled({ date: day(charge.cancelledOn) })
										: charge.mandatory
											? m.account_charge_mandatory()
											: m.account_charge_optional()}
								</p>
							</div>
							<span class="font-display text-title-sm whitespace-nowrap tabular-nums">
								{m.account_charge_per_month({ amount: money(charge.monthlyMinor) })}
							</span>
							<form
								method="POST"
								action="?/toggleCharge"
								{@attach enhanced(submit('toggle', m.account_charge_updated))}
							>
								<input type="hidden" name="chargeId" value={charge.id} />
								<input type="hidden" name="cancel" value={charge.cancelledOn ? 'false' : 'true'} />
								<button
									type="submit"
									disabled={busy !== null}
									class={iconButton}
									aria-label={charge.cancelledOn
										? m.account_charge_reactivate({ name: charge.name })
										: m.account_charge_cancel({ name: charge.name })}
									title={charge.cancelledOn
										? m.account_charge_reactivate({ name: charge.name })
										: m.account_charge_cancel({ name: charge.name })}
								>
									{#if charge.cancelledOn}
										<IconUndo class="size-5" aria-hidden="true" />
									{:else}
										<IconCancel class="size-5" aria-hidden="true" />
									{/if}
								</button>
							</form>
							<form
								method="POST"
								action="?/deleteCharge"
								{@attach enhanced(submit('delete', m.account_charge_deleted))}
							>
								<input type="hidden" name="chargeId" value={charge.id} />
								<button
									type="submit"
									disabled={busy !== null}
									class={[iconButton, 'hover:text-error']}
									aria-label={m.account_charge_delete({ name: charge.name })}
									title={m.account_charge_delete({ name: charge.name })}
								>
									<IconDelete class="size-5" aria-hidden="true" />
								</button>
							</form>
						</li>
					{/each}
				</ul>
			{/if}

			<h3 class="text-title-md mb-3">{m.account_charge_add_title()}</h3>
			<form
				method="POST"
				action="?/addCharge"
				class="space-y-4"
				{@attach enhanced(submit('charge', m.account_charge_added, true))}
			>
				{#if chargeError}<FormError message={chargeError} />{/if}
				<label class="block space-y-1">
					<span class="text-label-lg">{m.account_charge_name()}</span>
					<input
						name="name"
						required
						maxlength="80"
						placeholder={m.account_charge_name_placeholder()}
						class={inputClass}
					/>
				</label>
				<div class="grid grid-cols-2 gap-2">
					<label class="block space-y-1">
						<span class="text-label-lg">{m.account_charge_kind()}</span>
						<Select
							name="kind"
							items={Object.entries(chargeKinds).map(([value, label]) => ({
								value,
								label: label()
							}))}
						/>
					</label>
					<label class="block space-y-1">
						<span class="text-label-lg">{m.account_charge_amount()}</span>
						<input
							name="amount"
							{@attach amountInput({ locale: data.locale, currency: account.currency })}
							inputmode="decimal"
							required
							placeholder="0"
							class={inputClass}
						/>
					</label>
				</div>
				<label class="flex items-center gap-3">
					<input type="checkbox" name="mandatory" class="size-5 rounded accent-primary" />
					<span class="text-body-md">{m.account_charge_mandatory_label()}</span>
				</label>
				<button
					type="submit"
					disabled={busy !== null}
					aria-busy={busy === 'charge'}
					class={primaryButton}
				>
					{#if busy === 'charge'}<Spinner />{/if}{m.account_charge_add()}
				</button>
			</form>
		</section>
	{/if}
</div>

<div class="mt-6 grid gap-6 lg:grid-cols-2">
	<section class="card" aria-labelledby="account-title">
		<h2 id="account-title" class="text-title-lg mb-4">{m.account_edit_title()}</h2>
		<form
			method="POST"
			action="?/account"
			class="space-y-4"
			{@attach enhanced(submit('account', m.account_edit_saved))}
		>
			{#if accountError}<FormError message={accountError} />{/if}
			<label class="block space-y-1">
				<span class="text-label-lg">{m.account_name()}</span>
				<input name="name" required maxlength="80" value={account.name} class={inputClass} />
			</label>
			<label class="block space-y-1">
				<span class="text-label-lg">{m.account_kind()}</span>
				<Select
					name="kind"
					items={kinds.map((kind) => ({ value: kind, label: accountKindLabels[kind]() }))}
					value={account.kind}
				/>
				<span class="block text-body-sm text-on-surface-variant">
					{m.account_edit_kind_hint()}
				</span>
			</label>
			<label class="flex items-center gap-3">
				<input
					type="checkbox"
					name="includeInTotals"
					checked={account.includeInTotals}
					class="size-5 rounded accent-primary"
				/>
				<span class="text-body-md">{m.account_edit_include()}</span>
			</label>
			<button
				type="submit"
				disabled={busy !== null}
				aria-busy={busy === 'account'}
				class={primaryButton}
			>
				{#if busy === 'account'}<Spinner />{/if}{m.account_edit_save()}
			</button>
		</form>
	</section>

	<section class="card" aria-labelledby="adjust-title">
		<h2 id="adjust-title" class="text-title-lg">{m.account_adjust_title()}</h2>
		<p class="mb-4 text-body-sm text-on-surface-variant">{m.account_adjust_intro()}</p>
		<form
			method="POST"
			action="?/adjust"
			class="space-y-4"
			{@attach enhanced(submit('adjust', m.account_adjust_saved, true))}
		>
			{#if adjustError}<FormError message={adjustError} />{/if}
			<label class="block space-y-1">
				<span class="text-label-lg">
					{debt ? m.account_adjust_owed() : m.account_adjust_balance()} ({account.currency})
				</span>
				<input
					name="balance"
					{@attach amountInput({ locale: data.locale, currency: account.currency })}
					inputmode="decimal"
					required
					placeholder="0"
					class={inputClass}
				/>
			</label>
			<button
				type="submit"
				disabled={busy !== null}
				aria-busy={busy === 'adjust'}
				class={primaryButton}
			>
				{#if busy === 'adjust'}<Spinner />{/if}{m.account_adjust_save()}
			</button>
		</form>
	</section>
</div>
