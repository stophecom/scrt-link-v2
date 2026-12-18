<script lang="ts" module>
	import type { LucideIcon } from '@lucide/svelte';

	export type UseCaseItem = { icon: LucideIcon; title: string; description: string };
</script>

<script lang="ts">
	// The layout every /use-cases/* landing page shares. Sections alternate between the card
	// (white) and the page background, and the page always ends with the contact section.

	import { ArrowRight, Sparkles } from '@lucide/svelte';

	import ContactCta from '#lib/components/blocks/contact-cta.svelte';
	import FaqSection from '#lib/components/blocks/faq-section.svelte';
	import FeatureCard from '#lib/components/blocks/feature-card.svelte';
	import Hero from '#lib/components/blocks/hero.svelte';
	import IntegrationSection from '#lib/components/blocks/integration-section.svelte';
	import PageWrapper from '#lib/components/blocks/page-wrapper.svelte';
	import SetupDemo from '#lib/components/blocks/setup-demo/setup-demo.svelte';
	import WhiteLabelDemo from '#lib/components/blocks/white-label-demo/white-label-demo.svelte';
	import IntersectionObserver from '#lib/components/helpers/intersection-observer.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Section } from '#lib/components/ui/section/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = {
		title: string;
		lead?: string;
		metaTitle?: string;
		metaDescription?: string;
		metaKeywords?: string;
		/** Where secrets leak today: the problem the page opens with. */
		problems: { title: string; lead?: string; items: UseCaseItem[] };
		/** The three steps of sharing a secret, in this audience's words. */
		workflow: { title: string; lead?: string; steps: UseCaseItem[] };
		features: { title: string; items: UseCaseItem[] };
		/** The closing sign-up call to action. */
		closing: { title: string; lead?: string };
	};

	let {
		title,
		lead,
		metaTitle,
		metaDescription,
		metaKeywords,
		problems,
		workflow,
		features,
		closing
	}: Props = $props();

	const signupHref = localizeHref('/signup');
	const pricingHref = localizeHref('/pricing') + '?tab=business';
</script>

{#snippet ctaButtons()}
	<div class="flex flex-col gap-2 sm:flex-row">
		<Button size="lg" href={signupHref}>
			<Sparkles class="me-2 h-4 w-4" />
			{m.use_case_cta_signup()}
		</Button>
		<Button size="lg" variant="outline" href={pricingHref}>
			{m.use_case_cta_pricing()}
			<ArrowRight class="ms-2 h-4 w-4" />
		</Button>
	</div>
{/snippet}

{#snippet cta()}
	{@render ctaButtons()}
	<p class="text-muted-foreground mt-3 text-sm">{m.use_case_cta_note()}</p>
{/snippet}

<PageWrapper metaTitle={metaTitle || title} {metaDescription} {metaKeywords}>
	<Hero
		{title}
		{lead}
		class="grid-rows-[min-content_auto_min-content] pt-12 sm:grid-cols-[55%_1fr] lg:grid-cols-[58%_1fr]"
		{cta}
	>
		<WhiteLabelDemo class="mx-auto mb-8 max-w-[460px] sm:mb-0" />
	</Hero>

	<Section wide variant="card" title={problems.title} lead={problems.lead}>
		<IntersectionObserver top={-50} once={true}>
			{#snippet children(intersecting)}
				<div class="grid gap-6 md:grid-cols-2">
					{#each problems.items as item, i (item.title)}
						<div
							style="transition-delay: {i * 80}ms;"
							class="flex transition-all {intersecting
								? 'translate-y-0 scale-100 opacity-100 duration-700'
								: 'translate-y-10 scale-95 opacity-0'}"
						>
							<FeatureCard Icon={item.icon} title={item.title} description={item.description} />
						</div>
					{/each}
				</div>
			{/snippet}
		</IntersectionObserver>
	</Section>

	<Section wide title={workflow.title} lead={workflow.lead}>
		<ol class="grid gap-4 md:grid-cols-3">
			{#each workflow.steps as step, i (step.title)}
				<li class="bg-card border-border rounded-lg border p-6">
					<div class="mb-4 flex items-center justify-between">
						<div class="bg-muted inline-flex rounded p-2">
							<step.icon class="h-5 w-5" />
						</div>
						<span
							class="text-muted-foreground font-display text-sm font-medium tracking-wider"
							aria-hidden="true"
						>
							{String(i + 1).padStart(2, '0')}
						</span>
					</div>
					<h3 class="mb-2 text-xl font-semibold">{step.title}</h3>
					<p class="text-muted-foreground text-pretty">{step.description}</p>
				</li>
			{/each}
		</ol>
	</Section>

	<Section wide variant="card" title={features.title}>
		<div class="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
			{#each features.items as feat (feat.title)}
				<FeatureCard Icon={feat.icon} title={feat.title} description={feat.description} />
			{/each}
		</div>
	</Section>

	<Section wide title={m.business_setup_title()} lead={m.business_setup_lead()}>
		<SetupDemo />
		<div class="mt-10">
			{@render ctaButtons()}
		</div>
	</Section>

	<IntegrationSection variant="card" />

	<Section wide title={closing.title} lead={closing.lead}>
		{@render cta()}
	</Section>

	<FaqSection variant="card" />

	<ContactCta variant="default" />
</PageWrapper>
