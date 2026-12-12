<script lang="ts">
	// Desktop arrow cursor for the setup demo. `click` runs 0 → 1 over one click.
	type Props = { x: number; y: number; opacity: number; click: number };
	let { x, y, opacity, click }: Props = $props();

	const pressed = $derived(click > 0 && click < 0.35);
</script>

<div class="pointer" style="transform:translate({x}px, {y}px); opacity:{opacity}">
	{#if click > 0 && click < 1}
		<span class="ring" style="transform:scale({0.4 + click * 1.4}); opacity:{1 - click}"></span>
	{/if}
	<svg
		viewBox="0 0 24 24"
		width="26"
		height="26"
		style="transform:scale({pressed ? 0.86 : 1})"
		aria-hidden="true"
	>
		<path
			d="M4 2.5v17.2l4.6-4.3 2.9 6.6 3-1.3-2.9-6.5h6.3Z"
			fill="#172941"
			stroke="#fff"
			stroke-width="1.6"
			stroke-linejoin="round"
		/>
	</svg>
</div>

<style>
	.pointer {
		position: absolute;
		top: 0;
		left: 0;
		width: 0;
		height: 0;
		pointer-events: none;
		z-index: 40;
	}
	svg {
		position: absolute;
		left: -5px;
		top: -3px;
		transform-origin: 5px 3px;
		transition: transform 0.08s ease;
	}
	.ring {
		position: absolute;
		left: -18px;
		top: -18px;
		width: 36px;
		height: 36px;
		border-radius: 50%;
		background: rgb(23 41 65 / 0.18);
	}
</style>
