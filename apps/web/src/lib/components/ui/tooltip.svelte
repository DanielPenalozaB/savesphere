<script lang="ts">
	import type { Snippet } from 'svelte';
	import { Tooltip } from 'bits-ui';

	/**
	 * A short hint shown on hover or keyboard focus (shadcn-svelte's Tooltip on Bits UI), in the
	 * app's style. The wrapped content becomes focusable, so keyboard users get the hint too; put
	 * the same information in the content for screen readers (e.g. an `sr-only` span).
	 */
	interface Props {
		text: string;
		children: Snippet;
		/** Classes for the element that wraps `children`. */
		class?: string;
		side?: 'top' | 'bottom' | 'left' | 'right';
	}

	let { text, children, class: className, side = 'top' }: Props = $props();
</script>

<Tooltip.Provider delayDuration={300}>
	<Tooltip.Root>
		<Tooltip.Trigger>
			{#snippet child({ props })}
				<!-- Focusable on purpose: keyboard users reach the hint like mouse users do. -->
				<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
				<div
					{...props}
					tabindex="0"
					class={[
						'rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-primary-container',
						className
					]}
				>
					{@render children()}
				</div>
			{/snippet}
		</Tooltip.Trigger>
		<Tooltip.Portal>
			<Tooltip.Content
				{side}
				sideOffset={6}
				collisionPadding={8}
				class="z-50 rounded-lg bg-inverse-surface px-2.5 py-1.5 text-label-md text-inverse-on-surface shadow-lg"
			>
				{text}
			</Tooltip.Content>
		</Tooltip.Portal>
	</Tooltip.Root>
</Tooltip.Provider>
