<script lang="ts">
	import { Pause, Play, RotateCcw } from '@lucide/svelte';
	import { onMount } from 'svelte';

	import { cn } from '#lib/client/utils.ts';
	import { m } from '#lib/paraglide/messages.js';

	import { brandVariants, defaultBrand, type DemoBrand, northwind, setupSwatches } from './brands';
	import DemoCursor from './demo-cursor.svelte';
	import DemoPhone from './demo-phone.svelte';
	import DemoScreen from './demo-screen.svelte';
	import SetupPanel from './setup-panel.svelte';
	import {
		type ChapterId,
		chapters,
		clamp,
		DURATION,
		easeInOut,
		easeOut,
		FINAL_FRAME,
		lerp,
		prog,
		scramble,
		typed,
		typedPaced,
		window4
	} from './timeline';

	type Props = {
		class?: string;
		/** Show play/pause and chapter navigation. Hide for small decorative placements. */
		controls?: boolean;
		/** Freeze on this moment (seconds) instead of playing, e.g. the closing frame. */
		frame?: number;
		/** Show the closing tagline. */
		tagline?: boolean;
	};
	let { class: className = '', controls = true, frame, tagline = true }: Props = $props();

	// Logical stage size. Everything inside is laid out in these units and scaled to fit.
	const W = 600;
	const H = 750;
	const ZOOM = 6;
	const POSTER_TIME = 27.8; // Frame shown when motion is reduced.
	const END_TIME = FINAL_FRAME; // Plays once and holds the final frame (no auto replay).

	// --- Playback -------------------------------------------------------------------------
	let t = $state(0);
	let playing = $state(true);
	let inView = $state(true);
	let pageVisible = $state(true);
	let reducedMotion = $state(false);
	let scale = $state(0);

	let wrapEl: HTMLDivElement | undefined = $state();
	let stageEl: HTMLDivElement | undefined = $state();

	// Elements the cursor and camera aim at.
	let caretEl: HTMLElement | null = $state(null);
	let createEl: HTMLElement | null = $state(null);
	let copyEl: HTMLElement | null = $state(null);
	let destroyEl: HTMLElement | null = $state(null);
	let domainEl: HTMLElement | null = $state(null);
	let dropEl: HTMLElement | null = $state(null);
	let swatchEl: HTMLElement | null = $state(null);
	let darkEl: HTMLElement | null = $state(null);
	let titleEl: HTMLElement | null = $state(null);
	let publishEl: HTMLElement | null = $state(null);

	type Point = { x: number; y: number };
	const fixedPoints: Record<string, Point> = {
		offBottom: { x: 470, y: 880 },
		chipStart: { x: 40, y: 720 }
	};
	let pts: Record<string, Point> = $state({});
	let focus: Point = $state({ x: 150, y: 330 });

	onMount(() => {
		const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
		const applyMotion = () => {
			if (frame !== undefined) {
				playing = false;
				t = frame;
				return;
			}
			reducedMotion = motionQuery.matches;
			if (reducedMotion) {
				playing = false;
				t = POSTER_TIME;
			}
		};
		applyMotion();
		motionQuery.addEventListener('change', applyMotion);

		const onVisibility = () => (pageVisible = document.visibilityState === 'visible');
		document.addEventListener('visibilitychange', onVisibility);

		const resize = new ResizeObserver(([entry]) => (scale = entry.contentRect.width / W));
		if (wrapEl) resize.observe(wrapEl);

		const io = new IntersectionObserver(([entry]) => (inView = entry.isIntersecting), {
			threshold: 0.15
		});
		if (wrapEl) io.observe(wrapEl);

		let raf = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			if (playing && inView && pageVisible) {
				t = Math.min(t + dt, END_TIME);
				if (t >= END_TIME) playing = false;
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

	// Follow `frame` when the parent drives it (e.g. a scroll-triggered fan-out).
	$effect(() => {
		if (frame !== undefined) t = frame;
	});

	/** Reads target positions in logical stage coordinates (undoing scale and camera). */
	function measure() {
		if (!stageEl || !scale) return;
		const sr = stageEl.getBoundingClientRect();
		const center = (el: HTMLElement | null): Point | undefined => {
			if (!el || !el.isConnected) return;
			const r = el.getBoundingClientRect();
			const x = (r.left + r.width / 2 - sr.left) / scale;
			const y = (r.top + r.height / 2 - sr.top) / scale;
			// Invert the camera transform that is currently rendered.
			return {
				x: (x - camera.fx - camera.k * (CX - camera.fx)) / camera.z + camera.fx,
				y: (y - camera.fy - camera.k * (CY - camera.fy)) / camera.z + camera.fy
			};
		};
		const next: Record<string, Point> = {};
		const targets = { create: createEl, copy: copyEl, destroy: destroyEl, domain: domainEl };
		const panelTargets = {
			drop: dropEl,
			swatch: swatchEl,
			dark: darkEl,
			title: titleEl,
			publish: publishEl
		};
		for (const [key, el] of Object.entries({ ...targets, ...panelTargets })) {
			const p = center(el);
			if (p) next[key] = p;
		}
		pts = next;

		const caret = center(caretEl);
		if (caret) {
			const target = { x: caret.x, y: caret.y };
			// Ease the camera toward the caret instead of jumping with every keystroke.
			const k = zoom > 1.05 ? 0.12 : 1;
			focus = { x: lerp(focus.x, target.x, k), y: lerp(focus.y, target.y, k) };
		}
	}

	const point = (key: string): Point => pts[key] ?? fixedPoints[key] ?? { x: W / 2, y: H / 2 };

	// --- Scene: write & share -------------------------------------------------------------
	const secret = $derived(m.business_demo_secret_text());
	const typedSecret = $derived(
		typedPaced(secret, t, [
			[0.6, 0],
			[2.0, 0.4],
			[3.6, 0.6],
			[4.6, 1]
		])
	);
	const zoom = $derived(1 + (ZOOM - 1) * window4(t, 1.2, 2.0, 3.6, 4.4));
	const pixelGrid = $derived(clamp((zoom - 2.5) / (ZOOM - 2.5)));

	const CX = W / 2;
	const CY = 300;
	const camera = $derived({ z: zoom, k: (zoom - 1) / (ZOOM - 1), fx: focus.x, fy: focus.y });
	// Let shadows breathe past the stage edge, but clip tightly once the camera zooms in.
	const stageClip = $derived.by(() => {
		const open = 1 - clamp(camera.k * 6);
		return `inset(${-40 * open}px ${-40 * open}px ${-60 * open}px ${-40 * open}px round 12px)`;
	});
	const cameraTransform = $derived(
		`translate(${camera.k * (CX - camera.fx)}px, ${camera.k * (CY - camera.fy)}px) ` +
			`translate(${camera.fx}px, ${camera.fy}px) scale(${camera.z}) translate(${-camera.fx}px, ${-camera.fy}px)`
	);

	const press = (at: number) => t >= at && t < at + 0.2;

	const mainView = $derived<'compose' | 'link' | 'reveal'>(
		t < 6.6 ? 'compose' : t < 8.4 ? 'link' : t < 12 ? 'reveal' : 'compose'
	);
	const screenDip = $derived(window4(t, 8.1, 8.35, 8.45, 8.7));

	// --- Scene: setup ---------------------------------------------------------------------
	const setupK = $derived(window4(t, 12.0, 12.9, 19.0, 19.6));
	const setup = $derived.by(() => {
		const domain = t < 12.9 ? '' : typed(northwind.domain, t, 13.0, 14.1);
		const verify: 'idle' | 'checking' | 'ok' = t < 14.1 ? 'idle' : t < 14.6 ? 'checking' : 'ok';
		const title = t < 17.7 ? '' : typed(northwind.title ?? '', t, 17.7, 18.5);
		return {
			domain,
			verify,
			logoDropped: t >= 15.6,
			swatch: t >= 16.4 ? setupSwatches.length - 1 : 0,
			dark: t >= 17.1,
			title,
			published: t >= 19.0,
			focus: (t >= 12.9 && t < 14.3 ? 'domain' : t >= 17.6 && t < 18.6 ? 'title' : null) as
				| 'domain'
				| 'title'
				| null
		};
	});

	/** The brand the phone shows while it is being configured. */
	const setupBrand = $derived.by((): DemoBrand => {
		const picked = setup.swatch === setupSwatches.length - 1;
		return {
			...defaultBrand,
			id: 'setup',
			domain: setup.verify === 'ok' ? northwind.domain : defaultBrand.domain,
			logo: setup.logoDropped ? northwind.logo : '',
			dark: setup.dark,
			colors: {
				background: setup.dark ? northwind.colors.background : defaultBrand.colors.background,
				foreground: setup.dark ? northwind.colors.foreground : defaultBrand.colors.foreground,
				primary: picked ? northwind.colors.primary : defaultBrand.colors.primary,
				primaryForeground: picked ? northwind.colors.primaryForeground : '#ffffff'
			},
			title: setup.title || undefined,
			lead: setup.title ? northwind.lead : undefined
		};
	});

	// --- Scene: brands --------------------------------------------------------------------
	const SWAPS = [20.8, 22.0, 23.2, 24.4, 25.6];
	const SWAP_DURATION = 0.8;
	const brandIndex = $derived(SWAPS.filter((s) => t >= s).length);
	const swapping = $derived.by(() => {
		const s = SWAPS.find((s) => t >= s && t < s + SWAP_DURATION);
		return s === undefined
			? null
			: { k: easeInOut(prog(t, s, s + SWAP_DURATION)), index: SWAPS.indexOf(s) + 1 };
	});
	const finale = $derived(window4(t, 26.6, 27.4, 29.3, 29.9));

	// --- Which screen is on the phone ----------------------------------------------------
	const phoneBrand = $derived(
		t < 12
			? defaultBrand
			: t < 19.6
				? setupBrand
				: brandVariants[swapping ? swapping.index - 1 : brandIndex]
	);

	// --- Cursor ---------------------------------------------------------------------------
	const waypoints: [number, string][] = [
		[4.6, 'offBottom'],
		[5.5, 'create'],
		[6.9, 'create'],
		[7.45, 'copy'],
		[9.6, 'offBottom'],
		[10.5, 'destroy'],
		[12.9, 'domain'],
		[14.6, 'domain'],
		[14.8, 'chipStart'],
		[15.6, 'drop'],
		[15.85, 'drop'],
		[16.3, 'swatch'],
		[16.6, 'swatch'],
		[17.0, 'dark'],
		[17.2, 'dark'],
		[17.5, 'title'],
		[18.6, 'title'],
		[18.9, 'publish']
	];
	const visibleWindows: [number, number][] = [
		[4.6, 8.1],
		[9.6, 11.3],
		[12.9, 19.3]
	];
	const taps = [5.7, 7.55, 10.65, 13.0, 16.35, 17.05, 17.55, 18.95];

	const cursor = $derived.by(() => {
		let x = W / 2;
		let y = H;
		const first = waypoints[0];
		const lastWp = waypoints[waypoints.length - 1];
		if (t <= first[0]) ({ x, y } = point(first[1]));
		else if (t >= lastWp[0]) ({ x, y } = point(lastWp[1]));
		else {
			for (let i = 0; i < waypoints.length - 1; i++) {
				const [t0, a] = waypoints[i];
				const [t1, b] = waypoints[i + 1];
				if (t >= t0 && t < t1) {
					const pa = point(a);
					const pb = point(b);
					// Jump between scenes rather than gliding across them.
					const k =
						t1 - t0 > 1.2
							? t > t1 - 0.8
								? easeInOut(prog(t, t1 - 0.8, t1))
								: 0
							: easeInOut(prog(t, t0, t1));
					x = lerp(pa.x, pb.x, k);
					y = lerp(pa.y, pb.y, k);
					break;
				}
			}
		}
		const opacity = Math.max(
			...visibleWindows.map(([a, b]) => Math.min(prog(t, a, a + 0.25), 1 - prog(t, b - 0.25, b)))
		);
		const tapAt = taps.find((at) => t >= at && t < at + 0.4);
		const tap = tapAt === undefined ? 0 : prog(t, tapAt, tapAt + 0.4);
		return { x, y, opacity: zoom > 1.05 ? 0 : opacity, tap };
	});
	const chipVisible = $derived(t >= 14.8 && t < 15.65);

	// --- Global fades and phone placement ---------------------------------------------------
	const stageOpacity = $derived(Math.min(easeOut(prog(t, 0, 0.5)), 1 - prog(t, 29.6, DURATION)));
	const phoneTransform = $derived.by(() => {
		const baseScale = 0.96;
		const x = 110 * setupK;
		const s = lerp(baseScale, 0.84, setupK) * lerp(1, 0.62, finale);
		const y = lerp(0, -40, finale);
		return `translate(${x}px, ${y}px) scale(${s})`;
	});

	const sidePhones = ['kumo', 'kelp'].map((id) => brandVariants.find((b) => b.id === id)!);

	// --- Chapters -------------------------------------------------------------------------
	const chapterLabels: Record<ChapterId, () => string> = {
		write: m.business_demo_chapter_write,
		share: m.business_demo_chapter_share,
		setup: m.business_demo_chapter_setup,
		brands: m.business_demo_chapter_brands
	};
	const chapterState = $derived(
		chapters.map((c, i) => {
			const end = chapters[i + 1]?.start ?? END_TIME;
			return {
				...c,
				progress: prog(t, c.start, end),
				active: t >= c.start && (t < end || i === chapters.length - 1)
			};
		})
	);

	const ended = $derived(t >= END_TIME);

	function togglePlay() {
		if (ended) seek(0);
		else playing = !playing;
	}

	function seek(start: number) {
		t = start;
		focus = { x: 150, y: 330 };
		if (!reducedMotion) playing = true;
	}
</script>

<figure class={cn('white-label-demo w-full', className)}>
	<div class="sr-only">{m.business_demo_description()}</div>

	<div class="wrap" bind:this={wrapEl}>
		<!-- Purely visual; described by the text above. -->
		<div
			class="stage"
			aria-hidden="true"
			bind:this={stageEl}
			style="transform:scale({scale}); opacity:{scale ? stageOpacity : 0}; clip-path:{stageClip}"
		>
			<div class="camera" style="transform:{cameraTransform}">
				{#if finale > 0}
					{#each sidePhones as brand, i (brand.id)}
						<DemoPhone
							style="left:{(W - 360) / 2}px; top:{(H - 740) /
								2}px; opacity:{finale}; transform:translate({(i === 0 ? -1 : 1) *
								165 *
								finale}px, {-20 + 20 * (1 - finale)}px) rotate({(i === 0 ? -8 : 8) *
								finale}deg) scale({0.52})"
						>
							<DemoScreen {brand} />
						</DemoPhone>
					{/each}
				{/if}

				<DemoPhone
					style="left:{(W - 360) / 2}px; top:{(H - 740) / 2}px; transform:{phoneTransform}"
				>
					<div class="layer" style="opacity:{1 - screenDip}">
						<DemoScreen
							brand={phoneBrand}
							view={t < 12 ? mainView : 'compose'}
							text={t < 6.6 ? typedSecret : ''}
							showCaret={t > 0.6 && t < 5.6}
							pressed={press(5.7)
								? 'create'
								: press(7.55)
									? 'copy'
									: press(10.65)
										? 'destroy'
										: null}
							loading={t >= 5.85 && t < 6.6}
							copied={t >= 7.65}
							revealText={scramble(secret, prog(t, 8.7, 9.6), Math.floor(t * 20))}
							burn={prog(t, 10.8, 11.6)}
							animateColors={t >= 12 && t < 19.6}
							bind:caretEl
							bind:createEl
							bind:copyEl
							bind:destroyEl
						/>
					</div>
					{#if swapping}
						<div class="layer" style="opacity:{swapping.k}">
							<DemoScreen brand={brandVariants[swapping.index]} />
						</div>
					{/if}
				</DemoPhone>

				{#if setupK > 0}
					<SetupPanel
						{...setup}
						style="left:24px; top:120px; opacity:{setupK}; transform:translateX({-40 *
							(1 - setupK)}px)"
						bind:domainEl
						bind:dropEl
						bind:swatchEl
						bind:darkEl
						bind:titleEl
						bind:publishEl
					/>
				{/if}

				{#if chipVisible}
					<div
						class="chip"
						style="transform:translate({cursor.x - 48}px, {cursor.y - 22}px) scale({1 -
							prog(t, 15.4, 15.65) * 0.4})"
					>
						<!-- eslint-disable-next-line svelte/no-at-html-tags -- static, authored SVG from brands.ts -->
						{@html northwind.logo}
					</div>
				{/if}

				<DemoCursor {...cursor} />
			</div>

			<!-- LCD subpixels, visible only at high zoom. -->
			<div class="pixels" style="opacity:{pixelGrid * 0.6}"></div>

			{#if tagline && finale > 0}
				<p
					class="tagline text-foreground"
					style="opacity:{finale}; transform:translateY({16 * (1 - finale)}px)"
				>
					{m.business_demo_tagline()}
				</p>
			{/if}
		</div>
	</div>

	{#if controls}
		<figcaption class="controls bg-background">
			<button
				type="button"
				class="play border-border hover:bg-muted"
				aria-label={playing ? m.business_demo_pause() : m.business_demo_play()}
				onclick={togglePlay}
			>
				{#if playing}<Pause class="h-4 w-4" />{:else if ended}<RotateCcw
						class="h-4 w-4"
					/>{:else}<Play class="h-4 w-4" />{/if}
			</button>
			<ol class="chapters">
				{#each chapterState as chapter (chapter.id)}
					<li>
						<button
							type="button"
							class="chapter"
							class:active={chapter.active}
							aria-current={chapter.active ? 'step' : undefined}
							onclick={() => seek(chapter.start)}
						>
							<span class="bar bg-border"
								><span class="fill bg-primary" style="transform:scaleX({chapter.progress})"
								></span></span
							>
							<span class="label">{chapterLabels[chapter.id]()}</span>
						</button>
					</li>
				{/each}
			</ol>
		</figcaption>
	{/if}
</figure>

<style>
	.wrap {
		position: relative;
		width: 100%;
		aspect-ratio: 600 / 750;
	}
	.stage {
		position: absolute;
		top: 0;
		left: 0;
		width: 600px;
		height: 750px;
		transform-origin: 0 0;
	}
	.camera {
		position: absolute;
		inset: 0;
		transform-origin: 0 0;
	}
	.layer {
		position: absolute;
		inset: 0;
	}
	.chip {
		position: absolute;
		top: 0;
		left: 0;
		z-index: 25;
		display: flex;
		align-items: center;
		width: 96px;
		height: 44px;
		padding: 7px 8px;
		border-radius: 8px;
		background: #0f1b2d;
		color: #ece3cf;
		box-shadow: 0 12px 28px -8px rgb(0 0 0 / 0.45);
	}
	.chip :global(svg) {
		width: 100%;
		height: auto;
	}
	.pixels {
		position: absolute;
		inset: 0;
		pointer-events: none;
		mix-blend-mode: multiply;
		background-image:
			linear-gradient(to bottom, transparent 0 5px, rgb(0 0 0 / 0.1) 5px 6px),
			linear-gradient(
				to right,
				rgb(250 232 232) 0 2px,
				rgb(232 250 232) 2px 4px,
				rgb(232 232 250) 4px 5.4px,
				rgb(0 0 0 / 0.1) 5.4px 6px
			);
		background-size:
			6px 6px,
			6px 6px;
	}
	.tagline {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 34px;
		text-align: center;
		font-size: 30px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.controls {
		/* Above the stage, on an opaque background: the zoomed camera overflows the stage
		   and only clip-path hides it, which axe ignores when it measures label contrast. */
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		gap: 12px;
		margin-top: 12px;
	}
	.play {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 32px;
		height: 32px;
		border-width: 1px;
		border-radius: 50%;
	}
	.chapters {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 8px;
		flex: 1;
	}
	.chapter {
		display: flex;
		flex-direction: column;
		gap: 6px;
		width: 100%;
		padding: 4px 0;
		text-align: left;
		font-size: 12px;
		opacity: 0.7;
		transition: opacity 0.2s ease;
	}
	.chapter:hover,
	.chapter.active {
		opacity: 1;
	}
	.chapter.active .label {
		font-weight: 600;
	}
	.bar {
		display: block;
		height: 3px;
		border-radius: 2px;
		overflow: hidden;
	}
	.fill {
		display: block;
		height: 100%;
		transform-origin: 0 50%;
	}
	.label {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
</style>
