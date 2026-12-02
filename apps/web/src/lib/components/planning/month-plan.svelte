<script lang="ts">
	import type { Category, MonthPlan } from '@savesphere/contracts';
	import IconPrev from '~icons/material-symbols/chevron-left';
	import IconNext from '~icons/material-symbols/chevron-right';
	import IconPie from '~icons/material-symbols/donut-large';
	import IconWarning from '~icons/material-symbols/warning-outline';
	import IconCheck from '~icons/material-symbols/check-circle-outline';
	import IconExpand from '~icons/material-symbols/expand-more';
	import { resolve } from '$app/paths';
	import { categoryLabel } from '#lib/categories.ts';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Where a month's money goes: income, minus fixed expenses and debt payments, is what's free;
	 * the budget takes what it needs beyond the fixed expenses, and the rest is unassigned.
	 */
	interface Props {
		plan: MonthPlan;
		categories: Category[];
		locale: string;
		/** Goes to another month ("2027-01"). */
		onmonth: (month: string) => void;
		/** The months before and after `plan.month`. */
		previous: string;
		next: string;
	}

	let { plan, categories, locale, onmonth, previous, next }: Props = $props();

	const money = (minor: number, signed = false) =>
		formatMoney(minor, plan.currency, locale, { signed });
	const monthName = $derived(
		new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
	);
	const monthOf = (month: string) => monthName.format(new Date(`${month}-01T00:00:00Z`));
	const shortDate = $derived(
		new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
	);
	const dayOf = (date: string) =>
		shortDate.format(new Date(`${date}T00:00:00Z`)).replaceAll('.', '');
	const category = (id: string) => {
		const found = categories.find((c) => c.id === id);
		return found ? categoryLabel(found) : '';
	};

	const over = $derived(plan.unassignedMinor < 0);
	const missingMinimum = $derived(plan.debts.filter((d) => d.paymentMinor === null));

	/** The bar: how the month's income splits (over the income, or over what's spent if more). */
	const segments = $derived.by(() => {
		const parts = [
			{
				key: 'fixed',
				label: m.planning_month_fixed(),
				minor: plan.fixedMinor,
				tone: 'bg-primary-container'
			},
			{ key: 'debt', label: m.planning_month_debts(), minor: plan.debtMinor, tone: 'bg-error' },
			{
				key: 'budget',
				label: m.planning_month_budget(),
				minor: plan.budgetedMinor,
				tone: 'bg-tertiary'
			},
			{
				key: 'free',
				label: m.planning_month_unassigned(),
				minor: Math.max(0, plan.unassignedMinor),
				tone: 'bg-tertiary-fixed'
			}
		];
		const whole = Math.max(
			plan.incomeMinor,
			parts.reduce((sum, part) => sum + part.minor, 0)
		);
		return parts.map((part) => ({ ...part, pct: whole > 0 ? (part.minor / whole) * 100 : 0 }));
	});
</script>

