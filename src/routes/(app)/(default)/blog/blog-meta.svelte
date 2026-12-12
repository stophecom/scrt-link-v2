<script lang="ts">
	import type { SvelteHTMLElements } from 'svelte/elements';

	import { cn } from '#lib/client/utils.ts';
	import { formatDate } from '#lib/i18n.ts';
	import type { BlogCategory } from '#lib/types.ts';

	let {
		date,
		categories,
		...rest
	}: { date: string; categories: BlogCategory[] } & SvelteHTMLElements['div'] = $props();
</script>

<div class={cn('text-muted-foreground flex items-center', rest.class)} {...rest}>
	<span class="me-3">
		{formatDate(new Date(date))}
	</span>
	{#each categories as category, i (i)}
		<span class="bg-muted me-2 rounded-full px-2 py-1 text-xs">
			<span class="text-muted-foreground">#</span>
			{category}
		</span>
	{/each}
</div>
