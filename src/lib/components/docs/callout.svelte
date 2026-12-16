<script lang="ts">
	// A highlighted note in a docs page. Same markup as `> [!NOTE]` blocks in the guides.
	import type { Snippet } from 'svelte';

	import { cn } from '#lib/client/utils.ts';

	type Props = {
		variant?: 'note' | 'tip' | 'warning' | 'danger';
		/** Defaults to the variant's name ("Note", "Warning", …). */
		title?: string;
		class?: string;
		children: Snippet;
	};
	let { variant = 'note', title, class: className, children }: Props = $props();

	const defaultTitles = { note: 'Note', tip: 'Tip', warning: 'Warning', danger: 'Danger' };
</script>

<div class={cn('docs-callout', className)} data-variant={variant}>
	<p class="docs-callout-title">{title ?? defaultTitles[variant]}</p>
	{@render children()}
</div>
