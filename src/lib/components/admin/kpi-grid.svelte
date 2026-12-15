<!--
	Headline numbers as tiles, each with its change against the previous period
	("+12%", "new", "same") when there is one to compare with.
-->
<script lang="ts">
	import ArrowDownRight from '@lucide/svelte/icons/arrow-down-right';
	import ArrowUpRight from '@lucide/svelte/icons/arrow-up-right';
	import Minus from '@lucide/svelte/icons/minus';

	import { formatCount } from './format';

	type Kpi = {
		key: string;
		label: string;
		hint?: string;
		value: number;
		previous?: number | null;
		change?: number | null;
		href?: string;
	};

	let { items, previousLabel = 'before' }: { items: Kpi[]; previousLabel?: string } = $props();
</script>

<ul class="grid grid-cols-2 gap-3 md:grid-cols-4" data-testid="admin-kpis">
	{#each items as item (item.key)}
		<li
			class="border-border bg-card relative grid content-start gap-1 rounded border p-4 shadow-sm"
			title={item.hint}
		>
			<span class="text-muted-foreground truncate text-sm font-medium">
				{#if item.href}
					<a href={item.href} class="after:absolute after:inset-0 hover:underline">{item.label}</a>
				{:else}
					{item.label}
				{/if}
			</span>
			<span class="text-3xl font-bold tracking-tight tabular-nums">{formatCount(item.value)}</span>
			{#if item.previous !== undefined && item.previous !== null}
				{@const change = item.change ?? null}
				<span
					class="flex items-center gap-1 text-sm {change !== null && change > 0
						? 'text-success'
						: change !== null && change < 0
							? 'text-destructive'
							: 'text-muted-foreground'}"
				>
					{#if change === null}
						<ArrowUpRight class="h-4 w-4" aria-hidden="true" />new
					{:else if change > 0}
						<ArrowUpRight class="h-4 w-4" aria-hidden="true" />+{change}%
					{:else if change < 0}
						<ArrowDownRight class="h-4 w-4" aria-hidden="true" />{change}%
					{:else}
						<Minus class="h-4 w-4" aria-hidden="true" />same
					{/if}
					<span class="text-muted-foreground">{previousLabel} {formatCount(item.previous)}</span>
				</span>
			{/if}
		</li>
	{/each}
</ul>
