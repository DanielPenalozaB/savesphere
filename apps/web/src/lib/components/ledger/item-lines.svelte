<script lang="ts">
	import IconAdd from '~icons/material-symbols/add';
	import IconClose from '~icons/material-symbols/close';
	import { amountInput } from '#lib/amount-input.ts';
	import { formatMoney } from '#lib/money.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { lineTotal, type ItemFormLine } from '#lib/items.ts';

	/**
	 * The detail of an expense being edited: what was bought, how many and the unit price; each
	 * line is both. Posts `item_label` / `item_quantity` / `item_amount` (the unit price); `total`
	 * follows the rows.
	 * `lines` is read once, when it opens.
	 */
	interface Props {
		lines: ItemFormLine[];
		currency: string;
		locale: string;
		total?: number;
	}

	let { lines, currency, locale, total = $bindable(0) }: Props = $props();

	let nextKey = 0;
	const keyed = (line: ItemFormLine) => ({ ...line, key: nextKey++ });
	// svelte-ignore state_referenced_locally
	let rows = $state(
		(lines.length > 0 ? lines : [{ label: '', quantity: '', amount: '' }]).map(keyed)
	);

	$effect(() => {
		total = rows.reduce((sum, row) => sum + lineTotal(row, currency, locale), 0);
	});

	const inputClass =
		'rounded-2xl border-0 bg-surface-container-low px-4 py-3 text-body-lg text-on-surface focus:bg-surface-container-lowest focus:ring-2 focus:ring-primary-container';
</script>

<fieldset class="space-y-2">
	<legend class="mb-1 text-label-md tracking-wider text-on-surface-variant uppercase">
		{m.items_title()}
	</legend>
	{#each rows as row (row.key)}
		<div class="flex items-center gap-2">
			<input
				name="item_label"
				bind:value={row.label}
				maxlength="80"
				aria-label={m.items_product()}
				placeholder={m.items_product_placeholder()}
				class={[inputClass, 'min-w-0 flex-1']}
			/>
			<input
				name="item_quantity"
				bind:value={row.quantity}
				inputmode="numeric"
				aria-label={m.items_quantity()}
				placeholder="1"
				class={[inputClass, 'w-16 shrink-0 text-center tabular-nums']}
			/>
			<input
				name="item_amount"
				bind:value={row.amount}
				{@attach amountInput({ locale, currency })}
				inputmode="decimal"
				autocomplete="off"
				aria-label={m.items_amount()}
				class={[inputClass, 'w-32 shrink-0 text-end tabular-nums sm:w-40']}
			/>
			<span
				class="hidden w-28 shrink-0 text-end text-label-lg text-on-surface-variant tabular-nums sm:block"
				aria-label={m.items_line_total()}
			>
				{formatMoney(lineTotal(row, currency, locale), currency, locale)}
			</span>
			<button
				type="button"
				class="flex size-9 shrink-0 items-center justify-center rounded-full text-on-surface-variant hover:bg-surface-container-low"
				aria-label={m.items_remove({ label: row.label || m.items_product() })}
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
			onclick={() => rows.push(keyed({ label: '', quantity: '', amount: '' }))}
		>
			<IconAdd class="size-5" aria-hidden="true" />{m.items_add()}
		</button>
		<span class="text-label-lg tabular-nums">
			{m.items_sum()}: {formatMoney(total, currency, locale)}
		</span>
	</div>
</fieldset>
