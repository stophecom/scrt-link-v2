<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Minus from '@lucide/svelte/icons/minus';
	import X from '@lucide/svelte/icons/x';

	import { appName } from '#lib/data/app.ts';
	import {
		type Comparison,
		type OverviewFact,
		scrtLinkOverview
	} from '#lib/data/comparisons/index.ts';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	type Props = { groups: { title: string; comparisons: Comparison[] }[] };
	let { groups }: Props = $props();

	const columns = [
		'End-to-end encrypted',
		'Open source',
		'Self-host',
		'Shares',
		'Longest expiry',
		'Best for'
	];

	const verdicts = {
		yes: { Icon: Check, text: 'Yes', class: 'text-success' },
		partial: { Icon: Minus, text: 'Partly', class: 'text-foreground' },
		no: { Icon: X, text: 'No', class: 'text-muted-foreground' }
	};

	const cell = 'px-3 py-3 text-left align-top';
	// Stays in place while the other columns scroll on small screens.
	const stickyCell = `${cell} sticky left-0 z-10 w-32 min-w-32 border-r border-border md:w-40`;
</script>

{#snippet fact({ verdict, text }: OverviewFact)}
	{@const { Icon, text: defaultText, class: iconClass } = verdicts[verdict]}
	<span class="flex gap-1.5">
		<Icon class="mt-0.5 h-4 w-4 shrink-0 {iconClass}" aria-hidden="true" />
		<span>{text ?? defaultText}</span>
	</span>
{/snippet}

{#snippet cells(overview: typeof scrtLinkOverview)}
	<td class={cell}>{@render fact(overview.encrypted)}</td>
	<td class={cell}>{@render fact(overview.openSource)}</td>
	<td class={cell}>{@render fact(overview.selfHost)}</td>
	<td class={cell}>{overview.shares}</td>
	<td class={cell}>{overview.maxExpiry}</td>
	<td class={cell}>{overview.bestFor}</td>
{/snippet}

<!-- Focusable, so keyboard users can scroll it sideways. `isolate` keeps the sticky column below the site header. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div
	class="border-border bg-card focus-visible:outline-ring isolate overflow-x-auto rounded border focus-visible:outline-2"
	role="region"
	aria-label="Comparison of all services"
	tabindex="0"
>
	<table class="w-full min-w-[900px] border-separate border-spacing-0 text-sm">
		<caption class="sr-only">
			{appName} and its alternatives, compared by encryption, licence, hosting, content and expiry
		</caption>
		<thead>
			<tr class="[&>th]:border-border [&>th]:border-b">
				<th scope="col" class="{stickyCell} bg-card font-semibold">Service</th>
				{#each columns as column (column)}
					<th scope="col" class="{cell} font-semibold">{column}</th>
				{/each}
			</tr>
		</thead>
		<tbody>
			<tr class="bg-muted font-medium">
				<th scope="row" class="{stickyCell} bg-muted text-primary font-bold">{appName}</th>
				{@render cells(scrtLinkOverview)}
			</tr>
		</tbody>
		{#each groups as group (group.title)}
			<tbody>
				<tr>
					<th
						scope="rowgroup"
						colspan={columns.length + 1}
						class="border-border text-muted-foreground border-y px-3 pt-5 pb-2 text-left font-medium"
					>
						<span class="sticky left-3">{group.title}</span>
					</th>
				</tr>
				{#each group.comparisons as { slug, name, overview } (slug)}
					<tr class="[&:not(:last-child)>*]:border-border [&:not(:last-child)>*]:border-b">
						<th scope="row" class="{stickyCell} bg-card font-semibold">
							<a
								class="hover:text-primary underline underline-offset-4"
								href={localizeHref(`/alternatives/${slug}`)}
							>
								{name}
							</a>
							{#if overview.status}
								<span class="text-muted-foreground block text-xs font-normal">
									{overview.status}
								</span>
							{/if}
						</th>
						{@render cells(overview)}
					</tr>
				{/each}
			</tbody>
		{/each}
	</table>
</div>
