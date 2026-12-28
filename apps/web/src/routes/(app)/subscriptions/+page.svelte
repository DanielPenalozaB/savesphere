<script lang="ts">
	import type { RecurringItem } from '@savesphere/contracts';
	import IconAdd from '~icons/material-symbols/add';
	import IconAuto from '~icons/material-symbols/autorenew';
	import IconCalendar from '~icons/material-symbols/calendar-month-outline';
	import IconDelete from '~icons/material-symbols/delete-outline';
	import IconEdit from '~icons/material-symbols/edit-outline';
	import IconIncome from '~icons/material-symbols/trending-up';
	import IconPause from '~icons/material-symbols/pause';
	import IconPercent from '~icons/material-symbols/percent';
	import IconPlay from '~icons/material-symbols/play-arrow';
	import IconRepeat from '~icons/material-symbols/event-repeat-outline';
	import IconSubscription from '~icons/material-symbols/subscriptions-outline';
	import IconWallet from '~icons/material-symbols/account-balance-wallet-outline';
	import { enhanced } from '#lib/enhance.ts';
	import { resolve } from '$app/paths';
	import DueCard from '#lib/components/recurring/due-card.svelte';
	import DueRecordForm from '#lib/components/recurring/due-record-form.svelte';
	import Tooltip from '#lib/components/ui/tooltip.svelte';
	import KpiCard from '#lib/components/ledger/kpi-card.svelte';
	import PageHeader from '#lib/components/page-header.svelte';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { cadenceLabel, recurringTotals, upcoming } from '#lib/recurring.ts';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps, SubmitFunction } from './$types';

	let { data, form }: PageProps = $props();

	type Filter = 'all' | 'subscriptions' | 'bills' | 'income';
	let filter = $state<Filter>('all');
	let busy = $state(false);
	/** "itemId|date" of the upcoming date being recorded early (paid ahead). */
	let recordingEarly = $state<string | null>(null);
	/** The next days' dates that can be recorded early, from the pending list. */
	const earlyDue = (itemId: string, date: string) =>
		date > data.today
			? data.due.find((d) => d.recurringId === itemId && d.dueOn === date)
			: undefined;

	const currency = $derived(data.settings.baseCurrency);
	const totals = $derived(recurringTotals(data.items, currency));
	const soon = $derived(upcoming(data.items, data.today, 15));
	/**
	 * What leaves each account in the next days, largest first. The first is the main account:
	 * rows only name an account when it's another one, so the same name isn't on every row.
	 */
	const soonByAccount = $derived(
		Object.entries(
			soon.reduce<Record<string, number>>((sums, { item }) => {
				if (item.kind === 'expense' && item.currency === currency) {
					sums[item.accountId] = (sums[item.accountId] ?? 0) + item.amountMinor;
				}
				return sums;
			}, {})
		).sort((a, b) => b[1] - a[1])
	);
	const mainAccount = $derived(soonByAccount[0]?.[0] ?? null);
	/** Upcoming dates grouped by day, for the timeline. */
	const soonByDay = $derived(
		soon.reduce<{ date: string; entries: RecurringItem[] }[]>((days, { item, date }) => {
			const last = days.at(-1);
			if (last?.date === date) last.entries.push(item);
			else days.push({ date, entries: [item] });
			return days;
		}, [])
	);
	const soonOut = $derived(
		soon
			.filter(({ item }) => item.kind === 'expense' && item.currency === currency)
			.reduce((sum, { item }) => sum + item.amountMinor, 0)
	);
	const accountName = $derived(new Map(data.accounts.map((a) => [a.id, a.name])));
	/** Monthly cost of the active expenses per paying account, largest first. */
	const byAccount = $derived(
		Object.entries(
			data.items
				.filter((i) => i.kind === 'expense' && !i.paused && i.nextOn && i.currency === currency)
				.reduce<Record<string, number>>((sums, i) => {
					sums[i.accountId] = (sums[i.accountId] ?? 0) + i.monthlyEquivalentMinor;
					return sums;
				}, {})
		).sort((a, b) => b[1] - a[1])
	);
	const counts = $derived({
		all: data.items.length,
		subscriptions: data.items.filter((i) => i.isSubscription).length,
		bills: data.items.filter((i) => i.kind === 'expense' && !i.isSubscription).length,
		income: data.items.filter((i) => i.kind === 'income').length
	});
	const visible = $derived(
		data.items
			.filter((item) =>
				filter === 'all'
					? true
					: filter === 'subscriptions'
						? item.isSubscription
						: filter === 'bills'
							? item.kind === 'expense' && !item.isSubscription
							: item.kind === 'income'
			)
			.toSorted(
				(a, b) =>
					Number(a.paused) - Number(b.paused) ||
					(a.nextOn ?? '9999').localeCompare(b.nextOn ?? '9999')
			)
	);
	const filters: [Filter, () => string][] = [
		['all', m.recurring_filter_all],
		['subscriptions', m.recurring_filter_subscriptions],
		['bills', m.recurring_filter_bills],
		['income', m.recurring_filter_income]
	];

	const money = (minor: number, code = currency) => formatMoney(minor, code, data.locale);
	const shortDate = (date: string) =>
		new Intl.DateTimeFormat(data.locale, {
			day: 'numeric',
			month: 'short',
			timeZone: 'UTC'
		}).format(new Date(`${date}T00:00:00Z`));
	/** "29" and "nov" for the timeline (no trailing dot: "dic." → "dic"). */
	const dayParts = (date: string) => {
		const at = new Date(`${date}T00:00:00Z`);
		const part = (options: Intl.DateTimeFormatOptions) =>
			new Intl.DateTimeFormat(data.locale, { ...options, timeZone: 'UTC' }).format(at);
		return { day: part({ day: 'numeric' }), month: part({ month: 'short' }).replace(/\.$/, '') };
	};
	const percent = (permille: number) =>
		new Intl.NumberFormat(data.locale, { style: 'percent', maximumFractionDigits: 0 }).format(
			permille / 1000
		);
	const isMonthly = (item: RecurringItem) =>
		item.cadence.frequency === 'monthly' && item.cadence.interval === 1;

	const submit =
		(success: () => string): SubmitFunction =>
		() => {
			busy = true;
			return async ({ result, update }) => {
				if (result.type === 'success') toast(success());
				await update();
				busy = false;
			};
		};
	const iconButton =
		'inline-flex size-9 items-center justify-center rounded-full text-on-surface-variant transition hover:bg-surface-container-high disabled:opacity-60';
