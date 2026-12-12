<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { SvelteHTMLElements } from 'svelte/elements';

	import { cn } from '#lib/client/utils.ts';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import { Container } from '#lib/components/ui/container/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';

	import { emailSupport } from '../../data/app';
	import AnimatedLogo from '../blocks/animated-logo.svelte';
	import PageLead from '../blocks/page-lead.svelte';
	import PageTitle from '../blocks/page-title.svelte';
	import PageWrapper from '../blocks/page-wrapper.svelte';

	type Props = {
		title: string;
		lead?: string | Snippet;
		/** Render a string lead as HTML. Turn off for text that may carry user input. */
		leadAsHtml?: boolean;
		metaTitle?: string;
		metaDescription?: string;
		metaKeywords?: string;
		markNotTranslated?: boolean;
		children: Snippet;
		wide?: boolean;
	};

	let {
		title,
		lead,
		leadAsHtml = true,
		metaTitle,
		metaDescription = m.elegant_muddy_wren_value(),
		metaKeywords = m.wise_honest_otter_jump(),
		markNotTranslated,
		children,
		wide,
		...rest
	}: Props & SvelteHTMLElements['div'] = $props();

	// Animate the logo flame while the home link is hovered or focused.
	let logoActive = $state(false);
</script>

<PageWrapper
	metaTitle={metaTitle || title}
	{metaDescription}
	{metaKeywords}
	englishOnly={markNotTranslated}
	{...rest}
	class={cn('pb-16', rest.class)}
>
	<Container variant={wide ? 'wide' : 'default'}>
		<div>
			<a
				class="inline-flex"
				href={localizeHref('/')}
				onmouseenter={() => (logoActive = true)}
				onmouseleave={() => (logoActive = false)}
				onfocus={() => (logoActive = true)}
				onblur={() => (logoActive = false)}
			>
				<AnimatedLogo class="h-28 w-28 md:h-32 md:w-32" active={logoActive} sparkScale={2} />
				<span class="sr-only">{m.red_trite_turkey_flip()}</span>
			</a>
		</div>

		<PageTitle {title} />

		{#if lead}
			<PageLead {lead} renderAsHtml={leadAsHtml} />
		{/if}

		{#if markNotTranslated && getLocale() !== 'en'}
			<Alert class="mb-5" title={m.heroic_acidic_jurgen_dash()} variant="info">
				<div>
					{m.grassy_due_crab_cook()}
				</div>
				<a href="mailto:{emailSupport}">{emailSupport}</a>
			</Alert>
		{/if}
	</Container>
	{@render children?.()}
</PageWrapper>
