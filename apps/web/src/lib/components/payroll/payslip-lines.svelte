<script lang="ts">
	import IconAdd from '~icons/material-symbols/add';
	import IconClose from '~icons/material-symbols/close';
	import { amountInput } from '#lib/amount-input.ts';
	import { formatMoney, parseAmount } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import type { PayslipFormLine, PayslipFormValues } from '#lib/server/payslip-form.ts';

	/**
	 * The editable part of a payslip: employer, month, and its earnings and deductions with live
	 * totals. Posts `employer`, `period` and `earning_*` / `deduction_*` fields. `net` follows the
	 * rows, for the page to compare or use as the movement's amount. `values` is read once, when
	 * it opens.
	 */
	interface Props {
		values: PayslipFormValues;
		currency: string;
		locale: string;
		/** When set, the month comes from elsewhere (the movement's date) and isn't asked. */
		period?: string;
		net?: number;
	}

	let { values, currency, locale, period: fixedPeriod, net = $bindable(0) }: Props = $props();

	let nextKey = 0;
	const keyed = (line: PayslipFormLine) => ({ ...line, key: nextKey++ });
	// svelte-ignore state_referenced_locally
	let employer = $state(values.employer);
	// svelte-ignore state_referenced_locally
	let period = $state(values.period);
	// svelte-ignore state_referenced_locally
	let rows = $state(values.lines.map(keyed));

	const parsed = (row: PayslipFormLine) => parseAmount(row.amount, currency, locale) ?? 0;
	const sum = (kind: PayslipFormLine['kind']) =>
		rows.filter((row) => row.kind === kind).reduce((total, row) => total + parsed(row), 0);
	$effect(() => {
		net = sum('earning') - sum('deduction');
	});

	const money = (minor: number) => formatMoney(minor, currency, locale);
	const inputClass =
		'w-full rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
	const sections = [
		['earning', m.payslip_earnings, m.payslip_add_earning, m.payslip_total_earnings],
		['deduction', m.payslip_deductions, m.payslip_add_deduction, m.payslip_total_deductions]
	] as const;
</script>

<div class="space-y-5">
	<div class={['grid gap-4', fixedPeriod === undefined && 'sm:grid-cols-2']}>
		<label class="block space-y-1">
			<span class="text-label-lg">{m.payslip_employer()}</span>
			<input name="employer" maxlength="80" bind:value={employer} class={inputClass} />
		</label>
		{#if fixedPeriod === undefined}
			<label class="block space-y-1">
				<span class="text-label-lg">{m.payslip_period()}</span>
				<input name="period" type="month" required bind:value={period} class={inputClass} />
			</label>
		{:else}
			<input type="hidden" name="period" value={fixedPeriod} />
		{/if}
	</div>

	{#each sections as [kind, title, addLabel, totalLabel] (kind)}
		<fieldset class="space-y-2">
			<legend class="mb-1 text-label-md tracking-wider text-on-surface-variant uppercase">
				{title()}
			</legend>
			{#each rows.filter((row) => row.kind === kind) as row (row.key)}
				<div class="flex items-center gap-2">
					<input
						name="{kind}_label"
						bind:value={row.label}
						maxlength="80"
						aria-label={m.payslip_concept()}
						placeholder={m.payslip_label_placeholder()}
						class={[inputClass, 'min-w-0 flex-1']}
					/>
					<input
						name="{kind}_amount"
						bind:value={row.amount}
						{@attach amountInput({ locale, currency })}
						inputmode="decimal"
						autocomplete="off"
						aria-label={m.payslip_amount()}
						class={[inputClass, 'w-36 shrink-0 text-end tabular-nums sm:w-44']}
					/>
					<button
						type="button"
						class="flex size-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low"
						aria-label={m.payslip_remove_line({ label: row.label || title() })}
						onclick={() => (rows = rows.filter((other) => other.key !== row.key))}
					>
						<IconClose class="size-5" aria-hidden="true" />
					</button>
				</div>
			{/each}
			<div class="flex items-center justify-between gap-3">
				<button
					type="button"
					class="inline-flex items-center gap-1 rounded-xl px-2 py-1 text-label-lg text-primary hover:bg-primary-fixed"
					onclick={() => rows.push(keyed({ kind, label: '', amount: '' }))}
				>
					<IconAdd class="size-5" aria-hidden="true" />{addLabel()}
				</button>
				<span class="text-label-lg tabular-nums">{totalLabel()}: {money(sum(kind))}</span>
			</div>
		</fieldset>
	{/each}

	<p class="flex items-baseline justify-between gap-3">
		<span class="text-title-md">{m.payslip_net()}</span>
		<span class="font-display text-headline-md tabular-nums">{money(net)}</span>
	</p>
</div>
