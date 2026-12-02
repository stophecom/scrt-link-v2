<script lang="ts">
	import type { SvelteHTMLElements } from 'svelte/elements';

	type Props = {
		text: string;
		/** Total reveal time in ms. */
		duration?: number;
		/** Wait this long before scrambling starts, e.g. while a container fades in. */
		delay?: number;
	} & SvelteHTMLElements['div'];

	let { text, duration = 900, delay = 0, class: className = '', ...rest }: Props = $props();

	// Same alphabet and timing rules as svelte-typewriter's `scramble` mode (used on the
	// file revelation screen), so both effects look identical.
	const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	const rng = (min: number, max: number) => Math.floor(Math.random() * (max - min) + min);
	/** Random letters swapped per tick. Keep low so most of the link stays readable. */
	const SWAPS_PER_TICK = 1;

	let display = $state('');
	let active = $state(false);

	$effect(() => {
		const value = text;
		if (!value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			active = false;
			return;
		}

		active = true;
		const start = performance.now();
		let timer: ReturnType<typeof setTimeout> | undefined;

		// Start from the real text; random letters get scrambled and each locks back in
		// after its own timeout between duration/3 and the end.
		const letters = value.split('');
		const lockAt = letters.map(() => rng(duration / 3, duration - 100));
		display = value;

		// Timers, not requestAnimationFrame: rAF pauses in hidden tabs and would leave the
		// link scrambled until the tab is shown again.
		const frame = () => {
			const elapsed = performance.now() - start - delay;
			if (elapsed >= duration) {
				display = value;
				active = false;
				return;
			}
			if (elapsed > 0) {
				for (let n = 0; n < SWAPS_PER_TICK; n++) {
					const i = rng(0, letters.length);
					if (elapsed >= lockAt[i] || value[i] === ' ') letters[i] = value[i];
					else letters[i] = ALPHABET[rng(0, ALPHABET.length)];
				}
				display = letters.join('');
			}
			timer = setTimeout(frame, 16);
		};
		timer = setTimeout(frame, 16);

		return () => clearTimeout(timer);
	});
</script>

<!--
	The real text always stays in the DOM (copy, tests and screen readers read it).
	While animating it is transparent and the scramble is painted by ::after, which is not
	part of textContent and is marked silent for assistive tech.
-->
<div {...rest} class="scramble-reveal {className}" class:active data-scramble={display}>
	{text}
</div>

<style>
	.scramble-reveal {
		position: relative;
	}
	.scramble-reveal.active {
		color: transparent;
	}
	.scramble-reveal.active::after {
		content: attr(data-scramble);
		content: attr(data-scramble) / '';
		position: absolute;
		inset: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: pre;
		color: var(--color-foreground);
		pointer-events: none;
	}
</style>
