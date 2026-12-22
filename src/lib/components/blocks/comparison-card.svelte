<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import Info from '@lucide/svelte/icons/info';

	import type { Comparison } from '#lib/data/comparisons/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = { comparison: Comparison };
	let { comparison }: Props = $props();

	const overview = $derived(comparison.overview);
</script>

<!-- The link's ::after covers the card, so all of it is clickable but only the link is announced. -->
<article
	class="group border-border bg-card hover:border-primary relative flex h-full flex-col rounded border p-5 transition-colors"
>
	<div class="mb-4 flex items-center gap-3">
		<!-- White in dark mode too: the icons are drawn for light backgrounds. The theme has no `bg-white`. -->
		<div
			class="border-border flex size-11 shrink-0 items-center justify-center rounded border bg-[white]"
			aria-hidden="true"
		>
			{#if comparison.icon}
				<img src={comparison.icon} alt="" width="28" height="28" class="size-7" loading="lazy" />
			{:else}
				<span class="text-lg font-bold text-(--theme-color-navy)">{comparison.name.charAt(0)}</span>
			{/if}
		</div>
		<div class="min-w-0">
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h4 class="text-lg leading-snug font-bold">{comparison.name}</h4>
				{#if overview.status}
					<span class="border-border text-muted-foreground rounded border px-2 py-0.5 text-xs">
						{overview.status}
					</span>
				{/if}
			</div>
			<p class="text-muted-foreground text-sm">
				<span class="sr-only">Price:</span>
				{overview.pricing}
			</p>
		</div>
	</div>

	<p class="mb-2 text-pretty">Good for {overview.goodFor}</p>
	<p class="text-muted-foreground mb-4 flex gap-2 text-sm text-pretty">
		<Info class="mt-0.5 size-4 shrink-0" aria-hidden="true" />
		<span><span class="sr-only">Keep in mind:</span> {overview.keepInMind}</span>
	</p>

	<a
		class="text-primary after:outline-ring mt-auto inline-flex items-center gap-2 self-start text-sm font-medium outline-none after:absolute after:inset-0 after:rounded focus-visible:after:outline-2 focus-visible:after:outline-offset-2"
		href={localizeHref(`/alternatives/${comparison.slug}`)}
	>
		{m.alternatives_card_cta()}
		<span class="sr-only">{comparison.title}</span>
		<ArrowRight
			class="size-4 transition-transform group-hover:translate-x-1 motion-reduce:transition-none"
			aria-hidden="true"
		/>
	</a>
</article>
