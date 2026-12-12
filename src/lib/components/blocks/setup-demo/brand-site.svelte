<script lang="ts">
	// A customer's white-label site, simplified. Fills its parent; `phone` uses the narrow
	// layout shown in the editor's preview.
	import { Moon, Sun } from '@lucide/svelte';

	import Logo from '$lib/assets/images/logo.svg?component';
	import { m } from '$lib/paraglide/messages.js';

	import type { DemoColors } from '../white-label-demo/brands';

	type Props = {
		/** Static, authored SVG markup; empty shows the scrt.link logo. */
		logo: string;
		dark: boolean;
		colors: DemoColors;
		title?: string;
		lead?: string;
		/** Text typed into the title so far shows a caret. */
		caret?: boolean;
		phone?: boolean;
	};
	let { logo, dark, colors, title, lead, caret = false, phone = false }: Props = $props();

	const style = $derived(
		[
			`--s-bg:${colors.background}`,
			`--s-fg:${colors.foreground}`,
			`--s-primary:${colors.primary}`,
			`--s-primary-fg:${colors.primaryForeground}`,
			`--color-primary:${colors.primary}`
		].join(';')
	);
</script>

<div class="site" class:dark class:phone {style}>
	<header>
		<span class="logo">
			{#if logo}
				<!-- eslint-disable-next-line svelte/no-at-html-tags -- static, authored SVG from brands.ts -->
				{@html logo}
			{:else}
				<Logo class="h-full w-auto" /><b>scrt.link</b>
			{/if}
		</span>
		<span class="mode">
			{#if dark}<Moon class="h-4 w-4" />{:else}<Sun class="h-4 w-4" />{/if}
		</span>
	</header>

	<div class="body">
		<p class="title">
			{title || m.odd_swift_spider_tear()}{#if caret}<i class="caret"></i>{/if}
		</p>
		<p class="lead">{lead ?? m.jumpy_alert_pig_expand()}</p>

		<div class="card">
			<span class="placeholder">{m.tiny_mean_marmot_cheer()}</span>
			<span class="button">{m.lazy_mealy_vole_harbor()}</span>
		</div>
	</div>
</div>

<style>
	.site {
		--s-card: oklch(from var(--s-bg) calc(l + 0.02) c h);
		--s-border: oklch(from var(--s-bg) calc(l - 0.12) c h);
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		background: var(--s-bg);
		color: var(--s-fg);
		transition:
			background-color 0.4s ease,
			color 0.4s ease;
	}
	.site.dark {
		--s-card: oklch(from var(--s-bg) calc(l + 0.04) c h);
		--s-border: oklch(from var(--s-bg) calc(l + 0.14) c h);
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 60px;
		padding: 0 32px;
	}
	.logo {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 32px;
		font-size: 18px;
	}
	.logo :global(svg) {
		height: 100%;
		width: auto;
	}
	.mode {
		opacity: 0.7;
	}
	.body {
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 40px 32px 0;
		text-align: center;
	}
	.title {
		font-size: 36px;
		line-height: 1.15;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.caret {
		display: inline-block;
		width: 2px;
		height: 0.9em;
		margin-left: 2px;
		vertical-align: -0.1em;
		background: currentColor;
	}
	.lead {
		margin-top: 8px;
		font-size: 16px;
		opacity: 0.7;
	}
	.card {
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 520px;
		height: 160px;
		margin-top: 28px;
		padding: 16px;
		border: 1px solid var(--s-border);
		border-radius: 10px;
		background: var(--s-card);
		text-align: left;
		transition:
			background-color 0.4s ease,
			border-color 0.4s ease;
	}
	.placeholder {
		flex: 1;
		font-size: 14px;
		opacity: 0.5;
	}
	.button {
		align-self: flex-end;
		padding: 9px 20px;
		border-radius: 7px;
		background: var(--s-primary);
		color: var(--s-primary-fg);
		font-size: 13px;
		font-weight: 600;
		transition: background-color 0.4s ease;
	}

	/* Narrow layout for the phone preview. */
	.phone header {
		height: 44px;
		padding: 0 14px;
	}
	.phone .logo {
		height: 22px;
		font-size: 14px;
	}
	.phone .body {
		align-items: stretch;
		padding: 22px 14px 0;
		text-align: left;
	}
	.phone .title {
		font-size: 22px;
	}
	.phone .lead {
		font-size: 12.5px;
	}
	.phone .card {
		height: 130px;
		margin-top: 18px;
		padding: 12px;
	}
	.phone .placeholder {
		font-size: 12px;
	}
	.phone .button {
		align-self: stretch;
		padding: 9px 8px;
		white-space: nowrap;
		text-align: center;
		font-size: 12px;
	}
</style>
