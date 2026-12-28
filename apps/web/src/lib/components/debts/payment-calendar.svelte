<script lang="ts">
	import type { DebtPlanDto, PlanDebtDto } from '@savesphere/contracts';
	import IconPrev from '~icons/material-symbols/chevron-left';
	import IconNext from '~icons/material-symbols/chevron-right';
	import IconPay from '~icons/material-symbols/payments-outline';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';

	type Payment = DebtPlanDto['payments'][number];

	/**
	 * The plan's payments on a month calendar: which day, to which card or loan, how much and
	 * whether it's the minimum or an extra payment. Beside it, the month's total per debt and the
	 * day-by-day list (one day when a day is picked). Today's payments can be recorded from here.
	 */
	let {
		payments,
		debts,
		today,
		locale,
		currency,
		onpay,
		oncover
	}: {
		payments: readonly Payment[];
		/** The debts still owing, in the plan's order: their number is their place. */
		debts: readonly PlanDebtDto[];
		today: string;
		locale: string;
		currency: string;
		onpay: (debt: PlanDebtDto, amountMinor: number) => void;
		/** A minimum due by today was paid outside the app. */
		oncover: (debt: PlanDebtDto) => void;
	} = $props();

	const money = (minor: number) => formatMoney(minor, currency, locale);
	const at = (date: string) => new Date(`${date}T00:00:00Z`);
	const compact = $derived(
		new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
	);
	const monthYear = $derived(
		new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric', timeZone: 'UTC' })
	);
	const dayLong = $derived(
		new Intl.DateTimeFormat(locale, {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		})
	);
	/** Monday first. 2024-01-01 was a Monday. */
	const weekdays = $derived(
		Array.from({ length: 7 }, (_, index) =>
			new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' }).format(
				at(`2024-01-0${index + 1}`)
			)
		)
	);

	const numberOf = (id: string) => debts.findIndex((d) => d.id === id) + 1;
	const debtOf = (id: string) => debts.find((d) => d.id === id);

	/** Months with payments, in order; the calendar moves between them. */
	const months = $derived([...new Set(payments.map((p) => p.date.slice(0, 7)))]);
	let picked = $state<string | null>(null);
	const month = $derived(
		picked && months.includes(picked) ? picked : (months[0] ?? today.slice(0, 7))
	);
	const monthIndex = $derived(months.indexOf(month));
	let selected = $state<string | null>(null);
	function go(step: number) {
		picked = months[monthIndex + step] ?? month;
		selected = null;
	}

	const inMonth = $derived(payments.filter((p) => p.date.startsWith(month)));
	const totalMinor = $derived(inMonth.reduce((sum, p) => sum + p.amountMinor, 0));
	const extraMinor = $derived(
		inMonth.filter((p) => p.extra).reduce((sum, p) => sum + p.amountMinor, 0)
	);
	/** The month per debt, in the plan's order. */
	const byDebt = $derived(
		debts
			.map((debt) => {
				const own = inMonth.filter((p) => p.debtId === debt.id);
				const extra = own.filter((p) => p.extra).reduce((sum, p) => sum + p.amountMinor, 0);
				const total = own.reduce((sum, p) => sum + p.amountMinor, 0);
				return { debt, minimum: total - extra, extra, total };
			})
			.filter((row) => row.total > 0)
	);

	/** The grid: blanks before the 1st (Monday first), then each day with its payments. */
	const grid = $derived.by(() => {
		const [year, index] = month.split('-').map(Number) as [number, number];
		const count = new Date(Date.UTC(year, index, 0)).getUTCDate();
		const lead = (new Date(Date.UTC(year, index - 1, 1)).getUTCDay() + 6) % 7;
		const days = Array.from({ length: count }, (_, offset) => {
			const date = `${month}-${String(offset + 1).padStart(2, '0')}`;
			const list = inMonth.filter((p) => p.date === date);
			return {
				date,
				day: offset + 1,
				list,
				totalMinor: list.reduce((sum, p) => sum + p.amountMinor, 0),
				extra: list.some((p) => p.extra)
			};
		});
		return { lead, days };
	});

	/** Day by day: the picked day, or the whole month. */
	const agenda = $derived(
		grid.days.filter((d) => d.list.length > 0 && (!selected || d.date === selected))
	);
	/** The payment that leaves a debt at 0: the last one on its payoff day. */
	const paysOff = (payment: Payment, list: readonly Payment[]) => {
		const debt = debtOf(payment.debtId);
		if (debt?.projectedPayoffOn !== payment.date) return false;
		return list.filter((p) => p.debtId === payment.debtId).at(-1) === payment;
	};
