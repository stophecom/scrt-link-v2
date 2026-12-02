<script lang="ts">
	import { Check, ChevronDown, Copy, Flame, Lock, Moon, Share2, Sun } from '@lucide/svelte';

	import Logo from '$lib/assets/images/logo.svg?component';
	import { m } from '$lib/paraglide/messages.js';

	import type { DemoBrand } from './brands';

	type View = 'compose' | 'link' | 'reveal';

	type Props = {
		brand: DemoBrand;
		view?: View;
		/** Text typed into the secret field so far. */
		text?: string;
		showCaret?: boolean;
		pressed?: 'create' | 'copy' | 'destroy' | null;
		loading?: boolean;
		copied?: boolean;
		/** Secret shown on the recipient's page. */
		revealText?: string;
		/** 0 → 1: the revealed secret burns away. */
		burn?: number;
		/** Animate color changes (only wanted while the theme is edited live). */
		animateColors?: boolean;
		/** Overrides for the setup scene, where fields change live. */
		title?: string;
		caretEl?: HTMLElement | null;
		createEl?: HTMLElement | null;
		copyEl?: HTMLElement | null;
		destroyEl?: HTMLElement | null;
	};

	let {
		brand,
		view = 'compose',
		text = '',
		showCaret = false,
		pressed = null,
		loading = false,
		copied = false,
		revealText = '',
		burn = 0,
		animateColors = false,
		title,
		caretEl = $bindable(null),
		createEl = $bindable(null),
		copyEl = $bindable(null),
		destroyEl = $bindable(null)
	}: Props = $props();

	const opt = $derived(brand.locale ? { locale: brand.locale } : undefined);
	const heading = $derived(title ?? brand.title ?? m.odd_swift_spider_tear({}, opt));
	const lead = $derived(brand.lead ?? m.jumpy_alert_pig_expand({}, opt));
	const linkUrl = $derived(`https://${brand.domain}/s#2Bq9xW7hTn4kVpR`);
	const style = $derived(
		[
			`--d-bg:${brand.colors.background}`,
			`--d-fg:${brand.colors.foreground}`,
			`--d-primary:${brand.colors.primary}`,
			`--d-primary-fg:${brand.colors.primaryForeground}`,
			// Logo SVG of scrt.link reads these directly.
			`--color-primary:${brand.colors.primary}`,
			`--color-accent:hsl(0, 69%, 52%)`
		].join(';')
	);
</script>

