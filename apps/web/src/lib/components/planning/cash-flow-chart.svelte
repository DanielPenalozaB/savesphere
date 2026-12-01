<script lang="ts">
	import { minorUnitOf, type Projection } from '@savesphere/contracts';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';

	/**
	 * Available money over the next days as a step line (balances jump on payment days), with the
	 * cushion as a dashed line, a marker on days money moves and the lowest point called out.
	 * Hover, touch or the arrow keys move a crosshair that shows that day's balance and movements.
	 * With `history`, the days before today are drawn first in a muted line (what happened), with a
	 * marker on today where the projection starts.
	 */
	interface Props {
		points: Projection['points'];
		history?: Projection['history'];
		/** The projection with a simulated purchase: a dashed line from today on. */
		simulated?: Projection['points'] | null;
		cushionMinor: number;
		lowest: Projection['lowest'];
		currency: string;
		locale: string;
	}

	let {
		points: projected,
		history = [],
		simulated = null,
		cushionMinor,
		lowest,
		currency,
		locale
	}: Props = $props();

	const points = $derived([...history, ...projected]);
	/** Where today (and the projection) starts. */
	const todayIndex = $derived(history.length);

	const HEIGHT = 260;
	const PAD = { top: 16, right: 16, bottom: 28, left: 72 };
	let width = $state(640);
	let active = $state<number | null>(null);

	const plotWidth = $derived(Math.max(width - PAD.left - PAD.right, 1));
	const plotHeight = HEIGHT - PAD.top - PAD.bottom;

	const domain = $derived.by(() => {
		const values = [
			...points.map((p) => p.balanceMinor),
			...(simulated ?? []).map((p) => p.balanceMinor),
			cushionMinor
		];
		const min = Math.min(...values);
		const max = Math.max(...values);
		const pad = (max - min) * 0.12 || Math.abs(max) * 0.12 || 1;
		return { min: min - pad, max: max + pad };
	});
	const x = (index: number) => PAD.left + (index / Math.max(points.length - 1, 1)) * plotWidth;
	const y = (minor: number) =>
		PAD.top + ((domain.max - minor) / (domain.max - domain.min)) * plotHeight;

	/** Steps: the balance holds all day and changes on the day money moves. */
	const steps = (from: number, to: number) =>
		points
			.slice(from, to + 1)
			.map((point, k) =>
				k === 0
					? `M${x(from)},${y(point.balanceMinor)}`
					: `H${x(from + k)}V${y(point.balanceMinor)}`
			)
			.join('');
	/** What happened: up to today's balance. */
	const past = $derived(todayIndex > 0 ? steps(0, todayIndex) : '');
	const line = $derived(steps(todayIndex, points.length - 1));
	/** The simulated purchase, aligned with the projection (it starts today). */
	const simulatedLine = $derived(
		simulated
			? simulated
					.slice(0, points.length - todayIndex)
					.map((point, k) =>
						k === 0
							? `M${x(todayIndex)},${y(point.balanceMinor)}`
							: `H${x(todayIndex + k)}V${y(point.balanceMinor)}`
					)
					.join('')
			: ''
	);
	const area = $derived(
		`${steps(0, points.length - 1)}H${x(points.length - 1)}V${PAD.top + plotHeight}H${x(0)}Z`
	);

	const compact = $derived(
		new Intl.NumberFormat(locale, {
			style: 'currency',
			currency,
			currencyDisplay: 'narrowSymbol',
			notation: 'compact',
			maximumFractionDigits: 1
		})
	);
	const unit = (minor: number) => minor / 10 ** minorUnitOf(currency);
	const yTicks = $derived(
		Array.from({ length: 4 }, (_, i) => domain.min + ((domain.max - domain.min) * i) / 3)
	);
	const dayLabel = $derived(
		new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', timeZone: 'UTC' })
	);
	const fullDate = $derived(
		new Intl.DateTimeFormat(locale, {
			weekday: 'long',
			day: 'numeric',
			month: 'long',
			timeZone: 'UTC'
		})
	);
	const at = (date: string) => new Date(`${date}T00:00:00Z`);
	/** A label every week from today, or every two on narrow screens. */
	const xTicks = $derived.by(() => {
		const every = plotWidth < 420 ? 14 : 7;
		return points
			.map((p, i) => ({ i, date: p.date }))
			.filter(({ i }) => (((i - todayIndex) % every) + every) % every === 0);
	});
	const lowestIndex = $derived(points.findIndex((p) => p.date === lowest.date));
	const belowCushion = $derived(lowest.balanceMinor < cushionMinor);

	const money = (minor: number) => formatMoney(minor, currency, locale);
	const point = $derived(active === null ? null : points[active]);

	function pick(event: PointerEvent) {
		const box = (event.currentTarget as SVGRectElement).getBoundingClientRect();
		const ratio = (event.clientX - box.left) / box.width;
		active = Math.min(points.length - 1, Math.max(0, Math.round(ratio * (points.length - 1))));
	}
	function keys(event: KeyboardEvent) {
		const step = { ArrowRight: 1, ArrowLeft: -1, PageDown: 7, PageUp: -7 }[event.key];
		if (event.key === 'Escape') active = null;
		if (step === undefined) return;
		event.preventDefault();
		active = Math.min(points.length - 1, Math.max(0, (active ?? todayIndex - step) + step));
	}
