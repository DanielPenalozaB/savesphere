<script lang="ts">
	import { DatePicker } from 'bits-ui';
	import { getLocalTimeZone, parseDate, today as todayIn } from '@internationalized/date';
	import type { DateValue } from '@internationalized/date';
	import IconCalendar from '~icons/material-symbols/calendar-today-outline';
	import IconLeft from '~icons/material-symbols/chevron-left';
	import IconRight from '~icons/material-symbols/chevron-right';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { dialogLayer } from './dialog-layer.svelte.ts';

	/**
	 * Date field with a calendar (shadcn-svelte's date picker on Bits UI), in the app's style.
	 * Typed day by day in the locale's order or picked from the calendar; posts "YYYY-MM-DD" through
	 * a hidden input, like <input type="date">.
	 */
	interface Props {
		label: string;
		name: string;
		/** "YYYY-MM-DD", or "" for no date. */
		value?: string;
		min?: string;
		max?: string;
		required?: boolean;
		hint?: string;
		/** Number and date locale, e.g. "es-CO"; the field orders day, month and year by it. */
		locale?: string;
		/** The user's today ("YYYY-MM-DD"), for the "Today" button. */
		today?: string;
	}

	let {
		label,
		name,
		value = $bindable(''),
		min,
		max,
		required = false,
		hint,
		locale = getLocale(),
		today
	}: Props = $props();

	const toDate = (iso: string | undefined) => {
		try {
			return iso ? parseDate(iso) : undefined;
		} catch {
			return undefined;
		}
	};
	const date = $derived(toDate(value));
	const todayDate = $derived(toDate(today) ?? todayIn(getLocalTimeZone()));
	const minValue = $derived(toDate(min));
	const maxValue = $derived(toDate(max));
	const outOfRange = (day: DateValue) =>
		(minValue && day.compare(minValue) < 0) || (maxValue && day.compare(maxValue) > 0);

	/** The locale's first day of the week (Monday in Colombia, Sunday in the US). */
	const weekStartsOn = $derived.by(() => {
		try {
			const info = new Intl.Locale(locale) as Intl.Locale & {
				getWeekInfo?: () => { firstDay: number };
			};
			return ((info.getWeekInfo?.().firstDay ?? 7) % 7) as 0 | 1 | 2 | 3 | 4 | 5 | 6;
		} catch {
			return 0;
		}
	});

	let anchor = $state<HTMLElement | null>(null);
	let open = $state(false);
	const layer = dialogLayer(
		() => anchor,
		() => open
	);

	const set = (day: DateValue | undefined) => {
		value = day ? day.toString() : '';
	};
</script>

<DatePicker.Root
	value={date}
	onValueChange={set}
	bind:open
	{locale}
	{weekStartsOn}
	{minValue}
	{maxValue}
	{required}
	fixedWeeks
	disableDaysOutsideMonth={false}
	weekdayFormat="short"
