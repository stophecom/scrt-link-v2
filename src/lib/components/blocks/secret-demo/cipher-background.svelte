<script lang="ts">
	import { onMount } from 'svelte';

	import { cn } from '#lib/client/utils.ts';

	type Props = { class?: string; animate?: boolean };
	let { class: className = '', animate = true }: Props = $props();

	const ROWS = 34;
	const COLS = 110;

	// Deterministic noise, so server and client render the same characters.
	let seed = 7;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	let rows = $state(
		Array.from({ length: ROWS }, () =>
			Array.from({ length: COLS }, () => (rand() > 0.5 ? '1' : '0')).join('')
		)
	);

	let el: HTMLDivElement | undefined = $state();

	onMount(() => {
		if (!animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
		let inView = false;
		const io = new IntersectionObserver(([entry]) => (inView = entry.isIntersecting));
		if (el) io.observe(el);

		// Flip a handful of bits now and then: alive, but quiet.
		const id = setInterval(() => {
			if (!inView || document.visibilityState !== 'visible') return;
			const next = [...rows];
			for (let i = 0; i < 24; i++) {
				const r = Math.floor(Math.random() * ROWS);
				const c = Math.floor(Math.random() * COLS);
				const row = next[r];
				next[r] = row.slice(0, c) + (row[c] === '1' ? '0' : '1') + row.slice(c + 1);
			}
			rows = next;
		}, 140);

		return () => {
			clearInterval(id);
			io.disconnect();
		};
	});
</script>

<div
	bind:this={el}
	aria-hidden="true"
	class={cn(
		'text-muted-foreground pointer-events-none overflow-hidden font-mono text-[11px] leading-[1.35] tracking-[0.18em] whitespace-pre opacity-60 select-none',
		className
	)}
	style="mask-image: radial-gradient(ellipse 50% 50% at 50% 50%, #000 35%, transparent 100%); -webkit-mask-image: radial-gradient(ellipse 50% 50% at 50% 50%, #000 35%, transparent 100%)"
>
	<div class="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
		{#each rows as row, i (i)}<div>{row}</div>{/each}
	</div>
</div>
