<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	import type { Comparison } from '#lib/data/comparisons/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = { comparison: Comparison };
	let { comparison }: Props = $props();

	const overview = $derived(comparison.overview);
	const facts = $derived([
		{ label: 'Good for', value: overview.goodFor },
		{ label: 'Keep in mind', value: overview.keepInMind },
		{ label: 'Price', value: overview.pricing }
	]);
</script>

<!-- The link's ::after covers the card, so all of it is clickable but only the link is announced. -->
<article
	class="group border-border bg-card hover:border-primary relative flex h-full flex-col rounded border p-5 transition-colors md:p-6"
>
	<div class="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1">
		<h4 class="text-xl font-bold">{comparison.name}</h4>
		{#if overview.status}
			<span class="border-border text-muted-foreground rounded border px-2 py-0.5 text-xs">
				{overview.status}
			</span>
		{/if}
	</div>

	<dl class="mb-6 grid gap-3">
		{#each facts as { label, value } (label)}
			<div>
				<dt class="text-muted-foreground text-sm">{label}</dt>
				<dd class="text-pretty">{value}</dd>
			</div>
		{/each}
	</dl>

	<a
		class="text-primary mt-auto inline-flex items-center gap-2 font-medium after:absolute after:inset-0"
		href={localizeHref(`/alternatives/${comparison.slug}`)}
	>
		{m.alternatives_card_cta()}
		<span class="sr-only">{comparison.title}</span>
		<ArrowRight
			class="h-4 w-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
			aria-hidden="true"
		/>
	</a>
</article>
