<script lang="ts">
	// Copies a docs page as Markdown (from its `.md` twin, e.g. /docs/quickstart.md), for
	// pasting into an AI assistant or an issue. Also links to the raw file.
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';

	import { cn } from '#lib/client/utils.ts';

	type Props = { href: string; class?: string };
	let { href, class: className }: Props = $props();

	let status: 'idle' | 'copied' | 'failed' = $state('idle');

	const fetchMarkdown = async () => {
		const response = await fetch(href);
		if (!response.ok) throw new Error(`${response.status}`);
		return response.text();
	};

	const copy = async () => {
		try {
			// Safari allows clipboard writes only within the click: hand it a pending item
			// rather than awaiting the fetch first.
			if (typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
				const blob = fetchMarkdown().then((text) => new Blob([text], { type: 'text/plain' }));
				await navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })]);
			} else {
				await navigator.clipboard.writeText(await fetchMarkdown());
			}
			status = 'copied';
		} catch {
			status = 'failed';
		}
		setTimeout(() => (status = 'idle'), 1600);
	};
</script>

<div
	class={cn(
		'border-border text-muted-foreground inline-flex items-stretch overflow-hidden rounded-md border text-xs font-medium',
		className
	)}
>
	<button
		type="button"
		class="hover:text-foreground hover:bg-muted focus-visible:ring-ring inline-flex items-center gap-1.5 px-2.5 py-1.5 focus-visible:ring-2 focus-visible:outline-none"
		onclick={copy}
	>
		{#if status === 'copied'}
			<Check class="h-3.5 w-3.5" />Copied
		{:else}
			<Copy class="h-3.5 w-3.5" />{status === 'failed' ? 'Copy failed' : 'Copy as Markdown'}
		{/if}
	</button>
	<a
		{href}
		class="border-border hover:text-foreground hover:bg-muted focus-visible:ring-ring border-l px-2.5 py-1.5 focus-visible:ring-2 focus-visible:outline-none"
		data-sveltekit-reload
		title="View this page as Markdown"
	>
		.md
	</a>
</div>
