<!-- Previous / next links for a paged admin list; keeps the list's other search params. -->
<script lang="ts">
	import Button from '#lib/components/ui/button/button.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let {
		page,
		pageCount,
		href
	}: {
		page: number;
		pageCount: number;
		/** The list URL showing a given page. */
		href: (page: number) => string;
	} = $props();
</script>

{#if pageCount > 1}
	<nav class="mt-4 flex items-center justify-between gap-2" aria-label={m.admin_pagination_label()}>
		<Button
			variant="outline"
			size="sm"
			href={page > 1 ? href(page - 1) : undefined}
			disabled={page <= 1}
		>
			{m.admin_pagination_previous()}
		</Button>
		<span class="text-muted-foreground text-sm">
			{m.admin_pagination_status({ page, pageCount })}
		</span>
		<Button
			variant="outline"
			size="sm"
			href={page < pageCount ? href(page + 1) : undefined}
			disabled={page >= pageCount}
		>
			{m.admin_pagination_next()}
		</Button>
	</nav>
{/if}
