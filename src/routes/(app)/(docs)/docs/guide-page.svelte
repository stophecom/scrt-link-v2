<script lang="ts">
	// Renders a guide loaded by the route's `load` (see #lib/docs/guides.ts).
	import DocsArticle from '#lib/components/docs/docs-article.svelte';
	import type { Guide } from '#lib/docs/guides.ts';
	import { guideMarkdownHref } from '#lib/docs/guides.ts';

	let { guide }: { guide: Guide } = $props();
</script>

<DocsArticle
	title={guide.metadata.title}
	description={guide.metadata.description}
	headings={guide.metadata.headings}
	markdownHref={guideMarkdownHref(guide.slug)}
>
	<guide.component />
</DocsArticle>
