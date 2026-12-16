<script lang="ts">
	// A resource of the API reference: its object and lifecycle, with an endpoint list beside
	// it, then one section per operation. Data from the OpenAPI spec (+page.server.ts).
	import ApiMethodBadge from '#lib/components/docs/api-method-badge.svelte';
	import ApiOperation from '#lib/components/docs/api-operation.svelte';
	import ApiPath from '#lib/components/docs/api-path.svelte';
	import DocsArticle from '#lib/components/docs/docs-article.svelte';
	import DocsSplit from '#lib/components/docs/docs-split.svelte';

	let { data } = $props();
	const reference = $derived(data.reference);
</script>

<DocsArticle
	title={reference.title}
	description={reference.lead}
	markdownHref="/docs/api/{reference.slug}.md"
	wide
>
	<DocsSplit code={endpoints}>
		<!-- Rendered on the server from our own OpenAPI spec, not from user input. -->
		<!-- eslint-disable-next-line svelte/no-at-html-tags -->
		<div class="docs-prose prose max-w-none">{@html reference.descriptionHtml}</div>
	</DocsSplit>

	{#each reference.operations as operation (operation.id)}
		<ApiOperation {operation} />
	{/each}
</DocsArticle>

{#snippet endpoints()}
	<nav class="docs-code docs-api-endpoints mt-0" aria-label="Endpoints">
		<div class="docs-code-bar"><span class="docs-code-title">Endpoints</span></div>
		<ul>
			{#each reference.operations as operation (operation.id)}
				<li>
					<a href="#{operation.id}">
						<ApiMethodBadge method={operation.method} class="w-14 justify-center" />
						<ApiPath path={operation.path} class="truncate" />
					</a>
				</li>
			{/each}
		</ul>
	</nav>
{/snippet}
