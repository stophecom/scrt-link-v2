<script lang="ts">
	// Flat desktop monitor with a browser window, for the setup demo. Logical size 1000 × 650,
	// scaled by the parent stage. Also defines the simplified app UI (cards, fields, buttons)
	// the scenes draw with, so every scene shares one look.
	import { Lock } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	type Props = { host: string; path?: string; children: Snippet };
	let { host, path = '', children }: Props = $props();
</script>

<div class="monitor">
	<div class="screen">
		<div class="chrome">
			<span class="lights"><i></i><i></i><i></i></span>
			<span class="url">
				<Lock class="h-3 w-3 shrink-0" />
				<span class="truncate">{host}<span class="path">{path}</span></span>
			</span>
		</div>
		<div class="viewport">
			{@render children()}
		</div>
	</div>
	<span class="neck"></span>
	<span class="foot"></span>
</div>

<style>
	.monitor {
		--bezel: hsl(217 33% 17%);
		position: absolute;
		inset: 0;
	}
	/* Keeps the frame visible against the dark page background. */
	:global(.dark) .monitor {
		--bezel: hsl(217 20% 32%);
	}
	.screen {
		--d-bg: hsl(38 37% 97%);
		--d-fg: hsl(217 51% 12%);
		--d-primary: #172941;
		--d-card: #fff;
		--d-border: hsl(38 15% 84%);
		--d-muted: hsl(217 15% 38%);
		--d-success: #15803d;
		/* The scrt.link logo SVG reads these directly. */
		--color-primary: var(--d-primary);
		--color-accent: hsl(0, 69%, 52%);
		position: absolute;
		top: 0;
		left: 0;
		width: 1000px;
		height: 600px;
		display: flex;
		flex-direction: column;
		overflow: hidden;
		border: 14px solid var(--bezel);
		border-radius: 18px;
		background: var(--d-bg);
		color: var(--d-fg);
		font-size: 14px;
		line-height: 1.45;
	}
	.neck {
		position: absolute;
		top: 600px;
		left: 50%;
		width: 90px;
		height: 38px;
		translate: -50% 0;
		background: var(--bezel);
	}
	.foot {
		position: absolute;
		top: 638px;
		left: 50%;
		width: 240px;
		height: 10px;
		translate: -50% 0;
		border-radius: 5px 5px 2px 2px;
		background: var(--bezel);
	}
	.chrome {
		display: grid;
		grid-template-columns: 1fr minmax(0, 420px) 1fr;
		align-items: center;
		flex-shrink: 0;
		height: 40px;
		padding: 0 14px;
		border-bottom: 1px solid var(--d-border);
	}
	.lights {
		display: flex;
		gap: 7px;
	}
	.lights i {
		width: 11px;
		height: 11px;
		border-radius: 50%;
		background: var(--d-border);
	}
	.url {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 26px;
		padding: 0 12px;
		border-radius: 8px;
		background: oklch(from var(--d-fg) l c h / 0.06);
		font-size: 12.5px;
		font-weight: 600;
	}
	.path {
		font-weight: 400;
		color: var(--d-muted);
	}
	.viewport {
		position: relative;
		flex: 1;
		overflow: hidden;
	}

	/* --- Simplified app UI shared by the scenes --- */
	.screen :global(.d-appbar) {
		display: flex;
		align-items: center;
		gap: 8px;
		height: 52px;
		padding: 0 28px;
		border-bottom: 1px solid var(--d-border);
		font-size: 16px;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.screen :global(.d-title) {
		font-size: 24px;
		line-height: 1.2;
		font-weight: 700;
		letter-spacing: -0.01em;
	}
	.screen :global(.d-lead) {
		margin-top: 4px;
		color: var(--d-muted);
	}
	.screen :global(.d-card) {
		border: 1px solid var(--d-border);
		border-radius: 8px;
		background: var(--d-card);
		padding: 18px;
	}
	.screen :global(.d-card-title) {
		margin-bottom: 10px;
		font-size: 16px;
		font-weight: 700;
	}
	.screen :global(.d-label) {
		display: block;
		margin-bottom: 5px;
		font-size: 13px;
		font-weight: 600;
	}
	.screen :global(.d-input) {
		display: flex;
		align-items: center;
		height: 38px;
		padding: 0 11px;
		border: 1px solid var(--d-border);
		border-radius: 6px;
		background: var(--d-bg);
		white-space: nowrap;
		overflow: hidden;
	}
	.screen :global(.d-input.focus) {
		border-color: var(--d-primary);
		box-shadow: 0 0 0 1px var(--d-primary);
	}
	.screen :global(.d-desc) {
		margin-top: 5px;
		font-size: 12.5px;
		color: var(--d-muted);
	}
	.screen :global(.d-caret) {
		display: inline-block;
		width: 1.5px;
		height: 17px;
		margin-left: 1px;
		background: currentColor;
	}
	.screen :global(.d-btn) {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 7px;
		height: 38px;
		padding: 0 16px;
		border-radius: 6px;
		font-size: 13.5px;
		font-weight: 600;
		white-space: nowrap;
		transition: transform 0.08s ease;
	}
	.screen :global(.d-btn.primary) {
		background: var(--d-primary);
		color: #fff;
	}
	.screen :global(.d-btn.line) {
		border: 1px solid var(--d-border);
		background: var(--d-card);
	}
	.screen :global(.d-btn.ghost) {
		color: var(--d-fg);
	}
	.screen :global(.d-btn.small) {
		height: 32px;
		padding: 0 12px;
		font-size: 12.5px;
	}
	.screen :global(.d-btn.pressed) {
		transform: scale(0.96);
	}
	.screen :global(.d-spinner) {
		width: 15px;
		height: 15px;
		border: 2px solid currentColor;
		border-right-color: transparent;
		border-radius: 50%;
		animation: d-spin 0.7s linear infinite;
	}
	.screen :global(.d-success) {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 9px 12px;
		border: 1px solid oklch(from var(--d-success) l c h / 0.35);
		border-radius: 6px;
		background: oklch(from var(--d-success) l c h / 0.08);
		color: var(--d-success);
		font-weight: 600;
	}
	@keyframes d-spin {
		to {
			transform: rotate(360deg);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.screen :global(.d-spinner) {
			animation: none;
		}
	}
</style>
