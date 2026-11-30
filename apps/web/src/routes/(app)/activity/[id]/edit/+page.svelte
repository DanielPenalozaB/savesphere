<script lang="ts">
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import PageHeader from '#lib/components/page-header.svelte';
	import TransactionForm from '#lib/components/ledger/transaction-form.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { toast } from '#lib/toast.svelte.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.tx_edit_title()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.tx_edit_title()} />
<div class="max-w-xl card">
	<TransactionForm
		accounts={data.accounts}
		categories={data.categories}
		today={data.today}
		clientRef=""
		values={form?.values ?? data.values}
		error={form?.error}
		cancelLink
		action={resolve('/(app)/activity/[id]/edit', { id: data.tx.id })}
		submitLabel={m.tx_update()}
		excluded={data.tx.entries}
		onsaved={() => {
			toast(m.tx_updated());
			goto(resolve('activity'));
		}}
	/>
</div>
