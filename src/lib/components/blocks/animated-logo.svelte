<!--
	Logo with a flame that flickers and throws sparks while `active` (or while hovered, when
	`active` is not passed). Motion eases in on start and out on stop: the flicker ramps its
	amplitude, sparks stop spawning and finish their flight. Renders the static logo on the
	server, and stays static for prefers-reduced-motion.
-->
<script lang="ts" module>
	const PLANE =
		'M140.89,222.95l72.88,115.03c16.7.95,33.01,6.52,46.88,16.31l285.53-145.57-249.12,201.63c3.43,17.32,1.63,35.2-4.91,51.34l72.18,113.91,262.25-418.91-485.69,66.26Z';
	const FLAME =
		'M56.83,526.13c-11.49-31.37,39.51-134.03,127.37-126.26-11.02-12.59-30.2-11.63-49.43-3.79,8.24-29.82,79.7-84.05,138.06-15.76-57.97-18.7-44.28,56.29-121.21,52.55,11.07,8.76,53.47,30.54,91.19-3.38,4.8,14.97-15.26,29.95-21.61,30.38,53.11,8.01,64.74-36.2,63.52-59.25,23.15,78.48-48.4,113.37-84.84,107.57-50.75-8.07-86.55-43.22-143.05,17.94Z';

	type Point = [number, number];

	// The flame path as absolute cubic segments [control1, control2, end].
	const START: Point = [56.83, 526.13];
	const SEGMENTS: [Point, Point, Point][] = [
		[
			[45.34, 494.76],
			[96.34, 392.1],
			[184.2, 399.87]
		],
		[
			[173.18, 387.28],
			[154, 388.24],
			[134.77, 396.08]
		],
		[
			[143.01, 366.26],
			[214.47, 312.03],
			[272.83, 380.32]
		],
		[
			[214.86, 361.62],
			[228.55, 436.61],
			[151.62, 432.87]
		],
		[
			[162.69, 441.63],
			[205.09, 463.41],
			[242.81, 429.49]
		],
		[
			[247.61, 444.46],
			[227.55, 459.44],
			[221.2, 459.87]
		],
		[
			[274.31, 467.88],
			[285.94, 423.67],
			[284.72, 400.62]
		],
		[
			[307.87, 479.1],
			[236.32, 513.99],
			[199.88, 508.19]
		],
		[
			[149.13, 500.12],
			[113.33, 464.97],
			[56.83, 526.13]
		]
	];
	const ANCHORS: Point[] = [START, ...SEGMENTS.map((s) => s[2])];

	const TAU = 2 * Math.PI;
	const BASE: Point = [262, 470]; // where the flame meets the plane
	const FLOW: Point = (() => {
		const l = Math.hypot(-1, 0.3);
		return [-1 / l, 0.3 / l];
	})(); // direction the flame trails
	const PERP: Point = [-FLOW[1], FLOW[0]];
	const distToBase = (p: Point) => Math.hypot(p[0] - BASE[0], p[1] - BASE[1]);
	const MAX_DIST = Math.max(...ANCHORS.map(distToBase));

	const AMPLITUDE = 9;
	const WAVE_LENGTH = 260;
	const LOOP_SECONDS = 2.5;
	const SPARKS_PER_SECOND = 3;
	const RAMP_IN_SECONDS = 0.5;
	const RAMP_OUT_SECONDS = 0.8;

	// Fixed per-anchor phases (seeded), so the flicker looks the same on every page load.
	const PHASES: number[][] = (() => {
		let seed = 7;
		const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
		return ANCHORS.map(() => [rand(), rand(), rand(), rand()]);
	})();

	// Displacement of an anchor at loop time t ∈ [0, 1): a wave travelling from the base to the
	// tips, plus jitter. Only integer harmonics of t, so the loop is seamless.
	function displace(i: number, p: Point, t: number): Point {
		const d = distToBase(p);
		const w = 0.25 + 0.75 * (d / MAX_DIST) ** 1.2;
		const [a, b, c, e] = PHASES[i];
		const wave = Math.sin(TAU * (2 * t - d / WAVE_LENGTH + a));
		const jitter = 0.55 * Math.sin(TAU * (3 * t + b)) + 0.3 * Math.sin(TAU * (5 * t + c));
		const lick = 0.6 * Math.sin(TAU * (2 * t - d / WAVE_LENGTH + e));
		const across = AMPLITUDE * w * (wave + jitter);
		const along = AMPLITUDE * w * lick;
		return [PERP[0] * across + FLOW[0] * along, PERP[1] * across + FLOW[1] * along];
	}

	const round = (n: number) => Math.round(n * 10) / 10;

	function flamePath(t: number, strength: number): string {
		const last = ANCHORS.length - 1;
		const offsets = ANCHORS.map((p, i) => displace(i === last ? 0 : i, p, t));
		// Control points move with the anchor they belong to, so the curves keep their shape.
		const at = (p: Point, i: number) =>
			`${round(p[0] + offsets[i][0] * strength)},${round(p[1] + offsets[i][1] * strength)}`;
		let d = `M${at(START, 0)}`;
		SEGMENTS.forEach(([c1, c2, end], i) => {
			d += `C${at(c1, i)} ${at(c2, i + 1)} ${at(end, i + 1)}`;
		});
		return `${d}Z`;
	}

	type Spark = {
		start: Point;
		mid: Point;
		end: Point;
		life: number;
		age: number;
		radius: number;
		endScale: number;
		peak: number;
	};

	function createSpark(sizeScale: number): Spark {
		const r = Math.random;
		const sx = 140 + r() * 140;
		const sy = 395 + r() * 70;
		const ex = sx - 80 - r() * 150;
		const ey = sy + 30 - r() * 130;
		return {
			start: [sx, sy],
			mid: [(sx + ex) / 2 + (r() - 0.5) * 30, (sy + ey) / 2 + (r() - 0.5) * 60],
			end: [ex, ey],
			life: (0.9 + r() * 1.7) * 1.25,
			age: 0,
			radius: (2 + r() * 6) * sizeScale,
			endScale: 0.15 + r() * 0.3,
			peak: 0.6 + r() * 0.4
		};
	}

	const quad = (a: number, b: number, c: number, u: number) =>
		(1 - u) * (1 - u) * a + 2 * (1 - u) * u * b + u * u * c;

	const easeInOut = (x: number) => (x < 0.5 ? 2 * x * x : 1 - (-2 * x + 2) ** 2 / 2);

	function sparkOpacity(u: number, peak: number) {
		if (u < 0.12) return (u / 0.12) * peak;
		if (u < 0.6) return (1 - (0.2 * (u - 0.12)) / 0.48) * peak;
		return ((0.8 * (1 - u)) / 0.4) * peak;
	}
