<script lang="ts">
	// Interactive "live in 15 minutes" section on /business. Runs in the browser; SSR renders
	// the first frame. A flat desktop monitor plays the three setup steps as they look in the
	// app; three progress bars below show the time each step takes and jump between them.
	import { Pause, Play, RotateCcw } from '@lucide/svelte';
	import { onMount } from 'svelte';

	import { cn } from '#lib/client/utils.ts';
	import { m } from '#lib/paraglide/messages.js';

	import { easeOut, prog } from '../white-label-demo/timeline';
	import { DEMO_DOMAIN, northwind } from './brand';
	import BrandSite from './brand-site.svelte';
	import DemoDesktop from './demo-desktop.svelte';
	import DemoPointer from './demo-pointer.svelte';
	import SceneDomain from './scene-domain.svelte';
	import SceneEdit from './scene-edit.svelte';
	import SceneSignup from './scene-signup.svelte';
	import {
		CLICKS,
		CURSOR_VISIBLE,
		EDIT,
		END,
		SIGNUP,
		STEP_DONE_TIMES,
		STEP_TIMES,
		stepAt,
		stepProgress,
		WAYPOINTS
	} from './script';

	// Logical stage size; the monitor is laid out in these units and scaled to fit.
	const W = 1000;
	const H = 650;

	const steps = () => [
		{
			title: m.business_setup_step_signup_title(),
			description: m.business_setup_step_signup_description(),
			duration: m.business_setup_step_signup_duration()
		},
		{
			title: m.business_setup_step_domain_title(),
			description: m.business_setup_step_domain_description(),
			duration: m.business_setup_step_domain_duration()
		},
		{
			title: m.business_setup_step_publish_title(),
			description: m.business_setup_step_publish_description(),
			duration: m.business_setup_step_publish_duration()
		}
	];

	// --- Playback ---
	let t = $state(0);
	let playing = $state(false);
	let started = $state(false);
	let interacted = $state(false);
	let inView = $state(false);
	let pageVisible = $state(true);
	let reducedMotion = $state(false);
	let scale = $state(0);

	let wrapEl: HTMLDivElement | undefined = $state();
	let stageEl: HTMLDivElement | undefined = $state();

	onMount(() => {
		const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		const applyMotion = () => {
			reducedMotion = motionQuery.matches;
			if (reducedMotion) {
				playing = false;
				if (!interacted) t = END;
			}
		};
		applyMotion();
		motionQuery.addEventListener('change', applyMotion);

		const onVisibility = () => (pageVisible = document.visibilityState === 'visible');
		document.addEventListener('visibilitychange', onVisibility);

		const resize = new ResizeObserver(([entry]) => (scale = entry.contentRect.width / W));
		if (wrapEl) resize.observe(wrapEl);

		// Starts the first time most of the monitor is on screen; pauses while scrolled away.
		const io = new IntersectionObserver(
			([entry]) => {
				inView = entry.isIntersecting;
				if (inView && !started && !reducedMotion) {
					started = true;
					playing = true;
				}
			},
			{ threshold: 0.45 }
		);
		if (wrapEl) io.observe(wrapEl);

		let raf = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			if (playing && inView && pageVisible) {
				t = Math.min(t + dt, END);
				if (t >= END) playing = false;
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

	function seekStep(i: number) {
		interacted = true;
		started = true;
		if (reducedMotion) {
			t = STEP_DONE_TIMES[i];
			return;
		}
		t = STEP_TIMES[i];
		playing = true;
	}

	function togglePlay() {
		interacted = true;
		started = true;
		if (t >= END) {
			t = 0;
			playing = true;
		} else playing = !playing;
	}

	// --- Cursor targets, measured in logical stage units ---
	type Point = { x: number; y: number };
	const targets = [...new Set(WAYPOINTS.map(([, name]) => name))];
	let points: Record<string, Point> = $state({ enter: { x: W * 0.7, y: 560 } });

	function measure() {
		if (!stageEl || !scale) return;
		const sr = stageEl.getBoundingClientRect();
		const next = { ...points };
		let changed = false;
		for (const name of targets) {
			const el = stageEl.querySelector(`[data-target="${name}"]`);
			if (!el) continue; // Keep the last known spot of targets in other scenes.
			const r = el.getBoundingClientRect();
			const p = {
				x: (r.left + r.width / 2 - sr.left) / scale,
				y: (r.top + r.height / 2 - sr.top) / scale
			};
			const prev = next[name];
			if (!prev || Math.abs(prev.x - p.x) > 0.5 || Math.abs(prev.y - p.y) > 0.5) {
				next[name] = p;
				changed = true;
			}
		}
		if (changed) points = next;
	}

	const point = (name: string): Point => points[name] ?? { x: W / 2, y: H / 2 };

	const cursor = $derived.by(() => {
		let { x, y } = point(WAYPOINTS[0][1]);
		for (let i = 0; i < WAYPOINTS.length - 1; i++) {
			const [t0, a] = WAYPOINTS[i];
			const [t1, b] = WAYPOINTS[i + 1];
			if (t >= t0 && t < t1) {
				const pa = point(a);
				const pb = point(b);
				// Long gaps are waits: hold, then travel in the last moment.
				const k = t1 - t0 > 1.2 ? easeOut(prog(t, t1 - 0.6, t1)) : easeOut(prog(t, t0, t1));
				x = pa.x + (pb.x - pa.x) * k;
				y = pa.y + (pb.y - pa.y) * k;
				break;
			}
			if (i === WAYPOINTS.length - 2 && t >= t1) ({ x, y } = point(b));
		}
		const opacity = Math.max(
			...CURSOR_VISIBLE.map(([a, b]) => Math.min(prog(t, a, a + 0.2), 1 - prog(t, b - 0.2, b)))
		);
		const at = CLICKS.find((c) => t >= c && t < c + 0.4);
		return { x, y, opacity, click: at === undefined ? 0 : prog(t, at, at + 0.4) };
	});

	// --- Derived scene state ---
	const active = $derived(stepAt(t));
	const finished = $derived(t >= END);
	const sceneIn = $derived(easeOut(prog(t, STEP_TIMES[active], STEP_TIMES[active] + 0.35)));
	const live = $derived(easeOut(prog(t, EDIT.live, EDIT.live + 0.6)));
	const address = $derived(
		t >= EDIT.live
			? { host: DEMO_DOMAIN, path: '' }
			: active === 0
				? { host: 'scrt.link', path: t < SIGNUP.wizard ? '/signup' : '/account' }
				: active === 1
					? { host: 'scrt.link', path: '/account/white-label' }
					: { host: 'scrt.link', path: `/account/white-label/edit/${DEMO_DOMAIN}` }
	);
</script>

<div class="grid items-start gap-10 lg:grid-cols-[minmax(0,9fr)_minmax(0,11fr)] lg:gap-20">
	<ol class="order-2 flex flex-col gap-1 lg:order-none lg:-mt-2">
		{#each steps() as step, i (i)}
			{@const current = i === active && !finished}
			{@const progress = stepProgress(t, i)}
			<li>
				<button
					type="button"
					class="group grid w-full grid-cols-[auto_1fr] gap-x-3 py-2 text-left"
					aria-current={current ? 'step' : undefined}
					onclick={() => seekStep(i)}
				>
					<!-- Number with a ring that fills while the step plays (as in secret-how-it-works). -->
					<span class="relative grid h-9 w-9 place-items-center">
						<svg class="absolute inset-0 -rotate-90" viewBox="0 0 36 36" aria-hidden="true">
							<circle cx="18" cy="18" r="16.5" fill="none" stroke-width="2" class="stroke-border" />
							<!-- Only while playing: a round cap would otherwise show as a dot at zero length. -->
							{#if current && !reducedMotion && progress > 0}
								<circle
									cx="18"
									cy="18"
									r="16.5"
									fill="none"
									stroke-width="2"
									stroke-linecap="round"
									pathLength="1"
									stroke-dasharray="1"
									stroke-dashoffset={1 - progress}
									class="stroke-primary"
								/>
							{/if}
						</svg>
						<span
							class={cn(
								'grid h-7 w-7 place-items-center rounded-full text-sm font-bold transition-colors',
								current
									? 'bg-primary text-primary-foreground'
									: 'bg-muted text-muted-foreground group-hover:text-foreground'
							)}
						>
							{i + 1}
						</span>
					</span>
					<span>
						<span class="block leading-9 font-bold">{step.title}</span>
						<span class="text-muted-foreground block text-sm">{step.description}</span>
					</span>
				</button>
			</li>
		{/each}
	</ol>

	<figure>
		<div class="sr-only">{m.business_setup_demo_alt()}</div>

		<div class="wrap" bind:this={wrapEl}>
			<!-- Purely visual; described by the text above. -->
			<div
				class="stage"
				aria-hidden="true"
				bind:this={stageEl}
				style="transform:scale({scale}); opacity:{scale ? 1 : 0}"
			>
				<DemoDesktop host={address.host} path={address.path}>
					<div class="scene" style="opacity:{sceneIn}">
						{#if active === 0}
							<SceneSignup {t} />
						{:else if active === 1}
							<SceneDomain {t} />
						{:else}
							<SceneEdit {t} />
						{/if}
					</div>

					{#if live > 0}
						<div class="scene" style="opacity:{live}">
							<BrandSite
								logo={northwind.logo}
								dark={northwind.dark}
								colors={northwind.colors}
								title={northwind.title}
							/>
						</div>
					{/if}
				</DemoDesktop>

				<DemoPointer {...cursor} />
			</div>
		</div>

		<figcaption class="mt-6 flex items-start gap-4">
			<button
				type="button"
				class="border-border hover:bg-muted grid h-8 w-8 shrink-0 place-items-center rounded-full border transition-colors"
				aria-label={playing ? m.business_demo_pause() : m.business_demo_play()}
				onclick={togglePlay}
			>
				{#if playing}<Pause class="h-3.5 w-3.5" />{:else if finished}<RotateCcw
						class="h-3.5 w-3.5"
					/>{:else}<Play class="h-3.5 w-3.5" />{/if}
			</button>
			<ol class="grid flex-1 grid-cols-[2fr_5fr_8fr] gap-2">
				{#each steps() as step, i (i)}
					{@const current = i === active && !finished}
					<li>
						<button
							type="button"
							class="group flex w-full flex-col gap-2 pt-[14px] text-start"
							aria-label="{step.title}, {step.duration}"
							aria-current={current ? 'step' : undefined}
							onclick={() => seekStep(i)}
						>
							<span class="bg-foreground/15 block h-1 overflow-hidden rounded-full">
								<span
									class="bg-foreground block h-full origin-left"
									style="transform:scaleX({stepProgress(t, i)})"
								></span>
							</span>
							<span
								class="text-sm whitespace-nowrap tabular-nums transition-colors {current
									? 'text-foreground font-semibold'
									: 'text-muted-foreground group-hover:text-foreground'}"
							>
								{step.duration}
							</span>
						</button>
					</li>
				{/each}
			</ol>
		</figcaption>
	</figure>
</div>

<style>
	.wrap {
		position: relative;
		width: 100%;
		aspect-ratio: 1000 / 650;
	}
	.stage {
		position: absolute;
		top: 0;
		left: 0;
		width: 1000px;
		height: 650px;
		transform-origin: 0 0;
		transition: opacity 0.3s ease;
	}
	.scene {
		position: absolute;
		inset: 0;
	}
</style>
