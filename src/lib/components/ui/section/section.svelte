<script lang="ts">
	import { type Icon as IconType } from '@lucide/svelte';
	import type { Snippet } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';

	import { cn } from '#lib/client/utils.ts';
	import { Container } from '#lib/components/ui/container/index.ts';

	import { sectionVariants, type Variant } from './index.js';

	type Props = {
		variant?: Variant;
		Icon?: typeof IconType;
		title?: string;
		lead?: string;
		wide?: boolean;
		children: Snippet;
	};

	let {
		variant = 'default',
		Icon,
		title,
		lead,
		wide,
		children,
		...rest
	}: Props & SvelteHTMLElements['section'] = $props();
</script>

<section {...rest} class={cn(sectionVariants({ variant }), rest.class)}>
	<Container variant={wide ? 'wide' : 'default'}>
		{#if Icon}
			<div class="mb-4">
				<Icon class="h-16 w-16" strokeWidth="1.4px" />
			</div>
		{/if}

		{#if title || lead}
			<!-- Header: balanced headline, lead capped at a readable measure (~65ch). -->
			<header class="mb-10 md:mb-14">
				{#if title}
					<h2
						class="font-display text-3xl leading-tight font-bold tracking-tight text-balance md:text-4xl"
					>
						{title}
					</h2>
				{/if}
				{#if lead}
					<p class="mt-4 max-w-3xl text-lg leading-relaxed text-pretty md:text-xl">{lead}</p>
				{/if}
			</header>
		{/if}
		{@render children?.()}
	</Container>
</section>