</script>

<!-- A slider over the days: the arrow keys move the crosshair, and screen readers hear each day. -->
<div
	class="relative rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary-container"
	bind:clientWidth={width}
	tabindex="0"
	role="slider"
	aria-label={m.planning_chart_label({
		lowest: money(lowest.balanceMinor),
		date: fullDate.format(at(lowest.date))
	})}
	aria-valuemin={0}
	aria-valuemax={points.length - 1}
	aria-valuenow={active ?? 0}
	aria-valuetext={point
		? `${fullDate.format(at(point.date))}: ${money(point.balanceMinor)}`
		: undefined}
	onkeydown={keys}
	onblur={() => (active = null)}
>
	<svg {width} height={HEIGHT} class="block overflow-visible" aria-hidden="true">
		{#each yTicks as tick (tick)}
			<line
				x1={PAD.left}
				x2={PAD.left + plotWidth}
				y1={y(tick)}
				y2={y(tick)}
				class="stroke-surface-container-high"
				stroke-width="1"
			/>
			<text
				x={PAD.left - 8}
				y={y(tick)}
				dy="0.32em"
				text-anchor="end"
				class="fill-on-surface-variant text-label-sm"
			>
				{compact.format(unit(tick))}
			</text>
		{/each}
		{#each xTicks as tick (tick.i)}
			<text
				x={x(tick.i)}
				y={HEIGHT - 8}
				text-anchor={tick.i === 0 ? 'start' : 'middle'}
				class="fill-on-surface-variant text-label-sm"
			>
				{dayLabel.format(at(tick.date)).replace('.', '')}
			</text>
		{/each}

		<path d={area} class="fill-primary-container/10" />
		{#if domain.min < 0 && domain.max > 0}
			<line
				x1={PAD.left}
				x2={PAD.left + plotWidth}
				y1={y(0)}
				y2={y(0)}
				class="stroke-on-surface-variant/40"
				stroke-width="1"
			/>
		{/if}
		<line
			x1={PAD.left}
			x2={PAD.left + plotWidth}
			y1={y(cushionMinor)}
			y2={y(cushionMinor)}
			class="stroke-on-surface-variant"
			stroke-width="1.5"
			stroke-dasharray="6 4"
		/>
		<text
			x={PAD.left + plotWidth}
			y={y(cushionMinor) - 6}
			text-anchor="end"
			class="fill-on-surface-variant text-label-sm"
		>
			{m.planning_cushion_short()}
		</text>
		{#if past}
			<path
				d={past}
				class="fill-none stroke-on-surface-variant"
				stroke-width="2"
				stroke-linejoin="round"
			/>
			<line
				x1={x(todayIndex)}
				x2={x(todayIndex)}
				y1={PAD.top}
				y2={PAD.top + plotHeight}
				class="stroke-on-surface-variant/50"
				stroke-width="1"
				stroke-dasharray="2 3"
			/>
			<text
				x={x(todayIndex) + 4}
				y={PAD.top + 10}
				class="fill-on-surface-variant text-label-sm font-semibold"
			>
				{m.planning_chart_today()}
			</text>
		{/if}
		{#if simulatedLine}
			<path
				d={simulatedLine}
				class="fill-none stroke-error"
				stroke-width="2"
				stroke-dasharray="5 4"
				stroke-linejoin="round"
			/>
		{/if}
		<path
			d={line}
			class="fill-none stroke-primary-container"
			stroke-width="2"
			stroke-linejoin="round"
		/>

		{#each points as p, i (p.date)}
			{#if p.events.length > 0}
				<circle
					cx={x(i)}
					cy={y(p.balanceMinor)}
					r="4"
					class={[
						'stroke-surface-container-lowest',
						i < todayIndex ? 'fill-on-surface-variant' : 'fill-primary-container'
					]}
					stroke-width="2"
				/>
			{/if}
		{/each}
		{#if lowestIndex >= 0}
			<circle
				cx={x(lowestIndex)}
				cy={y(lowest.balanceMinor)}
				r="6"
				class={['stroke-surface-container-lowest', belowCushion ? 'fill-error' : 'fill-on-surface']}
				stroke-width="2"
			/>
		{/if}

		{#if point && active !== null}
			<line
				x1={x(active)}
				x2={x(active)}
				y1={PAD.top}
				y2={PAD.top + plotHeight}
				class="stroke-on-surface-variant/60"
				stroke-width="1"
			/>
			<circle
				cx={x(active)}
				cy={y(point.balanceMinor)}
				r="5"
				class="fill-surface-container-lowest stroke-primary-container"
				stroke-width="2"
			/>
		{/if}
		<rect
			x={PAD.left}
			y={PAD.top}
			width={plotWidth}
			height={plotHeight}
			fill="transparent"
			class="cursor-crosshair touch-pan-y"
			role="presentation"
			onpointermove={pick}
			onpointerdown={pick}
			onpointerleave={() => (active = null)}
		/>
	</svg>

	{#if point && active !== null}
		<div
			class="pointer-events-none absolute top-2 z-10 w-56 rounded-xl bg-inverse-surface p-3 text-inverse-on-surface shadow-lg"
			style:left="{Math.min(Math.max(x(active) - 112, 0), width - 224)}px"
			aria-hidden="true"
		>
			<p class="text-label-md text-inverse-on-surface/70 first-letter:uppercase">
				{fullDate.format(at(point.date))}
			</p>
			<p class="text-title-md font-display tabular-nums">{money(point.balanceMinor)}</p>
			{#each point.events.slice(0, 4) as event (event.id)}
				<p class="flex justify-between gap-2 text-body-sm">
					<span class="truncate">{event.label || m.planning_movement()}</span>
					<span class="shrink-0 tabular-nums">
						{formatMoney(event.amountMinor, currency, locale, { signed: true })}
					</span>
				</p>
			{/each}
			{#if point.events.length > 4}
				<p class="text-body-sm text-inverse-on-surface/70">
					{m.planning_more_events({ count: point.events.length - 4 })}
				</p>
			{/if}
		</div>
	{/if}
</div>

{#if history.length > 0 || simulated}
	<p class="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-body-sm text-on-surface-variant">
		{#if history.length > 0}
			<span class="flex items-center gap-2">
				<span class="h-0.5 w-4 rounded-full bg-on-surface-variant" aria-hidden="true"></span>
				{m.planning_legend_actual()}
			</span>
		{/if}
		<span class="flex items-center gap-2">
			<span class="h-0.5 w-4 rounded-full bg-primary-container" aria-hidden="true"></span>
			{m.planning_legend_projected()}
		</span>
		{#if simulated}
			<span class="flex items-center gap-2">
				<span class="w-4 border-t-2 border-dashed border-error" aria-hidden="true"></span>
				{m.planning_sim_legend()}
			</span>
		{/if}
	</p>
{/if}
