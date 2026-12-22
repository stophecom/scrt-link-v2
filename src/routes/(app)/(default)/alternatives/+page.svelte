<script lang="ts">
	import Signpost from '#lib/assets/images/signpost.svg?component';
	import ComparisonCard from '#lib/components/blocks/comparison-card.svelte';
	import ComparisonOverviewTable from '#lib/components/blocks/comparison-overview-table.svelte';
	import Page from '#lib/components/page/default-page.svelte';
	import Accordion from '#lib/components/ui/accordion/accordion-complete.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import Markdown from '#lib/components/ui/markdown/markdown.svelte';
	import { Section } from '#lib/components/ui/section/index.ts';
	import { appName } from '#lib/data/app.ts';
	import { criteria, faq, gaps, routes } from '#lib/data/comparisons/guide.ts';
	import {
		type ComparisonCategory,
		getComparison,
		getComparisons,
		getComparisonsByCategory
	} from '#lib/data/comparisons/index.ts';
	import { formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	const categories: { key: ComparisonCategory; title: string }[] = [
		{ key: 'secret-sharing', title: m.alternatives_category_secret_sharing() },
		{ key: 'file-transfer', title: m.alternatives_category_file_transfer() },
		{ key: 'secure-email', title: m.alternatives_category_secure_email() }
	];

	const groups = categories
		.map(({ key, title }) => ({ title, comparisons: getComparisonsByCategory(key) }))
		.filter(({ comparisons }) => comparisons.length);

	// The oldest check, so the date holds for every row (ISO dates sort as text).
	const [verifiedSince] = getComparisons()
		.map(({ lastVerified }) => lastVerified)
		.sort();
</script>

<Page
	title="One-time secret sharing tools, compared"
	lead="How {appName} and {getComparisons()
		.length} alternatives handle your passwords, credentials and files: who can read them, what you can send, and what each tool is best for."
	metaTitle="One-Time Secret Sharing Tools Compared: {appName} & Alternatives"
	metaDescription="Compare scrt.link with OneTimeSecret, Password Pusher, Password.link, PrivateBin, Yopass, WeTransfer and more: encryption, open source, file sharing and expiry in one table."
	metaKeywords="secret sharing comparison, one-time secret tools, onetimesecret alternative, password pusher alternative, privnote alternative, wetransfer alternative"
	markNotTranslated
	wide
	class="pb-0"
>
	<Container variant="wide">
		<ComparisonOverviewTable comparisons={groups.flatMap(({ comparisons }) => comparisons)} />
		<p class="text-muted-foreground pt-4 text-sm text-pretty">
			We make {appName}, so read this with that in mind. Every fact was checked on or after {formatDate(
				new Date(verifiedSince)
			)}. Found a mistake?
			<a class="underline" href={localizeHref('/contact')}>Let us know</a> and we'll fix it.
		</p>
		<!-- Stands on the top edge of the next section. -->
		<Signpost aria-hidden="true" class="mt-12 h-auto w-full md:mt-16" />
	</Container>

	<Section wide variant="card" title="Which one fits?">
		<dl class="divide-border divide-y">
			{#each routes as route (route.need)}
				<div class="grid gap-2 py-5 first:pt-0 last:pb-0 md:grid-cols-2 md:gap-8">
					<dt class="text-lg font-semibold text-pretty">{route.need}</dt>
					<dd>
						<p class="text-pretty">{route.advice}</p>
						<ul class="flex flex-wrap gap-x-4 gap-y-1 pt-2">
							{#if route.scrtLink}
								<li>
									<a class="text-primary font-medium underline" href={localizeHref('/')}>
										{appName}
									</a>
								</li>
							{/if}
							{#each route.slugs as slug (slug)}
								{@const comparison = getComparison(slug)}
								{#if comparison}
									<li>
										<a
											class="hover:text-primary font-medium underline"
											href={localizeHref(`/alternatives/${slug}`)}
										>
											{comparison.name}
										</a>
									</li>
								{/if}
							{/each}
						</ul>
					</dd>
				</div>
			{/each}
		</dl>
	</Section>

	<Section wide title="Every service in detail">
		<div class="grid gap-12">
			{#each groups as group (group.title)}
				<div>
					<h3 class="font-display mb-4 text-2xl font-bold">{group.title}</h3>
					<ul class="grid gap-4 md:grid-cols-2">
						{#each group.comparisons as comparison (comparison.slug)}
							<li><ComparisonCard {comparison} /></li>
						{/each}
					</ul>
				</div>
			{/each}
		</div>
	</Section>

	<Section wide variant="card" title="How we compare">
		<div class="grid gap-8 md:grid-cols-2">
			{#each criteria as criterion (criterion.title)}
				<div>
					<h3 class="mb-2 text-lg font-semibold">{criterion.title}</h3>
					<p class="text-pretty">{criterion.body}</p>
				</div>
			{/each}
		</div>
	</Section>

	<Section wide title="Where {appName} falls short">
		<ul class="grid gap-x-8 gap-y-4 md:grid-cols-2">
			{#each gaps as gap (gap)}
				<li class="text-pretty"><Markdown markdown={gap} /></li>
			{/each}
		</ul>
	</Section>

	<Section wide variant="card" title="Frequently asked questions">
		<Accordion items={faq} jsonLd />
	</Section>

	<Section
		wide
		title="Try it with a real secret"
		lead="Create an encrypted one-time link in your browser. You don't need an account."
	>
		<div class="flex flex-wrap gap-2">
			<Button size="lg" href={localizeHref('/')}>Share a secret</Button>
			<Button variant="ghost" size="lg" href={localizeHref('/business')}>For business</Button>
		</div>
	</Section>
</Page>
