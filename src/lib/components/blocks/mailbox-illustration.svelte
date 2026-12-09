<script lang="ts">
	// A mailbox with its flag up ("you've got mail") on a round cream background, in the
	// flat style and palette of the site illustrations (see $lib/assets/images/alps.svg).
	// The background, ground and post are clipped to the circle; the box and its flag are
	// not, so the flag breaks out of the circle.
	// `flagDown` lowers the flag ("no mail"), animated: see FLAG_LOWER_MS.
	let { class: className = '', flagDown = false }: { class?: string; flagDown?: boolean } =
		$props();

	const uid = $props.id();
	const clipId = `mailbox-disc-${uid}`;
</script>

<svg class={className} viewBox="-70 -70 140 140" aria-hidden="true">
	<defs>
		<clipPath id={clipId}><circle r="70" /></clipPath>
	</defs>
	<g clip-path="url(#{clipId})">
		<circle r="70" fill="var(--color-illustration-cream)" />
		<rect x="-70" y="44" width="140" height="30" fill="var(--color-illustration-slate)" />
		<!-- Post -->
		<rect x="-4" y="6" width="9" height="70" fill="var(--color-illustration-navy-deep)" />
	</g>
	<g transform="scale(1.05)">
		<!-- Body, with a shadow across the lower back -->
		<path
			d="M-40 10 V-12 Q-40 -34 -18 -34 H26 Q40 -34 40 -20 V10 Z"
			fill="var(--color-illustration-navy)"
		/>
		<polygon points="2,10 40,-22 40,10" fill="var(--color-illustration-navy-deep)" />
		<!-- Door: slate rim, navy panel, cream handle -->
		<path
			d="M-40 10 V-12 Q-40 -34 -18 -34 Q2 -34 2 -12 V10 Z"
			fill="var(--color-illustration-slate)"
		/>
		<path
			d="M-35 10 V-12 Q-35 -29 -18 -29 Q-3 -29 -3 -12 V10 Z"
			fill="var(--color-illustration-navy)"
		/>
		<rect x="-30" y="-14" width="10" height="3" fill="var(--color-illustration-cream)" />
		<!-- Flag, up: reaches past the circle. Pivots at the foot of its pole. -->
		<g class="flag" class:down={flagDown}>
			<rect x="30" y="-58" width="4" height="38" fill="var(--color-accent)" />
			<rect x="30" y="-58" width="20" height="12" fill="var(--color-accent)" />
		</g>
	</g>
</svg>

<style>
	.flag {
		/* The flag's own box: x 30–50, so the pole's centre (x 32) is at 10%. */
		transform-box: fill-box;
		transform-origin: 10% 100%;
		/* Keep in sync with FLAG_LOWER_MS in marketing-prompt.svelte. */
		transition: transform 600ms cubic-bezier(0.34, 1.56, 0.64, 1);
	}
	.flag.down {
		transform: rotate(-90deg);
	}
	@media (prefers-reduced-motion: reduce) {
		.flag {
			transition: none;
		}
	}
</style>
