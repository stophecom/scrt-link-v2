<script lang="ts">
	import type { Snippet } from 'svelte';

	import Hero from '#lib/components/blocks/hero.svelte';
	import PageWrapper from '#lib/components/blocks/page-wrapper.svelte';
	import WhiteLabelDemo from '#lib/components/blocks/white-label-demo/white-label-demo.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = {
		title: string;
		lead?: string;
		metaTitle?: string;
		metaDescription?: string;
		metaKeywords?: string;
		children: Snippet;
	};

	let { title, lead, metaTitle, metaDescription, metaKeywords, children }: Props = $props();
</script>

<PageWrapper metaTitle={metaTitle || title} {metaDescription} {metaKeywords}>
	<Hero
		{title}
		{lead}
		class="grid-rows-[min-content_auto_min-content] pt-12 sm:grid-cols-[55%_1fr] lg:grid-cols-[58%_1fr]"
	>
		{#snippet cta()}
			<Button size="lg" href={localizeHref('/pricing')}>{m.early_keen_eagle_trial()}</Button>
		{/snippet}
		<WhiteLabelDemo class="mx-auto mb-8 max-w-[460px] sm:mb-0" />
	</Hero>

	{@render children()}
</PageWrapper>
