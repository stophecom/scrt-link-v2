<!--
	Columns over time, one per bucket: a single measure, or up to three stacked (e.g.
	sent and failed emails). A quiet baseline and top line, the axis maximum, first
	and last bucket labels, and a tooltip per bucket. Small multiples of this chart
	keep every measure on its own axis.
-->
<script lang="ts">
	import { type Bucket, bucketLabel, bucketTitle, niceMax } from '#lib/admin/period.ts';

	import { formatCompact, formatCount } from './format';

	/** `tone` defaults by position: the main measure, then a problem (failed), then muted. */
	type Tone = 'primary' | 'destructive' | 'muted';
	type Series = { label: string; tone?: Tone };
	type Point = { at: string; values: number[] };

	let {
		title,
		total,
		totalLabel = 'in period',
		series = [{ label: title }],
		points,
		bucket,
		height = 112
	}: {
		title: string;
		/** The headline number; defaults to the sum of every point. */
		total?: number;
		totalLabel?: string;
		/** Stacked bottom to top; the first is the main measure. */
		series?: Series[];
		points: Point[];
		bucket: Bucket;
		height?: number;
	} = $props();

	// Red only where a series is a problem (failed emails), never for a neutral split.
	const TONES: Tone[] = ['primary', 'destructive', 'muted'];
	const FILL: Record<Tone, string> = {
		primary: 'fill-primary',
		destructive: 'fill-destructive',
		muted: 'fill-muted-foreground/50'
	};
	const SWATCH: Record<Tone, string> = {
		primary: 'bg-primary',
		destructive: 'bg-destructive',
		muted: 'bg-muted-foreground/50'
	};
	const toneOf = (index: number) => series[index]?.tone ?? TONES[index] ?? 'muted';

	let width = $state(0);
	let hover: number | null = $state(null);

	const sums = $derived(points.map((point) => point.values.reduce((sum, value) => sum + value, 0)));
	const shownTotal = $derived(total ?? sums.reduce((sum, value) => sum + value, 0));
	const top = $derived(niceMax(Math.max(0, ...sums)));
	const gap = $derived(points.length > 60 ? 1 : 2);
	const barWidth = $derived(
		points.length
			? Math.min(36, Math.max(1, (width - gap * (points.length - 1)) / points.length))
			: 0
	);
	const slot = $derived(points.length ? width / points.length : 0);

	const bars = $derived(
		points.map((point, index) => {
			const x = index * slot + (slot - barWidth) / 2;
			let base = height;
			const segments = point.values.map((value, seriesIndex) => {
				const h = value === 0 ? 0 : Math.max(2, (value / top) * height);
				base -= h;
				return { seriesIndex, y: base, h };
			});
			return { x, segments, point, sum: sums[index] };
		})
	);

	/** A column segment; the topmost one of a bar gets rounded corners. */
	function column(x: number, y: number, h: number, w: number, rounded: boolean) {
		const r = rounded ? Math.min(3, w / 2, h) : 0;
		return `M${x},${y + h}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${y + h}Z`;
	}

	function onMove(event: PointerEvent) {
		const rect = (event.currentTarget as SVGElement).getBoundingClientRect();
		const index = Math.floor(((event.clientX - rect.left) / rect.width) * points.length);
		hover = index >= 0 && index < points.length ? index : null;
	}

	const tip = $derived(hover === null ? null : bars[hover]);
	const first = $derived(points[0]);
	const last = $derived(points.at(-1));
</script>

<figure class="m-0 min-w-0">
	<figcaption class="mb-3 grid grid-cols-[1fr_auto] items-baseline gap-x-2">
		<span class="font-semibold">{title}</span>
		<span class="row-span-2 self-end text-2xl font-bold tabular-nums">
			{formatCount(shownTotal)}
		</span>
		<span class="text-muted-foreground text-sm">{totalLabel}</span>
	</figcaption>

	{#if series.length > 1}
		<ul class="text-muted-foreground mb-2 flex flex-wrap gap-3 text-xs">
			{#each series as item, index (item.label)}
				<li class="flex items-center gap-1">
					<span class="inline-block h-2 w-2 rounded-sm {SWATCH[toneOf(index)]}"></span>{item.label}
				</li>
			{/each}
		</ul>
	{/if}

	<div class="relative" style:height="{height}px" bind:clientWidth={width}>
		<span
			class="bg-card text-muted-foreground absolute -top-2.5 right-0 pl-1 text-xs tabular-nums"
			aria-hidden="true"
		>
			{formatCompact(top)}
		</span>
		{#if width > 0}
			<svg
				{width}
				{height}
				viewBox="0 0 {width} {height}"
				class="block touch-pan-y overflow-visible"
				role="img"
				aria-label="{title}: {formatCount(shownTotal)} {totalLabel}"
				onpointermove={onMove}
				onpointerleave={() => (hover = null)}
			>
				<line class="stroke-border" stroke-dasharray="2 3" x1="0" x2={width} y1="0.5" y2="0.5" />
				{#each bars as bar, index (bar.point.at)}
					{@const visible = bar.segments.filter((segment) => segment.h > 0)}
					{#each visible as segment, segmentIndex (segment.seriesIndex)}
						<path
							class="{FILL[toneOf(segment.seriesIndex)]} transition-opacity {hover !== null &&
							hover !== index
								? 'opacity-50'
								: ''}"
							d={column(bar.x, segment.y, segment.h, barWidth, segmentIndex === visible.length - 1)}
						/>
					{/each}
				{/each}
				<line
					class="stroke-muted-foreground"
					x1="0"
					x2={width}
					y1={height - 0.5}
					y2={height - 0.5}
				/>
			</svg>
		{/if}
		{#if tip}
			<div
				class="bg-foreground text-background pointer-events-none absolute bottom-[calc(100%+6px)] z-10 grid -translate-x-1/2 rounded px-2.5 py-1.5 text-sm whitespace-nowrap shadow"
				style:left="{Math.min(Math.max(tip.x + barWidth / 2, 70), width - 70)}px"
				role="presentation"
			>
				{#if series.length > 1}
					{#each series as item, index (item.label)}
						<span><strong>{formatCount(tip.point.values[index] ?? 0)}</strong> {item.label}</span>
					{/each}
				{:else}
					<strong>{formatCount(tip.sum)}</strong>
				{/if}
				<span class="opacity-75">{bucketTitle(tip.point.at, bucket)}</span>
			</div>
		{/if}
	</div>

	{#if first && last}
		<div class="text-muted-foreground mt-1 flex justify-between text-xs" aria-hidden="true">
			<span>{bucketLabel(first.at, bucket)}</span>
			<span>{bucketLabel(last.at, bucket)}</span>
		</div>
	{/if}
</figure>
