<script lang="ts" module>
	import type { Snippet } from 'svelte';

	export type DocsField = {
		name: string;
		/** e.g. `string`, `integer`, `"text" | "redirect"`. */
		type: string;
		required?: boolean;
		/** Plain text, or a snippet for rich content (links, code, rendered Markdown). */
		description?: string | Snippet;
		/**
		 * Trusted HTML rendered on the server (the API reference's Markdown descriptions);
		 * used when there is no `description`.
		 */
		descriptionHtml?: string;
		/** Default value, shown as code. */
		default?: string;
		/** Fields of an object or array element, behind a "Show child fields" toggle. */
		children?: DocsField[];
		/** Show the children without a click (e.g. the only field of a response). */
		open?: boolean;
	};
</script>

<script lang="ts">
	// A list of parameters or response fields: name, type, required flag, description.
	// Stacked rows rather than a table, so long descriptions and nested fields stay readable
	// in a narrow column. Nested fields fold into a <details>, so no script is needed.
	import { cn } from '#lib/client/utils.ts';

	import Self from './param-table.svelte';

	type Props = {
		fields: DocsField[];
		/** Heading above the list, e.g. "Body parameters". */
		title?: string;
		class?: string;
		/** Set by nested lists. */
		nested?: boolean;
	};
	let { fields, title, class: className, nested = false }: Props = $props();
</script>

<div class={cn(!nested && 'my-6', className)}>
	{#if title}
		<h4 class="text-foreground mb-2 text-sm font-semibold">{title}</h4>
	{/if}
	<dl
		class={cn(
			'divide-border border-border divide-y border-t',
			nested && 'border-border mt-3 ml-1 border-l pl-4'
		)}
	>
		{#each fields as field (field.name)}
			<div class="py-3">
				<dt class="flex flex-wrap items-baseline gap-x-2 gap-y-1">
					<code class="text-foreground font-mono text-[0.8125rem] font-semibold">{field.name}</code>
					<span class="text-muted-foreground font-mono text-xs">{field.type}</span>
					{#if field.required}
						<span class="text-accent text-xs font-medium">required</span>
					{/if}
					{#if field.default !== undefined}
						<span class="text-muted-foreground text-xs">
							Default: <code class="font-mono">{field.default}</code>
						</span>
					{/if}
				</dt>
				{#if field.description}
					<dd class="text-muted-foreground mt-1 text-sm leading-relaxed">
						{#if typeof field.description === 'string'}
							{field.description}
						{:else}
							{@render field.description()}
						{/if}
					</dd>
				{:else if field.descriptionHtml}
					<!-- Server-rendered from our own OpenAPI spec, not user input. -->
					<!-- eslint-disable-next-line svelte/no-at-html-tags -->
					<dd class="docs-param-description">{@html field.descriptionHtml}</dd>
				{/if}
				{#if field.children?.length}
					<dd>
						<details class="docs-param-children" open={field.open}>
							<summary>
								<span class="docs-when-closed">
									Show {field.children.length === 1
										? 'child field'
										: `${field.children.length} child fields`}
								</span>
								<span class="docs-when-open">Hide child fields</span>
							</summary>
							<Self fields={field.children} nested />
						</details>
					</dd>
				{/if}
			</div>
		{/each}
	</dl>
</div>
