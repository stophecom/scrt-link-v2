<!--
	A ranked or ordered list as horizontal bars: label and value, the bar beneath. The
	value is always written out, so the bar is a reading aid and never the only carrier
	of the number.
-->
<script lang="ts">
	import { formatCount } from './format';

	let {
		items,
		empty = 'No data in this period.',
		share = false,
		max,
		unit = ''
	}: {
		items: { label: string; value: number; note?: string }[];
		empty?: string;
		/** Also show each value as a share of the first one (funnels) or of the total. */
		share?: 'first' | 'total' | false;
		/** Fixed scale, e.g. 100 for percentages; defaults to the largest value. */
		max?: number;
		/** Written after each value, e.g. "%". */
		unit?: string;
	} = $props();

	const scale = $derived(max ?? Math.max(1, ...items.map((item) => item.value)));
	const base = $derived(
		share === 'first' ? (items[0]?.value ?? 0) : items.reduce((sum, item) => sum + item.value, 0)
	);
	const percent = (value: number) => (base ? Math.round((value / base) * 100) : 0);
</script>

{#if items.length === 0 || items.every((item) => item.value === 0)}
	<p class="text-muted-foreground text-sm">{empty}</p>
{:else}
	<ul class="grid gap-2.5 text-sm">
		{#each items as item (item.label)}
			<!-- Label and number on one line, the bar under them at full width: it stays
			     readable in a narrow card. -->
			<li class="grid grid-cols-[1fr_auto] items-baseline gap-x-3 gap-y-1" title={item.note}>
				<span class="truncate">{item.label}</span>
				<span class="font-semibold tabular-nums">
					{formatCount(item.value)}{unit}
					{#if share}
						<span class="text-muted-foreground ml-1 font-normal">({percent(item.value)}%)</span>
					{/if}
				</span>
				<span class="bg-muted col-span-2 h-1.5 overflow-hidden rounded-full" aria-hidden="true">
					<span
						class="bg-primary block h-full min-w-0.5 rounded-full"
						style:width="{(item.value / scale) * 100}%"
					></span>
				</span>
			</li>
		{/each}
	</ul>
{/if}
