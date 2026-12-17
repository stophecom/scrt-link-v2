<script lang="ts">
	// A docs page with one reading column: section label, title, lead, "Copy as Markdown",
	// the content, previous/next links, and an "On this page" column on wide screens.
	// Sets the page's <title>, description and English-only canonical.
	// Reference pages that need a code column use DocsSplit inside `children`, with `wide`.
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ArrowRight from '@lucide/svelte/icons/arrow-right';
	import type { Snippet } from 'svelte';

	import { cn } from '#lib/client/utils.ts';
	import Head from '#lib/components/blocks/head.svelte';
	import { findDocsNavItem, getAdjacentDocs } from '#lib/data/docs-nav.ts';
	import { deLocalizeHref, localizeHref } from '#lib/paraglide/runtime.js';
	import { page } from '$app/state';

	import CopyMarkdownButton from './copy-markdown-button.svelte';
	import DocsToc from './docs-toc.svelte';

	type Props = {
		title: string;
		/** One sentence: the lead under the title and the meta description. */
		description: string;
		/** The page's Markdown twin, e.g. `/docs/quickstart.md`; shows "Copy as Markdown". */
		markdownHref?: string;
		/** h2/h3 for "On this page" (guides get them from remarkDocs). */
		headings?: { depth: number; text: string; id: string }[];
		/** Full width for DocsSplit sections; no "On this page" column. */
		wide?: boolean;
		children: Snippet;
	};
	let { title, description, markdownHref, headings = [], wide = false, children }: Props = $props();

	const pathname = $derived(deLocalizeHref(page.url.pathname));
	const section = $derived(findDocsNavItem(pathname)?.section.title);
	const adjacent = $derived(getAdjacentDocs(pathname));
</script>

<Head title="{title} | Docs" metaDescription={description} englishOnly />

<div
	class={cn(
		'mx-auto w-full px-5 pt-10 pb-20 sm:px-8 lg:pt-12',
		wide ? 'max-w-[90rem]' : 'max-w-[68rem] xl:grid xl:grid-cols-[minmax(0,46rem)_13rem] xl:gap-16'
	)}
>
	<article class="min-w-0">
		<header class={cn('mb-8', wide && 'max-w-3xl')}>
			{#if section}
				<p class="text-muted-foreground mb-2 text-sm font-medium">{section}</p>
			{/if}
			<h1 class="text-foreground text-3xl font-semibold tracking-tight text-balance sm:text-4xl">
				{title}
			</h1>
			<p class="text-muted-foreground mt-3 text-lg leading-relaxed text-pretty">{description}</p>
			{#if markdownHref}
				<CopyMarkdownButton class="mt-5" href={localizeHref(markdownHref)} />
			{/if}
		</header>

		<div class={cn(!wide && 'docs-prose prose max-w-none')}>
			{@render children()}
		</div>

		{#if adjacent.previous || adjacent.next}
			<nav
				aria-label="Previous and next page"
				class={cn(
					'border-border mt-16 grid gap-4 border-t pt-8 sm:grid-cols-2',
					wide && 'max-w-3xl'
				)}
			>
				{#if adjacent.previous}
					<a
						href={localizeHref(adjacent.previous.href)}
						class="border-border hover:border-foreground/40 group rounded-lg border p-4 transition-colors"
					>
						<span class="text-muted-foreground flex items-center gap-1 text-xs">
							<ArrowLeft class="h-3.5 w-3.5" />Previous
						</span>
						<span class="text-foreground mt-1 block font-medium">{adjacent.previous.title}</span>
					</a>
				{:else}
					<span></span>
				{/if}
				{#if adjacent.next}
					<a
						href={localizeHref(adjacent.next.href)}
						class="border-border hover:border-foreground/40 group rounded-lg border p-4 text-right transition-colors"
					>
						<span class="text-muted-foreground flex items-center justify-end gap-1 text-xs">
							Next<ArrowRight class="h-3.5 w-3.5" />
						</span>
						<span class="text-foreground mt-1 block font-medium">{adjacent.next.title}</span>
					</a>
				{/if}
			</nav>
		{/if}
	</article>

	{#if !wide}
		<aside class="hidden xl:block">
			<DocsToc
				{headings}
				class="sticky top-[calc(var(--docs-topbar-height)+2.5rem)] max-h-[calc(100vh-var(--docs-topbar-height)-4rem)] overflow-y-auto"
			/>
		</aside>
	{/if}
</div>
