<script lang="ts">
	// An endpoint path with its `{parameters}` set off, e.g. /api/v1/secrets/{id}.
	import { cn } from '#lib/client/utils.ts';

	type Props = { path: string; class?: string };
	let { path, class: className }: Props = $props();

	const segments = $derived(path.split(/(\{[^}]+\})/).filter(Boolean));
</script>

<code class={cn('docs-api-path', className)}>
	{#each segments as segment, index (index)}{#if segment.startsWith('{')}<span
				class="docs-api-path-param"
			>
				{segment}
			</span>{:else}{segment}{/if}{/each}
</code>
