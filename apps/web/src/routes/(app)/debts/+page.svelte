<script lang="ts">
	import { isDebtKind, type PlanDebtDto } from '@savesphere/contracts';
	import IconDebt from '~icons/material-symbols/credit-card-off-outline';
	import IconPaid from '~icons/material-symbols/check-circle-outline';
	import IconMonthly from '~icons/material-symbols/calendar-month-outline';
	import IconFree from '~icons/material-symbols/celebration-outline';
	import IconUp from '~icons/material-symbols/arrow-upward';
	import IconDown from '~icons/material-symbols/arrow-downward';
	import IconPay from '~icons/material-symbols/payments-outline';
	import IconClose from '~icons/material-symbols/close';
	import IconNext from '~icons/material-symbols/bolt-outline';
	import IconInfo from '~icons/material-symbols/info-outline';
	import IconRepeat from '~icons/material-symbols/autorenew';
	import { tick } from 'svelte';
	import { enhanced } from '#lib/enhance.ts';
	import { resolve } from '$app/paths';
	import { amountInput } from '#lib/amount-input.ts';
	import FormError from '#lib/components/form/form-error.svelte';
	import KpiCard from '#lib/components/ledger/kpi-card.svelte';
	import PaymentCalendar from '#lib/components/debts/payment-calendar.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import Spinner from '#lib/components/spinner.svelte';
	import DatePicker from '#lib/components/ui/date-picker.svelte';
	import Select from '#lib/components/ui/select.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const plan = $derived(data.plan);
	const money = (minor: number) => formatMoney(minor, plan.currency, data.locale);
	const at = (date: string) => new Date(`${date}T00:00:00Z`);
	const longDate = $derived(
		new Intl.DateTimeFormat(data.locale, { day: 'numeric', month: 'long', timeZone: 'UTC' })
	);
	const monthYear = $derived(
		new Intl.DateTimeFormat(data.locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
	);
	const shortMonth = $derived(
		new Intl.DateTimeFormat(data.locale, { month: 'short', year: 'numeric', timeZone: 'UTC' })
	);
	const percent = $derived(new Intl.NumberFormat(data.locale, { maximumFractionDigits: 2 }));
	const rate = (ppm: number) => `${percent.format(ppm / 10_000)} % E.A.`;

	const overallPct = $derived(
		plan.totalStartMinor > 0
			? Math.min(100, Math.floor((plan.totalPaidMinor * 100) / plan.totalStartMinor))
			: 0
	);
	const owing = $derived(plan.debts.filter((d) => d.owedMinor > 0));
	const paidOff = $derived(plan.debts.filter((d) => d.owedMinor === 0));
	const nameOf = (id: string) => plan.debts.find((d) => d.id === id)?.name ?? '';
	/** The plan's next extra payment: the step that moves things forward. */
	const nextExtra = $derived(plan.payments.find((p) => p.extra) ?? null);
	/** Months until the plan ends, with something happening. */
	const months = $derived(
		plan.months.filter((month) => month.minimumMinor + month.extraMinor > 0).slice(0, 36)
	);

	// Recording a payment.
	let dialog = $state<HTMLDialogElement | null>(null);
	let busy = $state(false);
	let payDebt = $state<PlanDebtDto | null>(null);
	let payAmount = $state('');
	const fromAccounts = $derived(
		data.accounts.filter(
			(a) => !a.archivedAt && !isDebtKind(a.kind) && a.currency === plan.currency
		)
	);
	const fromItems = $derived(
		fromAccounts.map((a) => ({
			value: a.id,
			label: a.name,
			detail: formatMoney(a.balanceMinor, a.currency, data.locale),
			negative: a.balanceMinor < 0
		}))
	);
	let fromAccountId = $state('');
	function openPay(debt: PlanDebtDto, amountMinor?: number) {
		payDebt = debt;
		const suggested = amountMinor ?? Math.min(debt.minimumMinor ?? debt.owedMinor, debt.owedMinor);
		payAmount = formatMoney(suggested, plan.currency, data.locale, { plain: true });
		fromAccountId ||=
			[...fromAccounts].sort((a, b) => b.balanceMinor - a.balanceMinor)[0]?.id ?? '';
		dialog?.showModal();
	}
	const payErrors = {
		account: m.debts_pay_error_account,
		amount: m.debts_pay_error_amount,
		date: m.debts_pay_error_date,
		generic: m.due_error_generic
	};
	const payError = $derived(form && 'payError' in form ? form.payError : null);

	// A month's payment made outside the app (or taking that back).
	let coverForm = $state<HTMLFormElement | null>(null);
	let coverId = $state('');
	let coverValue = $state('true');
	async function cover(debt: PlanDebtDto, covered: boolean) {
		coverId = debt.id;
		coverValue = String(covered);
		await tick();
		coverForm?.requestSubmit();
	}
	/** A due date of this month marked as paid outside the app. */
	const coveredNow = (debt: PlanDebtDto) =>
		debt.coveredThrough !== null && debt.coveredThrough.slice(0, 7) === data.today.slice(0, 7);
</script>

<svelte:head>
	<title>{m.nav_debts()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.debts_title()} intro={m.debts_intro()} />

{#if plan.debts.length === 0}
	<section class="card text-center">
		<IconFree class="mx-auto mb-3 size-10 text-tertiary" aria-hidden="true" />
		<h2 class="text-headline-md">{m.debts_empty_title()}</h2>
		<p class="mt-1 text-body-md text-on-surface-variant">{m.debts_empty()}</p>
	</section>
{:else}
	<div class="mb-4 grid grid-cols-2 gap-3 md:mb-6 md:gap-4 xl:grid-cols-4">
		<KpiCard
			label={m.debts_kpi_owed()}
			value={money(plan.totalOwedMinor)}
			icon={IconDebt}
			variant="dark"
		>
			{m.debts_kpi_owed_hint({ count: owing.length })}
		</KpiCard>
		<KpiCard
			label={m.debts_kpi_paid()}
			value={money(plan.totalPaidMinor)}
			icon={IconPaid}
			tone="income"
		>
			{m.debts_kpi_paid_hint({ pct: overallPct })}
		</KpiCard>
		<KpiCard
			label={m.debts_kpi_monthly()}
			value={money(plan.monthlyMinimumMinor)}
			icon={IconMonthly}
		>
			{m.debts_kpi_monthly_hint()}
		</KpiCard>
		<KpiCard
			label={m.debts_kpi_free()}
			value={plan.debtFreeOn ? monthYear.format(at(plan.debtFreeOn)) : '—'}
			icon={IconFree}
			tone="income"
		>
			{plan.debtFreeOn
				? m.debts_kpi_free_hint({ interest: money(plan.interestMinor) })
				: m.debts_kpi_free_none()}
		</KpiCard>
	</div>

	<!-- Overall progress. -->
	<section class="mb-4 card md:mb-6" aria-labelledby="debts-progress-title">
		<div class="mb-2 flex flex-wrap items-baseline justify-between gap-2">
			<h2 id="debts-progress-title" class="text-title-lg">{m.debts_progress_title()}</h2>
			<span class="text-body-md text-on-surface-variant tabular-nums">
				{m.debts_progress_of({
					paid: money(plan.totalPaidMinor),
					start: money(plan.totalStartMinor)
				})}
			</span>
		</div>
		<div
			class="h-4 overflow-hidden rounded-full bg-surface-container"
			role="progressbar"
			aria-valuenow={overallPct}
			aria-valuemin={0}
			aria-valuemax={100}
			aria-labelledby="debts-progress-title"
		>
			<div class="h-full rounded-full bg-tertiary transition-all" style:width="{overallPct}%"></div>
		</div>
		{#if nextExtra}
			{const debt = $derived(plan.debts.find((d) => d.id === nextExtra.debtId))}
			<div
				class="mt-4 flex flex-col gap-3 rounded-2xl bg-primary-fixed px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
			>
				<p class="flex items-start gap-2 text-body-md text-on-primary-fixed-variant">
					<IconNext class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
					<span>
						{debt && nextExtra.amountMinor >= debt.owedMinor
							? m.debts_next_payoff({
									date: longDate.format(at(nextExtra.date)),
									amount: money(nextExtra.amountMinor),
									name: nameOf(nextExtra.debtId)
								})
							: m.debts_next_extra({
									date: longDate.format(at(nextExtra.date)),
									amount: money(nextExtra.amountMinor),
									name: nameOf(nextExtra.debtId)
								})}
					</span>
				</p>
				{#if debt && nextExtra.date <= data.today}
					<button
						type="button"
						class="inline-flex shrink-0 items-center justify-center gap-2 rounded-2xl bg-primary-container px-4 py-2 text-label-lg text-on-primary hover:brightness-105"
						onclick={() => openPay(debt, nextExtra.amountMinor)}
					>
						<IconPay class="size-5" aria-hidden="true" />{m.debts_pay()}
					</button>
				{/if}
			</div>
		{/if}
	</section>

	<!-- The debts, in the plan's order. -->
	<section class="mb-4 md:mb-6" aria-labelledby="debts-list-title">
		<div class="mb-3">
			<h2 id="debts-list-title" class="text-headline-md">{m.debts_list_title()}</h2>
			<p class="text-body-sm text-on-surface-variant">{m.debts_list_intro()}</p>
		</div>
		<ol class="grid gap-3 lg:grid-cols-2">
			{#each owing as debt, index (debt.id)}
				<li class="flex flex-col gap-3 card">
					<header class="flex items-start justify-between gap-3">
						<div class="flex min-w-0 items-center gap-3">
							<span
								class="flex size-9 shrink-0 items-center justify-center rounded-full bg-inverse-surface font-display text-title-sm text-inverse-on-surface"
								aria-label={m.debts_position({ position: index + 1 })}
							>
								{index + 1}
							</span>
							<div class="min-w-0">
								<h3 class="text-title-lg truncate">{debt.name}</h3>
								<p class="truncate text-body-sm text-on-surface-variant">
									{debt.institution ??
										(debt.kind === 'loan' ? m.debts_kind_loan() : m.debts_kind_card())}
								</p>
							</div>
						</div>
						<div class="flex shrink-0 gap-1">
							{#each [['up', IconUp, m.debts_move_up, index === 0], ['down', IconDown, m.debts_move_down, index === owing.length - 1]] as const as [direction, Icon, label, disabled] (direction)}
								<form method="POST" action="?/move" {@attach enhanced()}>
									<input type="hidden" name="id" value={debt.id} />
									<input type="hidden" name="direction" value={direction} />
									<button
										type="submit"
										{disabled}
										aria-label={label({ name: debt.name })}
										class="flex size-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low disabled:opacity-30"
									>
										<Icon class="size-5" aria-hidden="true" />
									</button>
								</form>
							{/each}
						</div>
					</header>

					<div>
						<div class="mb-1 flex items-baseline justify-between gap-2">
							<span class="font-display text-headline-md tabular-nums">
								{money(debt.owedMinor)}
							</span>
							<span class="text-label-lg text-tertiary tabular-nums">{debt.progressPct} %</span>
						</div>
						<div
							class="h-2.5 overflow-hidden rounded-full bg-surface-container"
							role="progressbar"
							aria-valuenow={debt.progressPct}
							aria-valuemin={0}
							aria-valuemax={100}
							aria-label={m.debts_progress_debt({ name: debt.name })}
						>
							<div class="h-full rounded-full bg-tertiary" style:width="{debt.progressPct}%"></div>
						</div>
						<p class="mt-1 text-body-sm text-on-surface-variant tabular-nums">
							{m.debts_paid_of({ paid: money(debt.paidMinor), start: money(debt.startMinor) })}
						</p>
					</div>

					<dl class="grid grid-cols-2 gap-x-4 gap-y-2 text-body-sm sm:grid-cols-3">
						<div>
							<dt class="text-on-surface-variant">{m.debts_payment()}</dt>
							<dd class="tabular-nums">
								{debt.minimumMinor !== null ? money(debt.minimumMinor) : m.debts_no_payment()}
								{#if debt.dueDay}
									<span class="text-on-surface-variant">
										· {m.debts_due_day({ day: debt.dueDay })}
									</span>
								{/if}
							</dd>
						</div>
						<div>
							<dt class="text-on-surface-variant">{m.debts_rate()}</dt>
							<dd class="tabular-nums">
								{debt.annualRatePpm === null
									? m.debts_rate_unknown()
									: debt.annualRatePpm === 0
										? m.debts_rate_none()
										: rate(debt.annualRatePpm)}
							</dd>
						</div>
						<div>
							<dt class="text-on-surface-variant">{m.debts_payoff()}</dt>
							<dd class="font-semibold text-tertiary first-letter:uppercase">
								{debt.projectedPayoffOn
									? monthYear.format(at(debt.projectedPayoffOn))
									: m.debts_payoff_none()}
							</dd>
						</div>
					</dl>

					{#if debt.charges.length > 0}
						<p class="flex items-start gap-2 text-body-sm text-on-surface-variant">
							<IconRepeat class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
							{m.debts_charges({
								items: debt.charges.map((c) => `${c.label} (${money(c.amountMinor)})`).join(', ')
							})}
						</p>
					{/if}

					{#if coveredNow(debt)}
						<p class="flex flex-wrap items-center gap-x-2 text-body-sm text-on-surface-variant">
							<IconPaid class="size-4 shrink-0 text-tertiary" aria-hidden="true" />
							{m.debts_covered({ date: longDate.format(at(debt.coveredThrough!)) })}
							<button
								type="button"
								class="text-label-lg text-primary hover:underline"
								onclick={() => cover(debt, false)}
							>
								{m.debts_covered_undo()}
							</button>
						</p>
					{/if}

					<div class="mt-auto flex flex-wrap items-center justify-between gap-2">
						<a
							href={resolve('/(app)/accounts/[id]', { id: debt.id })}
							class="text-label-lg text-primary hover:underline"
						>
							{m.debts_terms()}
						</a>
						<button
							type="button"
							class="inline-flex items-center gap-2 rounded-2xl bg-primary-container px-4 py-2 text-label-lg text-on-primary shadow-md shadow-primary-container/25 hover:brightness-105"
							onclick={() => openPay(debt)}
						>
							<IconPay class="size-5" aria-hidden="true" />{m.debts_pay()}
						</button>
					</div>
				</li>
			{/each}
		</ol>
	</section>

	{#if plan.payments.length > 0}
		<PaymentCalendar
			payments={plan.payments}
			debts={owing}
			today={data.today}
			locale={data.locale}
			currency={plan.currency}
			onpay={openPay}
			oncover={(debt) => cover(debt, true)}
		/>
	{/if}

	{#if paidOff.length > 0}
		<section class="mb-4 card md:mb-6" aria-labelledby="debts-paid-title">
			<h2 id="debts-paid-title" class="text-title-lg mb-3">{m.debts_paid_title()}</h2>
			<ul class="space-y-3">
				{#each paidOff as debt (debt.id)}
					<li class="flex flex-wrap items-center justify-between gap-2">
						<span class="flex items-center gap-2">
							<IconPaid class="size-5 text-tertiary" aria-hidden="true" />
							<span class="text-title-sm">{debt.name}</span>
						</span>
						<span
							class="rounded-full bg-tertiary-fixed px-3 py-1 text-label-lg text-tertiary tabular-nums"
						>
							{m.debts_paid_on({
								date: longDate.format(at(debt.paidOffOn ?? data.today)),
								amount: money(debt.startMinor)
							})}
						</span>
						<p class="w-full text-body-sm text-on-surface-variant">
							{debt.charges.length > 0
								? m.debts_paid_charges({
										items: debt.charges
											.map((c) => `${c.label} (${money(c.amountMinor)})`)
											.join(', ')
									})
								: m.debts_paid_clear()}
						</p>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	<!-- The plan, month by month. -->
	{#if months.length > 0}
		<section class="mb-4 card md:mb-6" aria-labelledby="debts-plan-title">
			<h2 id="debts-plan-title" class="text-headline-md">{m.debts_plan_title()}</h2>
			<p class="mb-3 text-body-sm text-on-surface-variant">{m.debts_plan_intro()}</p>
			<div class="-mx-2 overflow-x-auto">
				<table class="w-full min-w-xl text-body-sm">
					<thead class="text-on-surface-variant">
						<tr>
							<th scope="col" class="px-2 py-2 text-start font-normal">{m.debts_plan_month()}</th>
							<th scope="col" class="px-2 py-2 text-end font-normal">{m.debts_plan_minimum()}</th>
							<th scope="col" class="px-2 py-2 text-end font-normal">{m.debts_plan_extra()}</th>
							<th scope="col" class="px-2 py-2 text-end font-normal">{m.debts_plan_interest()}</th>
							<th scope="col" class="px-2 py-2 text-end font-normal">{m.debts_plan_owed()}</th>
							<th scope="col" class="px-2 py-2 text-start font-normal">
								{m.debts_plan_paid_off()}
							</th>
						</tr>
					</thead>
					<tbody>
						{#each months as month (month.month)}
							<tr class="border-t border-surface-container">
								<th scope="row" class="px-2 py-2 text-start font-normal first-letter:uppercase">
									{shortMonth.format(at(`${month.month}-01`)).replace('.', '')}
								</th>
								<td class="px-2 py-2 text-end tabular-nums">{money(month.minimumMinor)}</td>
								<td class="px-2 py-2 text-end tabular-nums">
									{month.extraMinor > 0 ? money(month.extraMinor) : '—'}
								</td>
								<td class="px-2 py-2 text-end text-error tabular-nums">
									{month.interestMinor > 0 ? money(month.interestMinor) : '—'}
								</td>
								<td class="px-2 py-2 text-end font-display tabular-nums">
									{money(month.owedMinor)}
								</td>
								<td class="px-2 py-2">
									{#each month.paidOff as id (id)}
										<span
											class="me-1 inline-flex items-center gap-1 rounded-full bg-tertiary-fixed px-2 py-0.5 text-label-md text-tertiary"
										>
											<IconPaid class="size-4" aria-hidden="true" />{nameOf(id)}
										</span>
									{/each}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>
	{/if}

	{#if plan.missingTerms.length > 0}
		<p class="mb-2 text-body-sm text-on-surface-variant">
			{m.debts_missing_terms({ names: plan.missingTerms.join(', ') })}
		</p>
	{/if}
	<p class="flex items-start gap-2 text-body-sm text-on-surface-variant">
		<IconInfo class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
		{m.debts_disclaimer({ cushion: money(plan.cushionMinor) })}
	</p>
{/if}

<form
	bind:this={coverForm}
	method="POST"
	action="?/cover"
	hidden
	{@attach enhanced(() => async ({ result, update }) => {
		if (result.type === 'success') toast(m.debts_covered_toast());
		await update();
	})}
>
	<input type="hidden" name="id" value={coverId} />
	<input type="hidden" name="covered" value={coverValue} />
</form>

<dialog
	bind:this={dialog}
	aria-labelledby="pay-title"
	class="mx-auto my-auto max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-card bg-surface-container-lowest p-6 shadow-2xl backdrop:bg-inverse-surface/40"
>
	<div class="mb-4 flex items-start justify-between gap-3">
		<div>
			<h2 id="pay-title" class="text-headline-md">
				{m.debts_pay_title({ name: payDebt?.name ?? '' })}
			</h2>
			{#if payDebt}
				<p class="text-body-sm text-on-surface-variant">
					{m.debts_pay_intro({ owed: money(payDebt.owedMinor) })}
				</p>
			{/if}
		</div>
		<button
			type="button"
			onclick={() => dialog?.close()}
			aria-label={m.debts_pay_cancel()}
			class="flex size-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low"
		>
			<IconClose class="size-5" aria-hidden="true" />
		</button>
	</div>
	<form
		method="POST"
		action="?/pay"
		class="space-y-4"
		{@attach enhanced(() => {
			busy = true;
			return async ({ result, update }) => {
				if (result.type === 'success') {
					toast(m.debts_paid_toast());
					dialog?.close();
				}
				await update();
				busy = false;
			};
		})}
	>
		{#if payError}<FormError message={payErrors[payError]()} />{/if}
		<input type="hidden" name="debtId" value={payDebt?.id ?? ''} />
		<label class="block space-y-1">
			<span class="text-label-lg">{m.debts_pay_from()}</span>
			<Select name="fromAccountId" items={fromItems} bind:value={fromAccountId} />
		</label>
		<div class="grid gap-4 sm:grid-cols-2">
			<label class="block space-y-1">
				<span class="text-label-lg">{m.debts_pay_amount()}</span>
				<input
					name="amount"
					required
					inputmode="decimal"
					autocomplete="off"
					bind:value={payAmount}
					{@attach amountInput({ locale: data.locale, currency: plan.currency })}
					class="w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface tabular-nums focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container"
				/>
			</label>
			<DatePicker
				label={m.debts_pay_date()}
				name="date"
				value={data.today}
				max={data.today}
				today={data.today}
				locale={data.locale}
			/>
		</div>
		{#if payDebt}
			<button
				type="button"
				class="text-label-lg text-primary hover:underline"
				onclick={() =>
					(payAmount = formatMoney(payDebt!.owedMinor, plan.currency, data.locale, {
						plain: true
					}))}
			>
				{m.debts_pay_all({ amount: money(payDebt.owedMinor) })}
			</button>
		{/if}
		<div class="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
			<button
				type="button"
				class="rounded-2xl px-6 py-3 text-label-lg text-on-surface-variant hover:bg-surface-container-low"
				onclick={() => dialog?.close()}
			>
				{m.debts_pay_cancel()}
			</button>
			<button
				type="submit"
				disabled={busy}
				class="inline-flex items-center justify-center gap-2 rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105 disabled:opacity-60"
			>
				{#if busy}<Spinner />{/if}{m.debts_pay_save()}
			</button>
		</div>
	</form>
</dialog>
