<script lang="ts">
	import type { SvelteHTMLElements } from 'svelte/elements';

	type Props = {
		text: string;
		/** Total reveal time in ms. */
		duration?: number;
		/** Show the cipher this long before it starts decoding, e.g. while a container fades in. */
		delay?: number;
	} & SvelteHTMLElements['div'];

	let { text, duration = 900, delay = 0, class: className = '', ...rest }: Props = $props();

	// Same alphabet as svelte-typewriter's `scramble` mode (file revelation screen).
	const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
	const rng = (min: number, max: number) => Math.floor(Math.random() * (max - min) + min);
	const randomLetter = () => ALPHABET[rng(0, ALPHABET.length)];
	/** Still-scrambled letters that flicker per tick. Low keeps the cipher calm. */
	const FLICKER_PER_TICK = 2;

	let display = $state('');
	// Start active so the first paint never shows the plain text before the cipher.
	let active = $state(true);

	$effect(() => {
		const value = text;
		if (!value || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			active = false;
			return;
		}

		active = true;
		const start = performance.now();
		let timer: ReturnType<typeof setTimeout> | undefined;

		// Start as a full cipher. Each letter decodes at its own random moment and then stays.
		const letters = Array.from(value, (ch) => (ch === ' ' ? ch : randomLetter()));
		const lockAt = letters.map(() => rng(100, duration - 50));
		const locked = letters.map((_, i) => value[i] === ' ');
		display = letters.join('');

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
				for (let i = 0; i < letters.length; i++) {
					if (!locked[i] && elapsed >= lockAt[i]) {
						letters[i] = value[i];
						locked[i] = true;
					}
				}
				for (let n = 0; n < FLICKER_PER_TICK; n++) {
					const i = rng(0, letters.length);
					if (!locked[i]) letters[i] = randomLetter();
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