<div class="screen" class:dark={brand.dark} class:still={!animateColors} {style}>
	<div class="statusbar">
		<span>9:41</span>
		<span class="dots"><i></i><i></i><i></i></span>
	</div>
	<div class="urlbar">
		<Lock class="h-3 w-3 shrink-0" />
		<span class="truncate">{brand.domain}</span>
	</div>

	<div class="page">
		<header>
			<div class="logo">
				{#if brand.logo}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- static, authored SVG from brands.ts -->
					{@html brand.logo}
				{:else}
					<Logo class="h-7 w-7" />
					<span class="wordmark">scrt.link</span>
				{/if}
			</div>
			<span class="mode">
				{#if brand.dark}<Moon class="h-3.5 w-3.5" />{:else}<Sun class="h-3.5 w-3.5" />{/if}
			</span>
		</header>

		{#if view === 'reveal'}
			<p class="title">{m.each_light_mare_bump({}, opt)}</p>
			<p class="lead">{m.warm_clean_horse_seek({}, opt)}</p>
			<div class="card reveal" style="opacity:{1 - burn}; transform:scale({1 - burn * 0.06})">
				<p class="secret" style="filter:blur({burn * 6}px)">{revealText}</p>
				<div class="actions">
					<span class="btn ghost" class:is-pressed={pressed === 'destroy'} bind:this={destroyEl}>
						<Flame class="h-3.5 w-3.5" />{m.left_cool_raven_zap({}, opt)}
					</span>
					<span class="btn primary"
						><Copy class="h-3.5 w-3.5" />{m.knotty_fuzzy_scallop_fall({}, opt)}</span
					>
				</div>
			</div>
			{#if burn > 0}
				<div class="embers" style="opacity:{Math.sin(burn * Math.PI)}">
					{#each Array.from({ length: 14 }, (_, i) => i) as i (i)}
						<span
							style="left:{8 + ((i * 37) % 84)}%; transform:translateY({-burn *
								(40 + ((i * 23) % 60))}px) scale({1 - burn * 0.6})"
						></span>
					{/each}
				</div>
			{/if}
		{:else}
			<p class="title">{heading}</p>
			<p class="lead">{lead}</p>

			{#if view === 'link'}
				<div class="card link">
					<Check class="check h-6 w-6" />
					<h2>{m.fluffy_vivid_mare_flow({}, opt)}</h2>
					<p class="url">{linkUrl}</p>
					<p class="muted">{m.real_actual_cockroach_type({ time: '24h' }, opt)}</p>
					<div class="actions">
						<span class="btn ghost"
							><Share2 class="h-3.5 w-3.5" />{m.careful_bald_frog_harbor({}, opt)}</span
						>
						<span class="btn primary" class:is-pressed={pressed === 'copy'} bind:this={copyEl}>
							{#if copied}<Check class="h-3.5 w-3.5" />{:else}<Copy class="h-3.5 w-3.5" />{/if}
							{m.knotty_fuzzy_scallop_fall({}, opt)}
						</span>
					</div>
				</div>
			{:else}
				<div class="card">
					<div class="tabs">
						<span class="tab active">{m.aloof_caring_anteater_compose({}, opt)}</span>
						<span class="tab">{m.flat_warm_file_tab_label({}, opt)}</span>
						<span class="tab">{m.bad_royal_kudu_nudge({}, opt)}</span>
					</div>
					<div class="field">
						{#if text}
							<span class="value">{text}</span>
						{:else}
							<span class="placeholder">{m.tiny_mean_marmot_cheer({}, opt)}</span>
						{/if}
						<span class="caret" class:on={showCaret} bind:this={caretEl}></span>
						<span class="counter">{(100000 - text.length).toLocaleString('en-US')}</span>
					</div>
					<div class="more">
						{m.main_direct_salmon_savor({}, opt)}
						<ChevronDown class="h-3 w-3" />
					</div>
					<span
						class="btn primary block"
						class:is-pressed={pressed === 'create'}
						bind:this={createEl}
					>
						{#if loading}<span class="spinner"></span>{:else}{m.lazy_mealy_vole_harbor(
								{},
								opt
							)}{/if}
					</span>
				</div>
			{/if}
		{/if}
	</div>
</div>

<style>
	/* Instant brand swaps: only press feedback animates. */
	.screen.still,
	.screen.still :global(*) {
		transition-property: transform, filter;
	}
	.screen {
		--d-card: oklch(from var(--d-bg) calc(l + 0.02) c h);
		--d-border: oklch(from var(--d-bg) calc(l - 0.12) c h);
		--d-muted: oklch(from var(--d-fg) l c h / 0.62);
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		background: var(--d-bg);
		color: var(--d-fg);
		font-size: 14px;
		line-height: 1.45;
		transition:
			background-color 0.6s ease,
			color 0.6s ease;
	}
	.screen.dark {
		--d-card: oklch(from var(--d-bg) calc(l + 0.04) c h);
		--d-border: oklch(from var(--d-bg) calc(l + 0.14) c h);
	}
	.statusbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		height: 34px;
		padding: 6px 26px 0;
		font-size: 13px;
		font-weight: 600;
	}
	.dots {
		display: flex;
		gap: 3px;
	}
	.dots i {
		width: 14px;
		height: 8px;
		border-radius: 2px;
		background: currentColor;
		opacity: 0.8;
	}
	.dots i:nth-child(1) {
		width: 4px;
	}
	.dots i:nth-child(2) {
		width: 8px;
	}
	.urlbar {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 5px;
		margin: 4px 14px 0;
		height: 30px;
		padding: 0 12px;
		border-radius: 10px;
		font-size: 12.5px;
		background: oklch(from var(--d-fg) l c h / 0.08);
	}
	.page {
		padding: 18px 20px;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 40px;
		margin-bottom: 22px;
	}
	.logo {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 30px;
		color: var(--d-fg);
	}
	.logo :global(svg) {
		height: 100%;
		width: auto;
	}
	.wordmark {
		font-size: 19px;
		font-weight: 700;
		letter-spacing: -0.02em;
	}
	.mode {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 6px;
		border: 1px solid var(--d-border);
	}
	.title {
		color: var(--d-primary);
		font-size: 28px;
		line-height: 1.1;
		font-weight: 700;
		letter-spacing: -0.01em;
		margin-bottom: 8px;
		transition: color 0.6s ease;
	}
	.lead {
		font-size: 15px;
		margin-bottom: 20px;
	}
	.card {
		position: relative;
		border: 1px solid var(--d-border);
		background: var(--d-card);
		border-radius: 6px;
		padding: 14px;
		box-shadow: 0 10px 30px -12px rgb(0 0 0 / 0.25);
		transition:
			background-color 0.6s ease,
			border-color 0.6s ease;
	}
	.tabs {
		display: flex;
		gap: 4px;
		margin-bottom: 10px;
		font-size: 13px;
	}
	.tab {
		padding: 4px 10px;
		border-radius: 5px;
		color: var(--d-muted);
	}
	.tab.active {
		color: var(--d-fg);
		background: oklch(from var(--d-fg) l c h / 0.08);
		font-weight: 500;
	}
	.field {
		position: relative;
		height: 104px;
		padding: 9px 11px;
		border: 1.5px solid var(--d-primary);
		border-radius: 6px;
		background: var(--d-bg);
		font-size: 14px;
		transition: border-color 0.6s ease;
	}
	.placeholder {
		color: var(--d-muted);
	}
	.caret {
		display: inline-block;
		width: 1.5px;
		height: 17px;
		margin-left: 1px;
		vertical-align: -3px;
		background: var(--d-fg);
		opacity: 0;
	}
	.caret.on {
		opacity: 1;
	}
	.counter {
		position: absolute;
		right: 9px;
		bottom: 6px;
		font-size: 10px;
		color: var(--d-muted);
	}
	.more {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		margin: 10px 0;
		font-size: 12.5px;
	}
	.btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		height: 36px;
		padding: 0 14px;
		border-radius: 6px;
		font-size: 13px;
		font-weight: 500;
		transition:
			transform 0.12s ease,
			background-color 0.6s ease,
			filter 0.12s ease;
	}
	.btn.block {
		display: flex;
		width: 100%;
	}
	.btn.primary {
		background: var(--d-primary);
		color: var(--d-primary-fg);
	}
	.btn.ghost {
		border: 1px solid var(--d-border);
	}
	.btn.is-pressed {
		transform: scale(0.96);
		filter: brightness(0.9);
	}
	.spinner {
		width: 16px;
		height: 16px;
		border-radius: 50%;
		border: 2px solid currentColor;
		border-right-color: transparent;
		animation: spin 0.7s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}
	.card.link {
		border-color: var(--d-primary);
		padding: 18px 16px 14px;
	}
	.card.link :global(.check) {
		position: absolute;
		top: 16px;
		right: 14px;
		color: var(--d-primary);
	}
	.card.link h2 {
		color: var(--d-primary);
		font-size: 20px;
		font-weight: 600;
		margin-bottom: 14px;
	}
	.url {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
		font-size: 14.5px;
		margin-bottom: 4px;
	}
	.muted {
		font-size: 12px;
		color: var(--d-muted);
	}
	.actions {
		display: flex;
		justify-content: flex-end;
		gap: 8px;
		margin-top: 22px;
	}
	.secret {
		font-size: 15px;
		min-height: 44px;
		font-variant-numeric: tabular-nums;
	}
	.embers {
		position: absolute;
		left: 20px;
		right: 20px;
		top: 300px;
		height: 1px;
		pointer-events: none;
	}
	.embers span {
		position: absolute;
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: hsl(24 95% 55%);
	}
</style>
