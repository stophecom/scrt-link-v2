// Pure timing helpers. Every visual in the demo is derived from a single time `t` (seconds),
// so pausing, seeking via chapters and looping are deterministic.

export const DURATION = 30;
/** Closing frame with three branded phones; playback stops here. */
export const FINAL_FRAME = 29.2;

export type ChapterId = 'write' | 'share' | 'setup' | 'brands';
export const chapters: { id: ChapterId; start: number }[] = [
	{ id: 'write', start: 0 },
	{ id: 'share', start: 8 },
	{ id: 'setup', start: 12 },
	{ id: 'brands', start: 19.6 }
];

export const clamp = (v: number, min = 0, max = 1) => Math.min(max, Math.max(min, v));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
/** 0 → 1 progress of `t` between `start` and `end`. */
export const prog = (t: number, start: number, end: number) => clamp((t - start) / (end - start));
export const easeInOut = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
export const easeOut = (x: number) => 1 - Math.pow(1 - x, 3);
/** Rises from 0 to 1 over [a, b], holds, then falls back to 0 over [c, d]. */
export const window4 = (t: number, a: number, b: number, c: number, d: number) =>
	Math.min(easeInOut(prog(t, a, b)), 1 - easeInOut(prog(t, c, d)));

export const typed = (text: string, t: number, start: number, end: number) =>
	text.slice(0, Math.round(prog(t, start, end) * text.length));

/**
 * Typing with a variable pace: [time, fraction of text] keyframes, linear in between.
 * Used to slow down typing while the camera is zoomed in.
 */
export const typedPaced = (text: string, t: number, keys: [number, number][]) => {
	let fraction = 0;
	if (t >= keys[keys.length - 1][0]) fraction = keys[keys.length - 1][1];
	else {
		for (let i = 0; i < keys.length - 1; i++) {
			const [t0, f0] = keys[i];
			const [t1, f1] = keys[i + 1];
			if (t >= t0 && t < t1) {
				fraction = lerp(f0, f1, (t - t0) / (t1 - t0));
				break;
			}
		}
	}
	return text.slice(0, Math.round(fraction * text.length));
};

const SCRAMBLE = 'ABCDEFGHJKMNPQRSTVWXYZ0123456789#$%&*';
/** "Decrypting" effect: characters settle left to right as k goes 0 → 1. */
export const scramble = (text: string, k: number, seed = 0) => {
	if (k >= 1) return text;
	const settled = Math.floor(text.length * k);
	let out = text.slice(0, settled);
	for (let i = settled; i < text.length; i++) {
		const ch = text[i];
		out += ch === ' ' ? ' ' : SCRAMBLE[(i * 7 + seed) % SCRAMBLE.length];
	}
	return out;
};
