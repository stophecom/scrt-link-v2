<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';

	import { cn } from '#lib/client/utils.ts';

	type Props = {
		children: Snippet;
	};
	let { children, ...rest }: Props & SvelteHTMLElements['h2'] = $props();
</script>

<h2 {...rest} class={cn('mt-2 mr-8 mb-2 text-2xl font-bold text-pretty', rest.class)}>
	{@render children?.()}
</h2>