</script>

<section class="mb-4 md:mb-6" aria-labelledby="debts-cal-title">
	<div class="mb-3">
		<h2 id="debts-cal-title" class="text-headline-md">{m.debts_cal_title()}</h2>
		<p class="text-body-sm text-on-surface-variant">{m.debts_cal_intro()}</p>
	</div>

	<div class="grid gap-3 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-4">
		<!-- The month. -->
		<div class="card">
			<div class="mb-3 flex items-center justify-between gap-2">
				<button
					type="button"
					class="flex size-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low disabled:opacity-30"
					disabled={monthIndex <= 0}
					aria-label={m.debts_cal_prev()}
					onclick={() => go(-1)}
				>
					<IconPrev class="size-5" aria-hidden="true" />
				</button>
				<div class="text-center">
					<h3 class="text-title-lg first-letter:uppercase" aria-live="polite">
						{monthYear.format(at(`${month}-01`))}
					</h3>
					<p class="text-body-sm text-on-surface-variant tabular-nums">
						{m.debts_cal_month_total({ total: money(totalMinor), extra: money(extraMinor) })}
					</p>
				</div>
				<button
					type="button"
					class="flex size-9 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low disabled:opacity-30"
					disabled={monthIndex < 0 || monthIndex >= months.length - 1}
					aria-label={m.debts_cal_next()}
					onclick={() => go(1)}
				>
					<IconNext class="size-5" aria-hidden="true" />
				</button>
			</div>

			<div class="grid grid-cols-7 gap-1 text-center">
				{#each weekdays as weekday (weekday)}
					<div class="py-1 text-label-md text-on-surface-variant capitalize" aria-hidden="true">
						{weekday.replace('.', '')}
					</div>
				{/each}
				{#each { length: grid.lead }, index (index)}
					<div aria-hidden="true"></div>
				{/each}
				{#each grid.days as day (day.date)}
					{const past = $derived(day.date < today)}
					{#if day.list.length > 0}
						<button
							type="button"
							aria-pressed={selected === day.date}
							aria-label={m.debts_cal_day({
								date: dayLong.format(at(day.date)),
								amount: money(day.totalMinor)
							})}
							class={[
								'flex min-h-14 flex-col items-center gap-0.5 rounded-xl px-0.5 py-1 transition sm:min-h-20',
								day.extra
									? 'bg-primary-fixed text-on-primary-fixed-variant'
									: 'bg-surface-container-low',
								selected === day.date && 'ring-2 ring-primary',
								day.date === today && selected !== day.date && 'ring-2 ring-outline',
								'hover:brightness-95'
							]}
							onclick={() => (selected = selected === day.date ? null : day.date)}
						>
							<span class="text-label-lg tabular-nums">{day.day}</span>
							<span class="flex flex-wrap justify-center gap-0.5">
								{#each [...new Set(day.list.map((p) => p.debtId))] as id (id)}
									{const extra = $derived(day.list.some((p) => p.debtId === id && p.extra))}
									<span
										class={[
											'flex size-4 items-center justify-center rounded-full text-[0.625rem] leading-none font-semibold sm:size-5 sm:text-label-md',
											extra
												? 'bg-primary-container text-on-primary'
												: 'bg-inverse-surface text-inverse-on-surface'
										]}
										aria-hidden="true"
									>
										{numberOf(id)}
									</span>
								{/each}
							</span>
							<span class="hidden text-label-md tabular-nums sm:block" aria-hidden="true">
								{compact.format(day.totalMinor / 100)}
							</span>
						</button>
					{:else}
						<div
							class={[
								'flex min-h-14 justify-center rounded-xl py-1 text-label-lg tabular-nums sm:min-h-20',
								past ? 'text-outline-variant' : 'text-on-surface-variant',
								day.date === today && 'ring-2 ring-outline'
							]}
						>
							{day.day}
						</div>
					{/if}
				{/each}
			</div>

			<div class="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-on-surface-variant">
				<span class="flex items-center gap-1.5">
					<span class="size-3 rounded-full bg-inverse-surface" aria-hidden="true"></span>
					{m.debts_cal_minimum()}
				</span>
				<span class="flex items-center gap-1.5">
					<span class="size-3 rounded-full bg-primary-container" aria-hidden="true"></span>
					{m.debts_cal_extra()}
				</span>
				<span>{m.debts_cal_numbers()}</span>
			</div>
		</div>

		<div class="flex flex-col gap-3 lg:gap-4">
			<!-- The month per debt. -->
			{#if byDebt.length > 0}
				<div class="card">
					<h3 class="text-title-lg mb-2">{m.debts_cal_by_debt()}</h3>
					<table class="w-full text-body-sm">
						<thead class="text-on-surface-variant">
							<tr>
								<th scope="col" class="py-1 text-start font-normal">{m.debts_cal_debt()}</th>
								<th scope="col" class="py-1 text-end font-normal">{m.debts_plan_minimum()}</th>
								<th scope="col" class="py-1 text-end font-normal">{m.debts_plan_extra()}</th>
							</tr>
						</thead>
						<tbody>
							{#each byDebt as row (row.debt.id)}
								<tr class="border-t border-surface-container">
									<th scope="row" class="py-2 text-start font-normal">
										<span class="flex items-center gap-2">
											<span
												class="flex size-5 shrink-0 items-center justify-center rounded-full bg-inverse-surface text-label-md text-inverse-on-surface"
												aria-hidden="true"
											>
												{numberOf(row.debt.id)}
											</span>
											<span class="truncate">{row.debt.name}</span>
										</span>
									</th>
									<td class="py-2 text-end tabular-nums">
										{row.minimum > 0 ? money(row.minimum) : '—'}
									</td>
									<td
										class={[
											'py-2 text-end tabular-nums',
											row.extra > 0 && 'font-semibold text-primary'
										]}
									>
										{row.extra > 0 ? money(row.extra) : '—'}
									</td>
								</tr>
							{/each}
						</tbody>
					</table>
				</div>
			{/if}

			<!-- Day by day. -->
			<div class="card">
				<div class="mb-2 flex items-baseline justify-between gap-2">
					<h3 class="text-title-lg">{m.debts_cal_agenda()}</h3>
					{#if selected}
						<button
							type="button"
							class="text-label-lg text-primary hover:underline"
							onclick={() => (selected = null)}
						>
							{m.debts_cal_all()}
						</button>
					{/if}
				</div>
				{#if agenda.length === 0}
					<p class="text-body-sm text-on-surface-variant">{m.debts_cal_empty()}</p>
				{:else}
					<ol class="space-y-4" aria-label={m.debts_cal_agenda()}>
						{#each agenda as day (day.date)}
							<li>
								<p class="mb-1 flex items-center gap-2 text-label-lg text-on-surface-variant">
									<span class="first-letter:uppercase">{dayLong.format(at(day.date))}</span>
									{#if day.date === today}
										<span
											class="rounded-full bg-primary-fixed px-2 py-0.5 text-label-md text-primary"
										>
											{m.debts_cal_today()}
										</span>
									{/if}
								</p>
								<ul class="divide-y divide-surface-container">
									{#each day.list as payment, index (index)}
										{const debt = $derived(debtOf(payment.debtId))}
										<li class="flex items-center gap-3 py-2">
											<span
												class={[
													'flex size-7 shrink-0 items-center justify-center rounded-full text-label-lg',
													payment.extra
														? 'bg-primary-container text-on-primary'
														: 'bg-inverse-surface text-inverse-on-surface'
												]}
												aria-hidden="true"
											>
												{numberOf(payment.debtId)}
											</span>
											<div class="min-w-0 flex-1">
												<p class="truncate text-title-sm">{debt?.name ?? ''}</p>
												<p class="flex flex-wrap gap-x-1 text-body-sm text-on-surface-variant">
													<span>{payment.extra ? m.debts_cal_extra() : m.debts_cal_minimum()}</span>
													{#if paysOff(payment, day.list)}
														<span class="font-semibold text-tertiary">
															· {m.debts_cal_payoff()}
														</span>
													{/if}
												</p>
												{#if debt && !payment.extra && payment.date <= today}
													<button
														type="button"
														class="text-label-md text-primary hover:underline"
														onclick={() => oncover(debt)}
													>
														{m.debts_cal_covered()}
													</button>
												{/if}
											</div>
											<span
												class={[
													'text-end font-display tabular-nums',
													payment.extra && 'text-primary'
												]}
											>
												{money(payment.amountMinor)}
											</span>
											{#if debt && payment.date <= today}
												<button
													type="button"
													class="flex size-9 shrink-0 items-center justify-center rounded-full text-primary hover:bg-surface-container-low"
													aria-label={m.debts_cal_record({ name: debt.name })}
													onclick={() => onpay(debt, payment.amountMinor)}
												>
													<IconPay class="size-5" aria-hidden="true" />
												</button>
											{/if}
										</li>
									{/each}
								</ul>
							</li>
						{/each}
					</ol>
				{/if}
			</div>
		</div>
	</div>
</section>
