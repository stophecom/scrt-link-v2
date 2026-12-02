<script lang="ts">
	import type { Snippet } from 'svelte';

	type Props = { children: Snippet; style?: string };
	let { children, style = '' }: Props = $props();
</script>

<!-- Logical size 360 × 740. Positioned and scaled by the parent stage. -->
<div class="phone" {style}>
	<div class="glass">
		{@render children()}
		<span class="island"></span>
	</div>
</div>

<style>
	.phone {
		position: absolute;
		width: 360px;
		height: 740px;
		padding: 9px;
		border-radius: 54px;
		background: linear-gradient(145deg, #3a3a3c, #121214 40%, #1c1c1e);
		box-shadow:
			inset 0 0 0 1.5px #5a5a5e,
			0 30px 60px -24px rgb(0 0 0 / 0.4),
			0 14px 28px -14px rgb(0 0 0 / 0.3);
		transform-origin: 50% 50%;
	}
	.glass {
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 46px;
		background: #000;
		isolation: isolate;
	}
	.island {
		position: absolute;
		top: 10px;
		left: 50%;
		width: 92px;
		height: 26px;
		translate: -50% 0;
		border-radius: 20px;
		background: #000;
		z-index: 5;
	}
</style>
