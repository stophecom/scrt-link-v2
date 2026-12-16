<script lang="ts">
	// One operation of the API reference (/docs/api/<tag>): endpoint, description, scope,
	// parameters, response fields and status codes on the left; code samples and the example
	// response on the right. All HTML in `operation` was rendered on the server from the
	// OpenAPI spec (#lib/server/docs/api-reference.ts), so highlight.js and the Markdown
	// renderer stay out of the browser bundle.
	import Link from '@lucide/svelte/icons/link';

	import type { ApiOperation } from '#lib/server/docs/api-reference.ts';

	import ApiMethodBadge from './api-method-badge.svelte';
	import ApiPath from './api-path.svelte';
	import CodeBlock from './code-block.svelte';
	import DocsSplit from './docs-split.svelte';
	import ParamTable from './param-table.svelte';

	let { operation }: { operation: ApiOperation } = $props();

	const parameterGroups = $derived(
		[
			{ title: 'Path parameters', fields: operation.pathParameters },
			{ title: 'Query parameters', fields: operation.queryParameters },
			{ title: 'Headers', fields: operation.headers },
			{ title: 'Body parameters', fields: operation.body }
		].filter((group) => group.fields.length)
	);
	const errors = $derived(operation.responses.filter((response) => !/^2/.test(response.status)));
	const keyTypes = $derived(operation.keyTypes.join(' and ').replace(/^./, (c) => c.toUpperCase()));
</script>

<!-- The HTML is rendered on the server from our own OpenAPI spec, not from user input. -->
<!-- eslint-disable svelte/no-at-html-tags -->
<DocsSplit id={operation.id} class="docs-api-operation" code={codePanel}>
	<h2 class="docs-api-heading group">
		<a href="#{operation.id}">
			{operation.summary}
			<Link
				class="text-muted-foreground h-4 w-4 opacity-0 transition-opacity group-hover:opacity-100"
			/>
		</a>
	</h2>
	<p class="mt-3 flex min-w-0 items-center gap-2">
		<ApiMethodBadge method={operation.method} />
		<ApiPath path={operation.path} class="truncate" />
	</p>

	<div class="docs-prose prose mt-5 max-w-none">{@html operation.descriptionHtml}</div>

	<dl class="docs-api-meta">
		<div>
			<dt>Scope</dt>
			<dd>
				{#if operation.scope}<code>{operation.scope}</code>{:else}None{/if}
			</dd>
		</div>
		<div>
			<dt>API keys</dt>
			<dd>{keyTypes}</dd>
		</div>
		{#each operation.rateLimitsHtml as limit, index (index)}
			<div>
				<dt>Rate limit</dt>
				<dd>{@html limit}</dd>
			</div>
		{/each}
	</dl>

	{#each parameterGroups as group (group.title)}
		<ParamTable title={group.title} fields={group.fields} />
	{/each}

	{#if operation.agentHeaders.length}
		<details class="docs-api-disclosure">
			<summary>Agent headers <span>(optional, for AI agent clients)</span></summary>
			<ParamTable fields={operation.agentHeaders} class="my-0" />
		</details>
	{/if}

	{#if operation.returns}
		<h3 class="docs-api-subheading">Returns</h3>
		<div class="docs-api-returns">
			<span class="docs-api-status" data-ok>{operation.returns.status}</span>
			<div class="docs-prose prose max-w-none">{@html operation.returns.descriptionHtml}</div>
		</div>
		{#if operation.returns.fields.length}
			<ParamTable fields={operation.returns.fields} class="mt-3" />
		{/if}
	{/if}

	{#if errors.length}
		<h3 class="docs-api-subheading">Errors</h3>
		<ul class="docs-api-errors">
			{#each errors as response (response.status)}
				<li>
					{#if response.detailsHtml}
						<details>
							<summary>
								<span class="docs-api-status">{response.status}</span>
								<span>{@html response.summaryHtml}</span>
							</summary>
							<div class="docs-prose prose max-w-none">{@html response.detailsHtml}</div>
						</details>
					{:else}
						<div class="docs-api-error-row">
							<span class="docs-api-status">{response.status}</span>
							<span>{@html response.summaryHtml}</span>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
</DocsSplit>

{#snippet codePanel()}
	<div class="docs-api-code">
		{#if operation.samples.length}
			<CodeBlock tabs={operation.samples} class="mt-0" />
		{/if}
		{#if operation.responseExample}
			<CodeBlock tabs={[operation.responseExample]} class="docs-api-response" />
		{/if}
	</div>
{/snippet}