{#snippet row(label: string, amount: string, tone: string, hint?: string)}
	<span class="flex min-w-0 flex-1 items-baseline justify-between gap-3">
		<span class="min-w-0">
			<span class="text-title-sm">{label}</span>
			{#if hint}<span class="block text-body-sm text-on-surface-variant">{hint}</span>{/if}
		</span>
		<span class={['text-title-md shrink-0 font-display tabular-nums', tone]}>{amount}</span>
	</span>
	<IconExpand
		class="size-5 shrink-0 text-on-surface-variant transition group-open:rotate-180"
		aria-hidden="true"
	/>
{/snippet}

{#snippet total(label: string, minor: number, strong: boolean)}
	<div
		class={[
			'flex items-baseline justify-between gap-3 rounded-2xl px-4 py-3',
			strong
				? minor < 0
					? 'bg-error-container text-on-error-container'
					: 'bg-inverse-surface text-inverse-on-surface'
				: 'bg-surface-container-low'
		]}
	>
		<span class="text-title-md">{label}</span>
		<span class="font-display text-headline-md tabular-nums">{money(minor)}</span>
	</div>
{/snippet}

<section class="card" aria-labelledby="month-plan-title">
	<header class="mb-4 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
		<div>
			<h2 id="month-plan-title" class="flex items-center gap-2 text-headline-md">
				<IconPie class="size-6 text-primary" aria-hidden="true" />
				<span class="first-letter:uppercase">{monthOf(plan.month)}</span>
			</h2>
			<p class="text-body-sm text-on-surface-variant">{m.planning_month_intro()}</p>
		</div>
		<div class="flex gap-1" role="group" aria-label={m.planning_month_nav()}>
			<button
				type="button"
				onclick={() => onmonth(previous)}
				aria-label={m.planning_month_previous({ month: monthOf(previous) })}
				class="flex size-10 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container"
			>
				<IconPrev class="size-5" aria-hidden="true" />
			</button>
			<button
				type="button"
				onclick={() => onmonth(next)}
				aria-label={m.planning_month_next({ month: monthOf(next) })}
				class="flex size-10 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant hover:bg-surface-container"
			>
				<IconNext class="size-5" aria-hidden="true" />
			</button>
		</div>
	</header>

	{#if plan.incomeMinor > 0}
		<div class="mb-5">
			<div
				class="flex h-4 overflow-hidden rounded-full bg-surface-container"
				role="img"
				aria-label={segments.map((s) => `${s.label}: ${money(s.minor)}`).join(', ')}
			>
				{#each segments as segment (segment.key)}
					{#if segment.pct > 0}
						<span class={segment.tone} style:width="{segment.pct}%"></span>
					{/if}
				{/each}
			</div>
			<ul class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-on-surface-variant">
				{#each segments as segment (segment.key)}
					<li class="flex items-center gap-1.5">
						<span class={['size-2.5 rounded-full', segment.tone]} aria-hidden="true"></span>
						{segment.label}
						<span class="tabular-nums">{Math.round(segment.pct)} %</span>
					</li>
				{/each}
			</ul>
		</div>
	{/if}

	<div class="space-y-2">
		<details class="group rounded-2xl bg-surface-container-low">
			<summary
				class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden"
			>
				{@render row(
					m.planning_month_income(),
					money(plan.incomeMinor),
					'text-tertiary',
					m.planning_month_income_hint()
				)}
			</summary>
			<ul class="space-y-1 px-4 pb-3 text-body-md">
				{#each plan.income as line (line.id)}
					<li class="flex justify-between gap-3">
						<span class="min-w-0 truncate">
							{line.label}
							<span class="text-body-sm text-on-surface-variant">
								· {line.dates.map(dayOf).join(', ')}
							</span>
						</span>
						<span class="shrink-0 tabular-nums">{money(line.amountMinor)}</span>
					</li>
				{:else}
					<li class="text-on-surface-variant">{m.planning_month_none()}</li>
				{/each}
			</ul>
		</details>

		<details class="group rounded-2xl bg-surface-container-low">
			<summary
				class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden"
			>
				{@render row(
					m.planning_month_fixed(),
					money(-plan.fixedMinor, true),
					'text-error',
					m.planning_month_fixed_hint({ count: plan.fixed.length })
				)}
			</summary>
			<ul class="space-y-1 px-4 pb-3 text-body-md">
				{#each plan.fixed as line (line.id)}
					<li class="flex justify-between gap-3">
						<span class="min-w-0 truncate">
							{line.label}
							<span class="text-body-sm text-on-surface-variant">
								· {category(line.categoryId)} · {line.dates.map(dayOf).join(', ')}
							</span>
						</span>
						<span class="shrink-0 tabular-nums">{money(line.amountMinor)}</span>
					</li>
				{:else}
					<li class="text-on-surface-variant">{m.planning_month_none()}</li>
				{/each}
			</ul>
		</details>

		<details class="group rounded-2xl bg-surface-container-low">
			<summary
				class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden"
			>
				{@render row(
					m.planning_month_debts(),
					money(-plan.debtMinor, true),
					'text-error',
					m.planning_month_debts_hint()
				)}
			</summary>
			<ul class="space-y-1 px-4 pb-3 text-body-md">
				{#each plan.debts as debt (debt.id)}
					<li class="flex justify-between gap-3">
						<span class="min-w-0">
							<span class="block truncate">{debt.label}</span>
							<span class="block text-body-sm text-on-surface-variant tabular-nums">
								{m.planning_month_owed({ amount: money(debt.owedMinor) })}{debt.dueDay
									? ` · ${m.planning_month_due_day({ day: debt.dueDay })}`
									: ''}
							</span>
						</span>
						<span class="shrink-0 text-end tabular-nums">
							{#if debt.paymentMinor === null}
								<span class="text-body-sm text-on-surface-variant">
									{m.planning_month_no_minimum()}
								</span>
							{:else}
								{money(debt.paymentMinor)}
							{/if}
						</span>
					</li>
				{:else}
					<li class="text-on-surface-variant">{m.planning_month_no_debts()}</li>
				{/each}
			</ul>
		</details>

		{@render total(m.planning_month_free(), plan.freeMinor, false)}

		<details class="group rounded-2xl bg-surface-container-low">
			<summary
				class="flex cursor-pointer list-none items-center gap-2 px-4 py-3 [&::-webkit-details-marker]:hidden"
			>
				{@render row(
					m.planning_month_budget(),
					money(-plan.budgetedMinor, true),
					'text-error',
					plan.budgets.length > 0
						? m.planning_month_budget_hint({ names: plan.budgets.join(', ') })
						: m.planning_month_budget_none()
				)}
			</summary>
			{#if plan.envelopes.length > 0}
				<table class="mx-4 mb-3 w-[calc(100%-2rem)] text-body-md">
					<thead class="text-body-sm text-on-surface-variant">
						<tr>
							<th scope="col" class="py-1 text-start font-normal">{m.planning_month_envelope()}</th>
							<th scope="col" class="py-1 text-end font-normal">{m.planning_month_limit()}</th>
							<th scope="col" class="hidden py-1 text-end font-normal sm:table-cell">
								{m.planning_month_in_fixed()}
							</th>
							<th scope="col" class="py-1 text-end font-normal">{m.planning_month_extra()}</th>
						</tr>
					</thead>
					<tbody>
						{#each plan.envelopes as envelope (envelope.categoryId)}
							<tr class="border-t border-surface-container">
								<td class="py-1.5">{category(envelope.categoryId)}</td>
								<td class="py-1.5 text-end tabular-nums">{money(envelope.limitMinor)}</td>
								<td
									class={[
										'hidden py-1.5 text-end tabular-nums sm:table-cell',
										envelope.fixedMinor > envelope.limitMinor
											? 'text-error'
											: 'text-on-surface-variant'
									]}
								>
									{money(envelope.fixedMinor)}
								</td>
								<td class="py-1.5 text-end font-semibold tabular-nums">
									{money(envelope.extraMinor)}
								</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{:else}
				<p class="px-4 pb-3 text-body-md text-on-surface-variant">
					<a href={resolve('budgets')} class="font-semibold text-primary hover:underline">
						{m.planning_month_budget_create()}
					</a>
				</p>
			{/if}
		</details>

		{@render total(m.planning_month_unassigned(), plan.unassignedMinor, true)}
	</div>

	{#if over}
		<p
			class="mt-3 flex items-start gap-2 rounded-2xl bg-error-container px-4 py-3 text-body-md text-on-error-container"
		>
			<IconWarning class="mt-0.5 size-5 shrink-0" aria-hidden="true" />
			{m.planning_month_over({ amount: money(-plan.unassignedMinor) })}
		</p>
	{:else if plan.budgets.length > 0}
		<p class="mt-3 flex items-start gap-2 text-body-sm text-on-surface-variant">
			<IconCheck class="mt-0.5 size-4 shrink-0 text-tertiary" aria-hidden="true" />
			{m.planning_month_fits()}
		</p>
	{/if}
	{#if missingMinimum.length > 0}
		<p class="mt-2 text-body-sm text-on-surface-variant">
			{m.planning_month_missing_minimum({ names: missingMinimum.map((d) => d.label).join(', ') })}
		</p>
	{/if}
	<p class="mt-2 text-body-sm text-on-surface-variant">{m.planning_month_note()}</p>
</section>
