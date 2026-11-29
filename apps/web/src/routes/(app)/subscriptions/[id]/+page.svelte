<script lang="ts">
	import IconBack from '~icons/material-symbols/arrow-back';
	import { resolve } from '$app/paths';
	import RecurringForm from '#lib/components/recurring/recurring-form.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.item.description} · {m.app_name()}</title>
</svelte:head>

<a
	href={resolve('subscriptions')}
	class="mb-4 inline-flex items-center gap-1 text-label-lg text-on-surface-variant transition hover:text-primary"
>
	<IconBack class="size-5" aria-hidden="true" />{m.recurring_back()}
</a>
<h1 class="mb-6 text-headline-lg md:text-headline-xl">{data.item.description}</h1>
<div class="max-w-xl card">
	<RecurringForm
		item={data.item}
		accounts={data.accounts}
		categories={data.categories}
		locale={data.locale}
		today={data.today}
		error={form?.error}
		submitLabel={m.recurring_update()}
		savedMessage={m.recurring_updated()}
	/>
</div>