>
	<div>
		<!-- Spaced like the other forms' <label><span>, so fields side by side line up. -->
		<div><DatePicker.Label class="inline text-label-lg">{label}</DatePicker.Label></div>
		<DatePicker.Input
			bind:ref={anchor}
			class="flex w-full items-center rounded-2xl bg-surface-container-low px-4 py-3 text-body-lg text-on-surface transition focus-within:bg-surface-container-lowest focus-within:ring-2 focus-within:ring-primary-container"
		>
			{#snippet children({ segments })}
				<span class="flex flex-1 items-center tabular-nums">
					{#each segments as { part, value: text }, i (i)}
						<DatePicker.Segment
							{part}
							class={[
								'focus:text-on-primary-fixed rounded px-0.5 outline-none focus:bg-primary-fixed',
								part === 'literal' ? 'px-0 text-on-surface-variant' : '',
								'data-[placeholder]:text-on-surface-variant/70'
							]}
						>
							{text}
						</DatePicker.Segment>
					{/each}
				</span>
				<DatePicker.Trigger
					aria-label={m.date_open_calendar()}
					class="-my-2 -mr-2 flex size-9 items-center justify-center rounded-xl text-on-surface-variant hover:bg-surface-container hover:text-on-surface"
				>
					<IconCalendar class="size-5" aria-hidden="true" />
				</DatePicker.Trigger>
			{/snippet}
		</DatePicker.Input>
		{#if hint}<span class="mt-1 block text-body-sm text-on-surface-variant">{hint}</span>{/if}
	</div>
	<DatePicker.Portal to={layer.portalTo}>
		<DatePicker.Content
			sideOffset={6}
			align="start"
			customAnchor={anchor}
			collisionBoundary={layer.boundary}
			collisionPadding={8}
			class="z-50 rounded-xl bg-surface-container-lowest p-3 shadow-lg ring-1 ring-outline-variant/40 outline-none"
		>
			<DatePicker.Calendar>
				{#snippet children({ months, weekdays })}
					<DatePicker.Header class="mb-2 flex items-center justify-between gap-2">
						<DatePicker.PrevButton
							class="flex size-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low disabled:opacity-40"
						>
							<IconLeft class="size-5" aria-hidden="true" />
						</DatePicker.PrevButton>
						<DatePicker.Heading class="text-title-sm first-letter:uppercase" />
						<DatePicker.NextButton
							class="flex size-8 items-center justify-center rounded-lg text-on-surface-variant hover:bg-surface-container-low disabled:opacity-40"
						>
							<IconRight class="size-5" aria-hidden="true" />
						</DatePicker.NextButton>
					</DatePicker.Header>
					{#each months as month (month.value.toString())}
						<DatePicker.Grid class="border-collapse">
							<DatePicker.GridHead>
								<DatePicker.GridRow class="flex">
									{#each weekdays as day (day)}
										<DatePicker.HeadCell
											class="w-9 text-center text-label-md font-normal text-on-surface-variant capitalize"
										>
											{day.slice(0, 2)}
										</DatePicker.HeadCell>
									{/each}
								</DatePicker.GridRow>
							</DatePicker.GridHead>
							<DatePicker.GridBody>
								{#each month.weeks as week, w (w)}
									<DatePicker.GridRow class="flex">
										{#each week as day (day.toString())}
											<DatePicker.Cell date={day} month={month.value} class="size-9 p-0">
												<DatePicker.Day
													class={[
														'flex size-9 items-center justify-center rounded-lg text-body-md tabular-nums transition-colors',
														'hover:bg-surface-container-low data-[outside-month]:text-on-surface-variant/40',
														'data-[today]:font-semibold data-[today]:text-primary',
														'data-[selected]:bg-primary-container data-[selected]:text-on-primary data-[selected]:hover:bg-primary-container',
														'data-[disabled]:pointer-events-none data-[disabled]:opacity-30 data-[unavailable]:line-through'
													]}
												/>
											</DatePicker.Cell>
										{/each}
									</DatePicker.GridRow>
								{/each}
							</DatePicker.GridBody>
						</DatePicker.Grid>
					{/each}
				{/snippet}
			</DatePicker.Calendar>
			<footer class="mt-2 flex justify-between border-t border-surface-container pt-2">
				{#if required}<span></span>{:else}
					<button
						type="button"
						class="rounded-lg px-3 py-1.5 text-label-lg text-on-surface-variant hover:bg-surface-container-low"
						onclick={() => {
							set(undefined);
							open = false;
						}}
					>
						{m.date_clear()}
					</button>
				{/if}
				<button
					type="button"
					disabled={outOfRange(todayDate)}
					class="rounded-lg px-3 py-1.5 text-label-lg text-primary hover:bg-primary-fixed disabled:opacity-40"
					onclick={() => {
						set(todayDate);
						open = false;
					}}
				>
					{m.date_today()}
				</button>
			</footer>
		</DatePicker.Content>
	</DatePicker.Portal>
</DatePicker.Root>
<input type="hidden" {name} {value} />
