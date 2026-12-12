<script lang="ts">
	import type { SvelteHTMLElements } from 'svelte/elements';

	import { cn } from '#lib/client/utils.ts';

	type Props = {
		title: string;
	};

	let { title, ...rest }: Props & SvelteHTMLElements['h1'] = $props();
</script>

<h1
	{...rest}
	class={cn(
		'font-display text-primary mb-3 text-4xl leading-[1.1] font-extrabold tracking-tight text-pretty md:mb-5 md:text-6xl md:leading-[1.05]',
		rest.class
	)}
>
	{title}
</h1>
