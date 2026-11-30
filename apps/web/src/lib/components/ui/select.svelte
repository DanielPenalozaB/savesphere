<script lang="ts" module>
	export interface SelectItem {
		value: string;
		label: string;
		/** Language of the label, when it isn't the UI's (e.g. "Español" in an English UI). */
		lang?: string;
		/** Shown at the end of the option and the field, e.g. an account's balance. */
		detail?: string;
		/** Marks the detail as negative (a debt, an overdrawn account). */
		negative?: boolean;
	}
</script>

<script lang="ts">
	import { Select } from 'bits-ui';
	import { dialogLayer } from './dialog-layer.svelte.ts';
	import IconCheck from '~icons/material-symbols/check';
	import IconDown from '~icons/material-symbols/keyboard-arrow-down';
	import IconUp from '~icons/material-symbols/keyboard-arrow-up';

	/**
	 * Dropdown in the app's style (shadcn-svelte's Select on Bits UI). Posts with forms through a
	 * hidden input, so an option whose value is "" (like "None") works too.
	 */
	interface Props {
		items: SelectItem[];
		value?: string;
		name?: string;
		disabled?: boolean;
		/** Needed when no surrounding <label> names it. */
		'aria-label'?: string;
		id?: string;
		size?: 'md' | 'sm';
		class?: string;
		onValueChange?: (value: string) => void;
	}

	let {
		items,
		value = $bindable(items[0]?.value ?? ''),
		name,
		disabled = false,
		'aria-label': ariaLabel,
		id,
		size = 'md',
		class: className,
		onValueChange
	}: Props = $props();

	// Bits UI reads "" as "nothing selected"; give that option a stand-in key.
	const EMPTY = '\u0000empty';
	const toKey = (v: string) => (v === '' ? EMPTY : v);
	const fromKey = (key: string) => (key === EMPTY ? '' : key);

	const selected = $derived(items.find((item) => item.value === value));

	let trigger = $state<HTMLElement | null>(null);
	let open = $state(false);
	const layer = dialogLayer(
		() => trigger,
		() => open
	);
</script>

<Select.Root
	type="single"
	bind:open
	value={toKey(value)}
	onValueChange={(key) => {
		value = fromKey(key);
		onValueChange?.(value);
	}}
	items={items.map((item) => ({ value: toKey(item.value), label: item.label }))}
	{disabled}
>
	<Select.Trigger
		bind:ref={trigger}
		{id}
		aria-label={ariaLabel}
		class={[
			'flex items-center justify-between gap-2 border-0 bg-surface-container-low text-start text-on-surface transition',
			'focus-visible:bg-surface-container-lowest focus-visible:ring-2 focus-visible:ring-primary-container focus-visible:outline-none',
			'data-[state=open]:bg-surface-container-lowest data-[state=open]:ring-2 data-[state=open]:ring-primary-container',
			'disabled:cursor-not-allowed disabled:opacity-60',
			size === 'md'
				? 'w-full rounded-2xl px-4 py-3 text-body-lg'
				: 'rounded-xl py-2 pr-3 pl-4 text-label-lg text-on-surface-variant',
			className
		]}
	>
		<span class="truncate" lang={selected?.lang}>{selected?.label ?? ''}</span>
		{#if selected?.detail}
			<span
				class={[
					'ms-auto shrink-0 tabular-nums',
					selected.negative ? 'text-error' : 'text-on-surface-variant'
				]}
			>
				{selected.detail}
			</span>
		{/if}
		<IconDown class="size-5 shrink-0 text-on-surface-variant" aria-hidden="true" />
	</Select.Trigger>
	<Select.Portal to={layer.portalTo}>
		<Select.Content
			sideOffset={6}
			collisionBoundary={layer.boundary}
			collisionPadding={8}
			class="z-50 max-h-[min(20rem,var(--bits-select-content-available-height))] w-[var(--bits-select-anchor-width)] min-w-40 overflow-hidden rounded-xl bg-surface-container-lowest p-1 shadow-lg ring-1 ring-outline-variant/40 outline-none"
		>
			<Select.ScrollUpButton class="flex justify-center py-1 text-on-surface-variant">
				<IconUp class="size-4" aria-hidden="true" />
			</Select.ScrollUpButton>
			<Select.Viewport>
				{#each items as item (item.value)}
					<Select.Item
						value={toKey(item.value)}
						label={item.label}
						class="flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-body-md text-on-surface outline-none select-none data-highlighted:bg-surface-container-low data-[disabled]:opacity-50"
					>
						{#snippet children({ selected: isSelected })}
							<span class="flex-1 truncate" lang={item.lang}>{item.label}</span>
							{#if item.detail}
								<span
									class={[
										'shrink-0 text-body-sm tabular-nums',
										item.negative ? 'text-error' : 'text-on-surface-variant'
									]}
								>
									{item.detail}
								</span>
							{/if}
							{#if isSelected}
								<IconCheck class="size-4 shrink-0 text-primary" aria-hidden="true" />
							{/if}
						{/snippet}
					</Select.Item>
				{/each}
			</Select.Viewport>
			<Select.ScrollDownButton class="flex justify-center py-1 text-on-surface-variant">
				<IconDown class="size-4" aria-hidden="true" />
			</Select.ScrollDownButton>
		</Select.Content>
	</Select.Portal>
</Select.Root>
{#if name}<input type="hidden" {name} {value} {disabled} />{/if}
