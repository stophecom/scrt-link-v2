<script lang="ts">
	import { onMount } from 'svelte';

	import { cn } from '#lib/client/utils.ts';

	import DemoCursor from '../white-label-demo/demo-cursor.svelte';
	import DemoPhone from '../white-label-demo/demo-phone.svelte';
	import { easeInOut, lerp, prog } from '../white-label-demo/timeline';
	import { cursorTracks, type DemoType, DURATION, sceneAt } from './scenes';
	import SecretDemoScreen from './secret-demo-screen.svelte';

	type Props = {
		type: DemoType;
		/** Heading and lead of the sender's page. */
		title: string;
		lead: string;
		/** Sample secret (text and neogram). */
		secret: string;
		t?: number;
		playing?: boolean;
		reducedMotion?: boolean;
		class?: string;
	};
	let {
		type,
		title,
		lead,
		secret,
		t = $bindable(0),
		playing = $bindable(true),
		reducedMotion = $bindable(false),
		class: className = ''
	}: Props = $props();

	// Logical stage: the phone (360 × 740) plus room for its shadow.
	const W = 380;
	const H = 760;

	let inView = $state(false);
	/** Set after the first loop, so the very first frame is not faded. */
	let looped = $state(false);
	let pageVisible = $state(true);
	let scale = $state(0);
	let wrapEl: HTMLDivElement | undefined = $state();
	let stageEl: HTMLDivElement | undefined = $state();

	let createEl: HTMLElement | null = $state(null);
	let copyEl: HTMLElement | null = $state(null);
	let actionEl: HTMLElement | null = $state(null);
	let dropEl: HTMLElement | null = $state(null);

	type Point = { x: number; y: number };
	let pts: Record<string, Point> = $state({});

	onMount(() => {
		const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		const applyMotion = () => {
			reducedMotion = motionQuery.matches;
			if (reducedMotion) playing = false;
		};
		applyMotion();
		motionQuery.addEventListener('change', applyMotion);

		const onVisibility = () => (pageVisible = document.visibilityState === 'visible');
		document.addEventListener('visibilitychange', onVisibility);

		const resize = new ResizeObserver(([entry]) => (scale = entry.contentRect.width / W));
		if (wrapEl) resize.observe(wrapEl);

		const io = new IntersectionObserver(([entry]) => (inView = entry.isIntersecting), {
			threshold: 0.25
		});
		if (wrapEl) io.observe(wrapEl);

		let raf = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			if (playing && inView && pageVisible) {
				if (t + dt >= DURATION) looped = true;
				t = t + dt >= DURATION ? 0 : t + dt;
			}
			measure();
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);

		return () => {
			cancelAnimationFrame(raf);
			motionQuery.removeEventListener('change', applyMotion);
			document.removeEventListener('visibilitychange', onVisibility);
			resize.disconnect();
			io.disconnect();
		};
	});

	/** Reads cursor targets in stage coordinates. Keeps the last position of hidden targets. */
	function measure() {
		if (!stageEl || !scale) return;
		const sr = stageEl.getBoundingClientRect();
		const next = { ...pts };
		for (const [key, el] of Object.entries({
			create: createEl,
			copy: copyEl,
			action: actionEl,
			drop: dropEl
		})) {
			if (!el?.isConnected) continue;
			const r = el.getBoundingClientRect();
			next[key] = {
				x: (r.left + r.width / 2 - sr.left) / scale,
				y: (r.top + r.height / 2 - sr.top) / scale
			};
		}
		pts = next;
	}

	const point = (key: string): Point =>
		key === 'offBottom' ? { x: W * 0.75, y: H + 60 } : (pts[key] ?? { x: W / 2, y: H / 2 });

	const scene = $derived(sceneAt(type, t, secret));

	const cursor = $derived.by(() => {
		const { waypoints, visible, taps } = cursorTracks[type];
		let p = point(waypoints[0][1]);
		const lastWp = waypoints[waypoints.length - 1];
		if (t >= lastWp[0]) p = point(lastWp[1]);
		else {
			for (let i = 0; i < waypoints.length - 1; i++) {
				const [t0, a] = waypoints[i];
				const [t1, b] = waypoints[i + 1];
				if (t >= t0 && t < t1) {
					// Long gaps: wait, then glide in the last 0.8s.
					const k = t1 - t0 > 1.2 ? easeInOut(prog(t, t1 - 0.8, t1)) : easeInOut(prog(t, t0, t1));
					const pa = point(a);
					const pb = point(b);
					p = { x: lerp(pa.x, pb.x, k), y: lerp(pa.y, pb.y, k) };
					break;
				}
			}
		}
		const opacity = Math.max(
			0,
			...visible.map(([a, b]) => Math.min(prog(t, a, a + 0.25), 1 - prog(t, b - 0.25, b)))
		);
		const tapAt = taps.find((at) => t >= at && t < at + 0.4);
		return { ...p, opacity, tap: tapAt === undefined ? 0 : prog(t, tapAt, tapAt + 0.4) };
	});

	// Cut to black between loops, like the cuts between pages.
	const screenDip = $derived(
		Math.max(scene.dip, prog(t, DURATION - 0.3, DURATION), looped ? 1 - prog(t, 0, 0.3) : 0)
	);
</script>

<div class={cn('wrap', className)} bind:this={wrapEl} aria-hidden="true">
	<div class="stage" bind:this={stageEl} style="transform:scale({scale}); opacity:{scale ? 1 : 0}">
		<DemoPhone style="left:10px; top:10px">
			<div class="layer" style="opacity:{1 - screenDip}">
				<SecretDemoScreen
					{type}
					{title}
					{lead}
					{...scene}
					bind:createEl
					bind:copyEl
					bind:actionEl
					bind:dropEl
				/>
			</div>
		</DemoPhone>
		{#if !reducedMotion}
			<DemoCursor {...cursor} />
		{/if}
	</div>
</div>

<style>
	.wrap {
		position: relative;
		width: 100%;
		aspect-ratio: 380 / 760;
	}
	.stage {
		position: absolute;
		top: 0;
		left: 0;
		width: 380px;
		height: 760px;
		transform-origin: 0 0;
	}
	.layer {
		position: absolute;
		inset: 0;
	}
</style>
