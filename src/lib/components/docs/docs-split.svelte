<script lang="ts">
	// Two-column layout for reference pages: prose on the left, a code panel on the right
	// that stays in view while the prose scrolls (from the xl breakpoint; stacked below).
	// Use one per operation or section. The docs layout leaves width to the page, so put
	// DocsSplit directly in the page, not inside a narrow article.
	import type { Snippet } from 'svelte';

	import { cn } from '#lib/client/utils.ts';

	type Props = {
		/** The prose column. */
		children: Snippet;
		/** The code column (CodeBlock, response examples). */
		code?: Snippet;
		id?: string;
		class?: string;
	};
	let { children, code, id, class: className }: Props = $props();
</script>

<section
	{id}
	class={cn(
		'grid scroll-mt-24 gap-x-12 gap-y-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]',
		className
	)}
>
	<div class="min-w-0">{@render children()}</div>
	{#if code}
		<div class="min-w-0">
			<div class="xl:sticky xl:top-[calc(var(--docs-topbar-height)+1.5rem)]">{@render code()}</div>
		</div>
	{/if}
</section>