</script>

<script lang="ts">
	import type { SVGAttributes } from 'svelte/elements';

	type Props = SVGAttributes<SVGSVGElement> & {
		/** Animate while true. When omitted, the logo animates while hovered. */
		active?: boolean;
		/** Spark size multiplier. Sparks are sized for a large logo; raise this for small ones. */
		sparkScale?: number;
	};

	let { active, sparkScale = 1, ...rest }: Props = $props();

	let hovered = $state(false);
	const running = $derived(active ?? hovered);

	let flameD = $state(FLAME);
	let sparks = $state.raw<{ cx: number; cy: number; r: number; opacity: number }[]>([]);

	let frame = 0;
	let lastTime = 0;
	let strength = 0; // 0 = static logo, 1 = full flicker
	let loopTime = 0;
	let spawnBudget = 0;
	let live: Spark[] = [];

	const reducedMotion = () =>
		typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

	function tick(now: number) {
		const dt = Math.min(0.05, (now - (lastTime || now)) / 1000);
		lastTime = now;

		strength = Math.max(
			0,
			Math.min(1, strength + (running ? dt / RAMP_IN_SECONDS : -dt / RAMP_OUT_SECONDS))
		);
		const s = easeInOut(strength);
		loopTime = (loopTime + dt / LOOP_SECONDS) % 1;

		spawnBudget += dt * SPARKS_PER_SECOND * s;
		while (spawnBudget >= 1) {
			spawnBudget -= 1;
			live.push(createSpark(sparkScale));
		}
		live = live.filter((p) => (p.age += dt) < p.life);

		flameD = s > 0 ? flamePath(loopTime, s) : FLAME;
		sparks = live.map((p) => {
			const u = p.age / p.life;
			const ux = 1 - (1 - u) ** 2.2; // fast start, slow drift
			return {
				cx: round(quad(p.start[0], p.mid[0], p.end[0], ux)),
				cy: round(quad(p.start[1], p.mid[1], p.end[1], u)),
				r: round(p.radius * (1 - u * (1 - p.endScale))),
				opacity: round(sparkOpacity(u, p.peak) * 100) / 100
			};
		});

		if (running || strength > 0 || live.length) {
			frame = requestAnimationFrame(tick);
		} else {
			frame = 0;
			lastTime = 0;
		}
	}

	$effect(() => {
		if (running && !frame && !reducedMotion()) frame = requestAnimationFrame(tick);
		// After `running` turns false the loop keeps going until the flame and sparks have settled.
	});

	$effect(() => () => {
		if (frame) cancelAnimationFrame(frame);
		frame = 0;
	});
</script>

<svg
	xmlns="http://www.w3.org/2000/svg"
	viewBox="0 0 680 680"
	overflow="visible"
	onmouseenter={() => (hovered = true)}
	onmouseleave={() => (hovered = false)}
	aria-hidden="true"
	{...rest}
>
	<path d={PLANE} fill="var(--color-primary)" />
	<g fill="var(--color-accent)">
		{#each sparks as spark, i (i)}
			<circle cx={spark.cx} cy={spark.cy} r={spark.r} opacity={spark.opacity} />
		{/each}
		<path d={flameD} />
	</g>
</svg>
