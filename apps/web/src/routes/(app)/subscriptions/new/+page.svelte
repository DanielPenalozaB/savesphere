<script lang="ts">
	import PageHeader from '#lib/components/page-header.svelte';
	import RecurringForm from '#lib/components/recurring/recurring-form.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{m.recurring_new_title()} · {m.app_name()}</title>
</svelte:head>

<PageHeader title={m.recurring_new_title()} intro={m.recurring_new_intro()} />
<div class="max-w-xl card">
	<RecurringForm
		accounts={data.accounts}
		categories={data.categories}
		locale={data.locale}
		today={data.today}
		error={form?.error}
		submitLabel={m.recurring_save()}
		savedMessage={m.recurring_created()}
	/>
</div>