</script>

<svelte:head>
	<title>{m.recurring_title()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.recurring_title()} intro={m.recurring_intro()}>
	{#if data.items.length > 0}
		<a
			href={resolve('subscriptions/new')}
			class="inline-flex items-center justify-center gap-2 self-start rounded-2xl bg-primary-container px-5 py-2.5 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105"
		>
			<IconAdd class="size-5" aria-hidden="true" />{m.recurring_add()}
		</a>
	{/if}
</PageHeader>

{#if data.items.length === 0}
	<section class="flex max-w-xl flex-col items-start gap-4 card">
		<span
			class="flex size-12 items-center justify-center rounded-full bg-primary-fixed text-primary"
		>
			<IconRepeat class="size-6" aria-hidden="true" />
		</span>
		<div>
			<h2 class="text-headline-md">{m.recurring_empty_title()}</h2>
			<p class="mt-1 text-body-md text-on-surface-variant">{m.recurring_empty_body()}</p>
		</div>
		<a
			href={resolve('subscriptions/new')}
			class="rounded-2xl bg-primary-container px-6 py-3 text-title-sm text-on-primary shadow-lg shadow-primary-container/25 transition hover:brightness-105"
		>
			{m.recurring_empty_cta()}
		</a>
	</section>
{:else}
	{#if data.due.some((d) => d.dueOn <= data.today) || data.recorded.length > 0}
		<div class="mb-6">
			<DueCard
				due={data.due}
				recorded={data.recorded}
				accounts={data.accounts}
				categories={data.categories}
				locale={data.locale}
				today={data.today}
				form={form && 'id' in form ? form : null}
				upcoming={false}
			/>
		</div>
	{/if}
	<div class="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
		<KpiCard
			label={m.recurring_kpi_monthly()}
			value={money(totals.expensesMinor)}
			icon={IconRepeat}
			variant="dark"
		>
			<span class="text-body-sm">{m.recurring_kpi_monthly_hint()}</span>
		</KpiCard>
		<KpiCard
			label={m.recurring_kpi_yearly()}
			value={money(totals.expensesMinor * 12)}
			icon={IconCalendar}
			tone="expense"
		/>
		<KpiCard
			label={m.recurring_kpi_income()}
			value={money(totals.incomeMinor)}
			icon={IconIncome}
			tone="income"
		/>
		<KpiCard
			label={m.recurring_kpi_share()}
			value={totals.permilleOfIncome === null ? '—' : percent(totals.permilleOfIncome)}
			icon={IconPercent}
		>
			<span class="text-body-sm text-on-surface-variant">
				{totals.permilleOfIncome === null
					? m.recurring_kpi_share_none()
					: m.recurring_kpi_share_hint()}
			</span>
		</KpiCard>
	</div>
	{#if totals.skipped > 0}
		<p class="mt-2 text-body-sm text-on-surface-variant">
			{m.recurring_other_currencies({ count: totals.skipped, currency })}
		</p>
	{/if}

	<div class="mt-6 grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
		<section aria-labelledby="items-title">
			<h2 id="items-title" class="sr-only">{m.recurring_title()}</h2>
			<div class="mb-4 flex gap-2 overflow-x-auto pb-1" role="tablist">
				{#each filters as [value, label] (value)}
					<button
						type="button"
						role="tab"
						aria-selected={filter === value}
						onclick={() => (filter = value)}
						class={[
							'shrink-0 rounded-2xl px-4 py-2 text-label-lg transition',
							filter === value
								? 'bg-inverse-surface text-inverse-on-surface'
								: 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'
						]}
					>
						{label()} ({counts[value]})
					</button>
				{/each}
			</div>

			<ul class="space-y-3">
				{#each visible as item (item.id)}
					{const Icon = $derived(
						item.kind === 'income'
							? IconIncome
							: item.isSubscription
								? IconSubscription
								: IconRepeat
					)}
					<li class={['flex items-start gap-3 card', item.paused && 'opacity-60']}>
						<span
							class={[
								'flex size-10 shrink-0 items-center justify-center rounded-full',
								item.kind === 'income'
									? 'text-on-tertiary-container bg-tertiary-container'
									: 'bg-primary-fixed text-primary'
							]}
						>
							<Icon class="size-5" aria-hidden="true" />
						</span>
						<div class="min-w-0 flex-1">
							<div class="flex flex-wrap items-baseline justify-between gap-x-3">
								<h3 class="text-title-md truncate">{item.description}</h3>
								<p
									class={[
										'text-title-md font-display whitespace-nowrap tabular-nums',
										item.kind === 'income' ? 'text-tertiary' : 'text-on-surface'
									]}
								>
									{money(item.amountMinor, item.currency)}
								</p>
							</div>
							<p class="text-body-sm text-on-surface-variant">
								{cadenceLabel(item.cadence, data.locale)} · {accountName.get(item.accountId) ?? ''}
							</p>
							<div class="mt-2 flex flex-wrap items-center gap-2 text-label-md">
								{#if item.paused}
									<span
										class="rounded-2xl bg-surface-container-high px-2.5 py-1 text-on-surface-variant"
									>
										{m.recurring_paused()}
									</span>
								{:else if item.nextOn}
									<span
										class="rounded-2xl bg-primary-fixed px-2.5 py-1 text-on-primary-fixed-variant"
									>
										{m.recurring_next({ date: shortDate(item.nextOn) })}
									</span>
								{:else}
									<span
										class="rounded-2xl bg-surface-container-high px-2.5 py-1 text-on-surface-variant"
									>
										{m.recurring_ended()}
									</span>
								{/if}
								{#if item.isSubscription}
									<span
										class="rounded-2xl bg-surface-container-high px-2.5 py-1 text-on-surface-variant"
									>
										{m.recurring_subscription_badge()}
									</span>
								{/if}
								{#if item.autoPost && !item.paused}
									<span
										class="text-on-tertiary-container inline-flex items-center gap-1 rounded-2xl bg-tertiary-container px-2.5 py-1"
									>
										<IconAuto class="size-4" aria-hidden="true" />{m.recurring_auto_badge()}
									</span>
								{/if}
								{#if !isMonthly(item)}
									<span class="text-on-surface-variant">
										{m.recurring_per_month({
											amount: money(item.monthlyEquivalentMinor, item.currency)
										})}
									</span>
								{/if}
							</div>
						</div>
						<div class="flex shrink-0 flex-col items-center sm:flex-row">
							<a
								href={resolve('/(app)/subscriptions/[id]', { id: item.id })}
								class={iconButton}
								aria-label={m.recurring_edit({ name: item.description })}
								title={m.recurring_edit({ name: item.description })}
							>
								<IconEdit class="size-5" aria-hidden="true" />
							</a>
							<form method="POST" action="?/pause" {@attach enhanced(submit(m.recurring_updated))}>
								<input type="hidden" name="id" value={item.id} />
								<input type="hidden" name="paused" value={item.paused ? 'false' : 'true'} />
								<button
									type="submit"
									disabled={busy}
									class={iconButton}
									aria-label={item.paused
										? m.recurring_resume({ name: item.description })
										: m.recurring_pause({ name: item.description })}
									title={item.paused
										? m.recurring_resume({ name: item.description })
										: m.recurring_pause({ name: item.description })}
								>
									{#if item.paused}
										<IconPlay class="size-5" aria-hidden="true" />
									{:else}
										<IconPause class="size-5" aria-hidden="true" />
									{/if}
								</button>
							</form>
							<form method="POST" action="?/delete" {@attach enhanced(submit(m.recurring_deleted))}>
								<input type="hidden" name="id" value={item.id} />
								<button
									type="submit"
									disabled={busy}
									class={[iconButton, 'hover:text-error']}
									aria-label={m.recurring_delete({ name: item.description })}
									title={m.recurring_delete({ name: item.description })}
								>
									<IconDelete class="size-5" aria-hidden="true" />
								</button>
							</form>
						</div>
					</li>
				{:else}
					<li class="card text-body-md text-on-surface-variant">{m.recurring_filter_empty()}</li>
				{/each}
			</ul>
		</section>

		<aside class="space-y-6">
			<section class="card" aria-labelledby="soon-title">
				<h2 id="soon-title" class="text-title-lg flex items-center gap-2">
					<IconCalendar class="size-5 text-primary" aria-hidden="true" />{m.recurring_soon_title()}
				</h2>
				<p class="mb-4 text-body-sm text-on-surface-variant">{m.recurring_soon_intro()}</p>
				{#if soon.length === 0}
					<p class="text-body-md text-on-surface-variant">{m.recurring_soon_empty()}</p>
				{:else}
					<div class="mb-4 rounded-2xl bg-primary-fixed px-4 py-3">
						<span class="block text-label-md text-on-primary-fixed-variant">
							{soonByAccount.length === 1 && mainAccount
								? m.recurring_soon_total_from({ account: accountName.get(mainAccount) ?? '' })
								: m.recurring_soon_total()}
						</span>
						<span class="text-title-lg font-display tabular-nums">{money(soonOut)}</span>
						{#if soonByAccount.length > 1}
							<ul class="mt-1 flex flex-wrap gap-x-3 text-body-sm text-on-primary-fixed-variant">
								{#each soonByAccount as [accountId, minor] (accountId)}
									<li>
										{accountName.get(accountId) ?? ''}
										<span class="tabular-nums">{money(minor)}</span>
									</li>
								{/each}
							</ul>
						{/if}
					</div>
					<!-- A timeline: one date and dot per day, that day's items beside it. -->
					<ol>
						{#each soonByDay as { date, entries }, index (date)}
							{const day = $derived(dayParts(date))}
							<li class="grid grid-cols-[2.5rem_0.75rem_minmax(0,1fr)] gap-x-3">
								<span class="pt-0.5 pb-4 text-end leading-none">
									<span class="block font-display text-title-sm tabular-nums">{day.day}</span>
									<span class="text-label-sm text-on-surface-variant uppercase">{day.month}</span>
								</span>
								<span class="relative flex justify-center" aria-hidden="true">
									<span
										class={[
											'relative z-10 mt-1.5 size-3 rounded-full ring-4 ring-surface-container-lowest',
											date === data.today ? 'bg-primary-container' : 'bg-outline-variant'
										]}
									></span>
									{#if index < soonByDay.length - 1}
										<span class="absolute top-3 bottom-0 w-px bg-surface-container-high"></span>
									{/if}
								</span>
								<ul class="min-w-0 space-y-1.5 pb-4">
									{#each entries as item (item.id)}
										{const early = $derived(earlyDue(item.id, date))}
										<li>
											<Tooltip
												text={m.recurring_paid_from({
													account: accountName.get(item.accountId) ?? ''
												})}
												class="-mx-1.5 flex items-center gap-3 px-1.5 py-0.5 hover:bg-surface-container-low"
											>
												<span class="flex min-w-0 flex-1 items-center gap-2">
													<span class="truncate text-label-lg">{item.description}</span>
													<span class="sr-only">· {accountName.get(item.accountId) ?? ''}</span>
													{#if item.accountId !== mainAccount}
														<span
															class="shrink-0 rounded-lg bg-surface-container-high px-1.5 py-0.5 text-label-sm text-on-surface-variant"
														>
															{accountName.get(item.accountId) ?? ''}
														</span>
													{/if}
												</span>
												<span
													class={[
														'font-display text-title-sm whitespace-nowrap tabular-nums',
														item.kind === 'income' && 'text-tertiary'
													]}
												>
													{item.kind === 'income' ? '+' : ''}{money(
														item.amountMinor,
														item.currency
													)}
												</span>
											</Tooltip>
											{#if early && recordingEarly !== `${item.id}|${date}`}
												<button
													type="button"
													class="rounded-lg px-1.5 py-0.5 text-label-md text-primary hover:bg-primary-fixed"
													onclick={() => (recordingEarly = `${item.id}|${date}`)}
												>
													{m.due_record_early()}
												</button>
											{:else if early}
												<DueRecordForm
													item={early}
													early
													accounts={data.accounts}
													locale={data.locale}
													today={data.today}
													class="mt-2"
													oncancel={() => (recordingEarly = null)}
													ondone={() => (recordingEarly = null)}
												/>
											{/if}
										</li>
									{/each}
								</ul>
							</li>
						{/each}
					</ol>
				{/if}
			</section>

			{#if byAccount.length > 0}
				<section class="card" aria-labelledby="accounts-title">
					<h2 id="accounts-title" class="text-title-lg flex items-center gap-2">
						<IconWallet class="size-5 text-primary" aria-hidden="true" />{m.recurring_by_account()}
					</h2>
					<p class="mb-4 text-body-sm text-on-surface-variant">{m.recurring_by_account_intro()}</p>
					<ul class="space-y-2">
						{#each byAccount as [accountId, minor] (accountId)}
							<li
								class="flex items-center justify-between gap-3 rounded-2xl bg-surface-container-low px-4 py-3"
							>
								<span class="truncate text-label-lg">{accountName.get(accountId) ?? ''}</span>
								<span class="font-display text-title-sm whitespace-nowrap tabular-nums">
									{money(minor)}
								</span>
							</li>
						{/each}
					</ul>
				</section>
			{/if}
		</aside>
	</div>
{/if}
