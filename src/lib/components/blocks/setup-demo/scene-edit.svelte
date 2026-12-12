<script lang="ts">
	// Step 3: the website editor. Logo, primary color, dark mode and title change the phone
	// preview on the right; then the "Published" switch is turned on.
	import { CheckCircle2, ChevronLeft, Moon, SquareArrowUpRight, Sun } from '@lucide/svelte';

	import { m } from '$lib/paraglide/messages.js';

	import { typed } from '../white-label-demo/timeline';
	import { DEMO_DOMAIN, editorState } from './brand';
	import BrandSite from './brand-site.svelte';
	import { EDIT } from './script';

	let { t }: { t: number } = $props();

	const site = $derived(editorState(t));
	const title = $derived(typed(site.fullTitle, t, ...EDIT.title));
	const typing = $derived(t >= EDIT.title[0] - 0.2 && t < EDIT.title[1] + 0.4);
	const published = $derived(t >= EDIT.publish + 0.1);
	const press = (at: number) => t >= at && t < at + 0.2;

	const tabs = () => [
		m.red_trite_turkey_flip(),
		m.white_label_preview_reception(),
		m.keen_swift_heron_ask()
	];
</script>

<div class="topbar">
	<span class="d-btn ghost ps-0"><ChevronLeft class="h-4 w-4" />{m.solid_clean_insect_stir()}</span>
	<span class="ms-auto flex items-center gap-2 text-[13px] font-semibold">
		<span class="switch" class:on={published} data-target="publish"><i></i></span>
		{m.shy_sharp_seahorse_catch()}
	</span>
	<span class="status">
		{#if t >= EDIT.publish && t < EDIT.saved}<span class="d-spinner"></span>
		{:else if t >= EDIT.saved}<CheckCircle2 class="h-5 w-5" />{/if}
	</span>
	<span class="d-btn line small">{DEMO_DOMAIN}<SquareArrowUpRight class="h-3.5 w-3.5" /></span>
</div>

<div class="body">
	<div class="grid content-start gap-3">
		<p class="d-title">{m.misty_low_mantis_hug()}</p>

		<div class="d-card">
			<p class="d-card-title">{m.fair_sad_parakeet_jest()}</p>
			<span
				class="drop"
				class:filled={site.logo}
				class:pressed={press(EDIT.logo)}
				data-target="logo"
			>
				{#if site.logo}
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- static, authored SVG from brands.ts -->
					{@html site.logo}
				{:else}
					<span class="d-btn line small">{m.ago_crisp_kangaroo_grasp()}</span>
				{/if}
			</span>
		</div>

		<div class="d-card">
			<p class="d-card-title">{m.shy_smug_crow_sing()}</p>
			<div class="flex items-end gap-8">
				<div>
					<span class="d-label">{m.white_label_theme_primary()}</span>
					<span
						class="swatch"
						class:pressed={press(EDIT.primary)}
						style="background:{site.colors.primary}"
						data-target="primary"
					></span>
				</div>
				<div class="flex items-center gap-3 pb-1">
					<span class="text-[13px] font-semibold">{m.hour_lofty_warthog_wish()}</span>
					<span class="mode" class:pressed={press(EDIT.dark)} data-target="dark">
						{#if site.dark}<Moon class="h-4 w-4" />{:else}<Sun class="h-4 w-4" />{/if}
					</span>
				</div>
			</div>
		</div>

		<div class="d-card">
			<p class="d-card-title">{m.honest_direct_tiger_surge()}</p>
			<span class="d-label">{m.lower_inner_dog_bubble()}</span>
			<span class="d-input" class:focus={typing} data-target="title">
				{title}{#if typing}<i class="d-caret"></i>{/if}
			</span>
		</div>
	</div>

	<div>
		<div class="tabs">
			{#each tabs() as tab, i (i)}<span class:on={i === 0}>{tab}</span>{/each}
		</div>
		<div class="phone">
			<BrandSite phone logo={site.logo} dark={site.dark} colors={site.colors} {title} />
		</div>
	</div>
</div>

<style>
	.topbar {
		display: flex;
		align-items: center;
		gap: 12px;
		height: 52px;
		padding: 0 28px;
		border-bottom: 1px solid var(--d-border);
	}
	.switch {
		position: relative;
		width: 36px;
		height: 20px;
		border-radius: 10px;
		background: var(--d-border);
		transition: background-color 0.2s ease;
	}
	.switch i {
		position: absolute;
		top: 2px;
		left: 2px;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: #fff;
		transition: transform 0.2s ease;
	}
	.switch.on {
		background: var(--d-primary);
	}
	.switch.on i {
		transform: translateX(16px);
	}
	.status {
		display: grid;
		place-items: center;
		width: 22px;
		color: var(--d-success);
	}
	.body {
		display: grid;
		grid-template-columns: 1fr 250px;
		gap: 32px;
		padding: 16px 28px 0;
	}
	.d-card {
		padding: 12px 16px 14px;
	}
	.d-card-title {
		margin-bottom: 8px;
	}
	.drop {
		display: grid;
		place-items: center;
		width: 220px;
		height: 50px;
		border: 1.5px dashed var(--d-border);
		border-radius: 6px;
		transition: transform 0.08s ease;
	}
	.drop.filled {
		place-items: center start;
		padding: 8px 12px;
		border-style: solid;
	}
	.drop :global(svg) {
		height: 28px;
		width: auto;
	}
	.swatch {
		display: block;
		width: 72px;
		height: 38px;
		border: 1px solid var(--d-border);
		border-radius: 4px;
		transition:
			background-color 0.3s ease,
			transform 0.08s ease;
	}
	.mode {
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border: 1px solid var(--d-border);
		border-radius: 6px;
		transition: transform 0.08s ease;
	}
	.pressed {
		transform: scale(0.94);
	}
	.tabs {
		display: flex;
		margin-bottom: 12px;
		padding: 3px;
		border-radius: 999px;
		background: oklch(from var(--d-fg) l c h / 0.08);
		font-size: 11.5px;
		font-weight: 600;
		color: var(--d-muted);
	}
	.tabs span {
		flex: 1;
		padding: 3px 0;
		border-radius: 999px;
		text-align: center;
	}
	.tabs span.on {
		background: var(--d-card);
		color: var(--d-fg);
	}
	.phone {
		position: relative;
		/* Phone proportions (about 1:2), as tall as the screen allows. */
		width: 208px;
		height: 410px;
		margin: 0 auto;
		overflow: hidden;
		border: 7px solid var(--bezel);
		border-radius: 26px;
	}
</style>
