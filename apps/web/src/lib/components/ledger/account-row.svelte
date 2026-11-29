<script lang="ts">
	import type { Account } from '@savesphere/contracts';
	import { resolve } from '$app/paths';
	import { accountKindIcons, accountKindLabels } from '#lib/accounts.ts';
	import { formatMoney } from '#lib/money.ts';

	/** One line per account: kind icon, name and balance. The kind is in the icon's tooltip. */
	let { account, locale }: { account: Account; locale: string } = $props();
	const Icon = $derived(accountKindIcons[account.kind]);
</script>

<a
	href={resolve('/(app)/accounts/[id]', { id: account.id })}
	class="flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-container-low"
>
	<span
		class="flex size-8 shrink-0 items-center justify-center rounded-full bg-surface-container-low text-on-surface-variant"
		title={accountKindLabels[account.kind]()}
	>
		<Icon class="size-[1.125rem]" aria-hidden="true" />
		<span class="sr-only">{accountKindLabels[account.kind]()}</span>
	</span>
	<span class="min-w-0 flex-1 truncate text-label-lg" title={account.name}>{account.name}</span>
	<span
		class={[
			'shrink-0 font-display text-title-sm whitespace-nowrap tabular-nums',
			account.balanceMinor < 0 ? 'text-error' : 'text-on-surface'
		]}
	>
		{formatMoney(account.balanceMinor, account.currency, locale)}
	</span>
</a>
