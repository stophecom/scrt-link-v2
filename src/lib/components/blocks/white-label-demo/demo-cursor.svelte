<script lang="ts">
	type Props = { x: number; y: number; opacity: number; tap: number };
	let { x, y, opacity, tap }: Props = $props();
</script>

<!-- Touch-style cursor: a soft dot with a ripple on tap (tap: 0 → 1). -->
<div class="cursor" style="transform:translate({x}px, {y}px); opacity:{opacity}">
	{#if tap > 0 && tap < 1}
		<span class="ripple" style="transform:scale({0.6 + tap * 1.6}); opacity:{1 - tap}"></span>
	{/if}
	<span class="dot" style="transform:scale({tap > 0 && tap < 1 ? 0.82 : 1})"></span>
</div>

<style>
	.cursor {
		position: absolute;
		top: 0;
		left: 0;
		width: 0;
		height: 0;
		pointer-events: none;
		z-index: 30;
	}
	.dot,
	.ripple {
		position: absolute;
		left: -17px;
		top: -17px;
		width: 34px;
		height: 34px;
		border-radius: 50%;
	}
	.dot {
		background: rgb(255 255 255 / 0.55);
		border: 2px solid rgb(20 20 20 / 0.55);
		box-shadow: 0 4px 14px rgb(0 0 0 / 0.25);
		backdrop-filter: blur(2px);
		transition: transform 0.08s ease;
	}
	.ripple {
		border: 2px solid rgb(255 255 255 / 0.9);
		box-shadow: 0 0 0 1px rgb(0 0 0 / 0.2);
	}
</style>
