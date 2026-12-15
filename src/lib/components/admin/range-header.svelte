<!--
	Page title, the period it shows and the range switch (today, 7 days, …). Ranges are
	links (`?range=`), so a view can be bookmarked and shared, and works without JS.
-->
<script lang="ts">
	import { SvelteURLSearchParams } from 'svelte/reactivity';

	import { periodDateLabel, RANGE_LABELS, type RangeKey, RANGES } from '#lib/admin/period.ts';
	import { page } from '$app/state';

	let { title, range, from, to }: { title: string; range: RangeKey; from: string; to: string } =
		$props();

	const hrefFor = (key: RangeKey) => {
		const params = new SvelteURLSearchParams(page.url.search);
		params.set('range', key);
		return `?${params}`;
	};
</script>

<header class="mb-8 flex flex-wrap items-end justify-between gap-4">
	<div>
		<h1 class="text-2xl font-bold">{title}</h1>
		<p class="text-muted-foreground text-sm">
			{periodDateLabel(from)} – {periodDateLabel(to)}{range === 'all'
				? ''
				: ', compared with the period before'}
		</p>
	</div>
	<nav class="bg-muted flex flex-wrap gap-1 rounded p-1" aria-label="Period">
		{#each RANGES as key (key)}
			<a
				href={hrefFor(key)}
				data-sveltekit-noscroll
				aria-current={range === key ? 'page' : undefined}
				class="rounded px-3 py-1.5 text-sm font-medium transition-colors {range === key
					? 'bg-foreground text-background'
					: 'hover:bg-background'}"
			>
				{RANGE_LABELS[key]}
			</a>
		{/each}
	</nav>
</header>
