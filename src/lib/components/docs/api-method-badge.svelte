<script lang="ts">
	// The HTTP method of an API operation as a colored badge. Colors live in docs.css
	// (`.docs-api-method`), so they can change with the surface (page or code panel).
	import { cn } from '#lib/client/utils.ts';
	import type { HttpMethod } from '#lib/data/docs-nav.ts';

	type Props = { method: HttpMethod; class?: string };
	let { method, class: className }: Props = $props();
</script>

<span class={cn('docs-api-method', className)} data-method={method}>{method}</span>
