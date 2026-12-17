<script lang="ts">
	// Overview of the API reference: base URL, authentication and conventions (the spec's
	// description), the resources with their endpoints, and the OpenAPI document.
	import Download from '@lucide/svelte/icons/download';

	import ApiMethodBadge from '#lib/components/docs/api-method-badge.svelte';
	import ApiPath from '#lib/components/docs/api-path.svelte';
	import CodeBlock from '#lib/components/docs/code-block.svelte';
	import DocsArticle from '#lib/components/docs/docs-article.svelte';
	import DocsSplit from '#lib/components/docs/docs-split.svelte';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	let { data } = $props();
	const reference = $derived(data.reference);

	const guides = [
		{ title: 'Authentication', href: '/docs/authentication', text: 'API keys and scopes.' },
		{ title: 'Errors', href: '/docs/errors', text: 'Error format and codes.' },
		{ title: 'Limits', href: '/docs/limits', text: 'Rate limits and sizes.' },
		{
			title: 'End-to-end encryption',
			href: '/docs/encryption',
			text: 'The format, for your own client.'
		}
	];
</script>

<DocsArticle
	title={reference.title}
	description={reference.description}
	markdownHref="/docs/api.md"
	wide
>
	<DocsSplit code={intro}>
		<div class="docs-prose prose max-w-none">
			<!-- Rendered on the server from our own OpenAPI spec, not from user input. -->
			<!-- eslint-disable-next-line svelte/no-at-html-tags -->
			{@html reference.descriptionHtml}
		</div>
	</DocsSplit>

	<section class="docs-api-operation" aria-labelledby="resources">
		<h2 id="resources" class="docs-api-heading">Resources</h2>
		<div class="mt-6 grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
			{#each reference.resources as resource (resource.slug)}
				<div class="border-border rounded-lg border p-5">
					<a
						href={localizeHref(`/docs/api/${resource.slug}`)}
						class="text-foreground font-semibold hover:underline"
					>
						{resource.title}
					</a>
					<p class="text-muted-foreground mt-1 text-sm leading-relaxed">{resource.lead}</p>
					<ul class="mt-4 space-y-1.5">
						{#each resource.operations as operation (operation.id)}
							<li>
								<a
									href={localizeHref(`/docs/api/${resource.slug}#${operation.id}`)}
									title={operation.summary}
									class="hover:bg-muted -mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1 text-sm"
								>
									<ApiMethodBadge method={operation.method} class="w-14 justify-center" />
									<ApiPath path={operation.path} class="truncate text-[0.8125rem]" />
								</a>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
		</div>
	</section>

	<section class="docs-api-operation" aria-labelledby="guides">
		<h2 id="guides" class="docs-api-heading">Guides</h2>
		<ul class="mt-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
			{#each guides as guide (guide.href)}
				<li>
					<a
						href={localizeHref(guide.href)}
						class="border-border hover:border-foreground/40 block h-full rounded-lg border p-4 transition-colors"
					>
						<span class="text-foreground font-medium">{guide.title}</span>
						<span class="text-muted-foreground mt-1 block text-sm">{guide.text}</span>
					</a>
				</li>
			{/each}
		</ul>
	</section>
</DocsArticle>

{#snippet intro()}
	<div class="docs-api-code">
		<CodeBlock
			class="mt-0"
			tabs={[{ label: 'Base URL', lang: 'plaintext', code: reference.baseUrl }]}
		/>
		<CodeBlock tabs={[reference.authSample]} />
		<div class="border-border rounded-lg border p-4">
			<p class="text-foreground text-sm font-medium">OpenAPI 3.1 specification</p>
			<p class="text-muted-foreground mt-1 text-sm">
				The whole API in one file: import it into Postman, Insomnia or a code generator.
			</p>
			<!-- A JSON endpoint, not a page: no client-side routing. -->
			<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
			<a
				href={reference.openApiPath}
				download="scrt-link-openapi.json"
				class="text-foreground border-border hover:bg-muted mt-3 inline-flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm font-medium transition-colors"
			>
				<Download class="h-4 w-4" />openapi.json
			</a>
		</div>
	</div>
{/snippet}
