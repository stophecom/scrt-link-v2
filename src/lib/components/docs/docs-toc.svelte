<script lang="ts">
	// "On this page": the page's h2 and h3 headings, for wide screens.
	import { cn } from '#lib/client/utils.ts';

	type Heading = { depth: number; text: string; id: string };
	let { headings, class: className }: { headings: Heading[]; class?: string } = $props();
</script>

{#if headings.length > 1}
	<nav aria-labelledby="docs-toc-title" class={cn('text-sm', className)}>
		<p id="docs-toc-title" class="text-foreground mb-3 text-xs font-semibold">On this page</p>
		<ul class="border-border space-y-2 border-l">
			{#each headings as heading (heading.id)}
				<li>
					<a
						href="#{heading.id}"
						class={cn(
							'text-muted-foreground hover:text-foreground -ml-px block border-l border-transparent leading-snug transition-colors hover:border-current',
							heading.depth === 3 ? 'pl-6' : 'pl-3'
						)}
					>
						{heading.text}
					</a>
				</li>
			{/each}
		</ul>
	</nav>
{/if}
