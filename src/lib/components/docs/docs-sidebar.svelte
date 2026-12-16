<script lang="ts">
	// Left navigation of the docs, from #lib/data/docs-nav.ts. Nested items (API operations)
	// are listed while their page is open.
	import { cn } from '#lib/client/utils.ts';
	import { type DocsNavSection, isActiveDocsHref } from '#lib/data/docs-nav.ts';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = {
		nav: DocsNavSection[];
		/** The current path, without locale. */
		pathname: string;
		class?: string;
	};
	let { nav, pathname, class: className }: Props = $props();

	const methodColors: Record<string, string> = {
		GET: 'text-success',
		POST: 'text-info',
		PUT: 'text-info',
		PATCH: 'text-info',
		DELETE: 'text-destructive'
	};
</script>

<nav aria-label="Documentation" class={cn('text-sm', className)}>
	{#each nav as section (section.title)}
		<div class="mb-7">
			<p class="text-foreground mb-2 px-3 text-[0.8125rem] font-semibold">{section.title}</p>
			<ul class="space-y-px">
				{#each section.items as item (item.href)}
					{@const active = isActiveDocsHref(pathname, item.href)}
					<li>
						<a
							href={localizeHref(item.href)}
							aria-current={active ? 'page' : undefined}
							class={cn(
								'relative flex items-center gap-2 rounded-md px-3 py-1.5 transition-colors',
								active
									? 'bg-muted text-foreground font-medium before:bg-accent before:absolute before:top-1.5 before:bottom-1.5 before:left-0 before:w-0.5 before:rounded-full'
									: 'text-muted-foreground hover:text-foreground hover:bg-muted/60'
							)}
						>
							{#if item.method}
								<span
									class={cn(
										'w-10 shrink-0 font-mono text-[0.625rem] font-semibold',
										methodColors[item.method]
									)}
								>
									{item.method}
								</span>
							{/if}
							{item.title}
						</a>
						{#if item.items?.length && active}
							<ul class="border-border my-1 ml-4 space-y-px border-l pl-2">
								{#each item.items as child (child.href)}
									<li>
										<a
											href={localizeHref(child.href)}
											class="text-muted-foreground hover:text-foreground flex items-center gap-2 rounded-md px-2 py-1 text-[0.8125rem] transition-colors"
										>
											{#if child.method}
												<span
													class={cn(
														'w-10 shrink-0 font-mono text-[0.625rem] font-semibold',
														methodColors[child.method]
													)}
												>
													{child.method}
												</span>
											{/if}
											<span class="truncate">{child.title}</span>
										</a>
									</li>
								{/each}
							</ul>
						{/if}
					</li>
				{/each}
			</ul>
		</div>
	{/each}
</nav>
