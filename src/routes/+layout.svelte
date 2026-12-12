<script lang="ts">
	import '../app.css';

	import { Tooltip } from 'bits-ui';
	import { ModeWatcher } from 'mode-watcher';
	import type { Snippet } from 'svelte';

	import { Toaster } from '#lib/components/ui/sonner/index.ts';

	let { children }: { children: Snippet } = $props();
</script>

<Tooltip.Provider>
	{@render children()}
</Tooltip.Provider>

<ModeWatcher disableTransitions={false} />
<Toaster />

<style>
	/* https://nerdy.dev/6-css-snippets-every-front-end-developer-should-know-in-2025#animated-adaptive-gradient-text */
	@property --color-1 {
		syntax: '<color>';
		inherits: false;
		initial-value: #000000;
	}

	@property --color-2 {
		syntax: '<color>';
		inherits: false;
		initial-value: #000000;
	}

	@keyframes color-change {
		50% {
			--color-1: var(--_color-1-to);
			--color-2: var(--_color-2-to);
		}
		100% {
			--color-1: var(--_color-1-from);
			--color-2: var(--_color-2-from);
		}
	}

	:global(.gradient-text) {
		--_space: ;

		--_color-1-from: var(--color-foreground);
		--_color-1-to: var(--color-accent);
		--_color-2-from: var(--color-foreground);
		--_color-2-to: var(--color-accent);

		--color-1: var(--_color-1-from);
		--color-2: var(--_color-2-from);

		animation: color-change 4s linear 1;

		background: linear-gradient(to right var(--_space), var(--color-1), var(--color-2));

		/* old browser support */
		-webkit-background-clip: text;
		-webkit-text-fill-color: transparent;

		/* modern browser version */
		background-clip: text;
		color: transparent;
	}

	/* Stagger consecutive gradient sentences so they animate one after another */
	:global(.gradient-text:nth-of-type(2)) {
		animation-delay: 1.6s;
	}

	:global(.gradient-text:nth-of-type(3)) {
		animation-delay: 3.2s;
	}
</style>
