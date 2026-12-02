<script lang="ts">
	import { CircleCheck, Globe, ImageUp, LoaderCircle, Moon, Palette, Type } from '@lucide/svelte';

	import { m } from '$lib/paraglide/messages.js';

	import { northwind, setupSwatches } from './brands';

	type Props = {
		domain: string;
		verify: 'idle' | 'checking' | 'ok';
		logoDropped: boolean;
		swatch: number;
		dark: boolean;
		title: string;
		published: boolean;
		focus?: 'domain' | 'title' | null;
		style?: string;
		domainEl?: HTMLElement | null;
		dropEl?: HTMLElement | null;
		swatchEl?: HTMLElement | null;
		darkEl?: HTMLElement | null;
		titleEl?: HTMLElement | null;
		publishEl?: HTMLElement | null;
	};

	let {
		domain,
		verify,
		logoDropped,
		swatch,
		dark,
		title,
		published,
		focus = null,
		style = '',
		domainEl = $bindable(null),
		dropEl = $bindable(null),
		swatchEl = $bindable(null),
		darkEl = $bindable(null),
		titleEl = $bindable(null),
		publishEl = $bindable(null)
	}: Props = $props();
</script>

<div class="panel bg-card text-foreground border-border" {style}>
	<p class="heading">{m.misty_low_mantis_hug()}</p>

	<div class="row">
		<span class="label"><Globe class="h-3.5 w-3.5" />{m.spicy_jolly_gibbon_glow()}</span>
		<div class="input border-border" class:focused={focus === 'domain'} bind:this={domainEl}>
			<span class="truncate">{domain}</span>
			{#if focus === 'domain'}<span class="caret bg-foreground"></span>{/if}
			<span class="status">
				{#if verify === 'checking'}
					<LoaderCircle class="h-4 w-4 animate-spin opacity-60" />
				{:else if verify === 'ok'}
					<span class="ok text-success"
						><CircleCheck class="h-4 w-4" />{m.business_demo_domain_verified()}</span
					>
				{/if}
			</span>
		</div>
	</div>

	<div class="row">
		<span class="label"><ImageUp class="h-3.5 w-3.5" />{m.fair_sad_parakeet_jest()}</span>
		<div class="drop border-border" class:filled={logoDropped} bind:this={dropEl}>
			{#if logoDropped}
				<span
					class="logo-preview"
					style="background:{northwind.colors.background}; color:{northwind.colors.foreground}"
				>
					<!-- eslint-disable-next-line svelte/no-at-html-tags -- static, authored SVG from brands.ts -->
					{@html northwind.logo}
				</span>
			{:else}
				<span class="opacity-60">{m.jolly_formal_tapir_gleam()}</span>
			{/if}
		</div>
	</div>

	<div class="row">
		<span class="label"><Palette class="h-3.5 w-3.5" />{m.white_label_theme_primary()}</span>
		<div class="swatches">
			{#each setupSwatches as color, i (color)}
				{#if i === setupSwatches.length - 1}
					<span
						class="swatch"
						class:selected={swatch === i}
						style="background:{color}"
						bind:this={swatchEl}
					></span>
				{:else}
					<span class="swatch" class:selected={swatch === i} style="background:{color}"></span>
				{/if}
			{/each}
		</div>
	</div>

	<div class="row inline">
		<span class="label"><Moon class="h-3.5 w-3.5" />{m.hour_lofty_warthog_wish()}</span>
		<span class="switch" class:on={dark} bind:this={darkEl}><i></i></span>
	</div>

	<div class="row">
		<span class="label"><Type class="h-3.5 w-3.5" />{m.lower_inner_dog_bubble()}</span>
		<div class="input border-border" class:focused={focus === 'title'} bind:this={titleEl}>
			<span class="truncate">{title}</span>
			{#if focus === 'title'}<span class="caret bg-foreground"></span>{/if}
		</div>
	</div>

	<div class="row publish border-border inline">
		<span class="label strong">{m.shy_sharp_seahorse_catch()}</span>
		<span class="switch success" class:on={published} bind:this={publishEl}><i></i></span>
	</div>
</div>

<style>
	.panel {
		position: absolute;
		width: 270px;
		padding: 18px 18px 14px;
		border-width: 1px;
		border-radius: 10px;
		box-shadow: 0 30px 60px -28px rgb(0 0 0 / 0.4);
		font-size: 13px;
	}
	.heading {
		font-size: 17px;
		font-weight: 700;
		margin-bottom: 14px;
	}
	.row {
		margin-bottom: 14px;
	}
	.row.inline {
		display: flex;
		align-items: center;
		justify-content: space-between;
	}
	.label {
		display: flex;
		align-items: center;
		gap: 6px;
		margin-bottom: 6px;
		font-size: 12px;
		font-weight: 500;
		opacity: 0.8;
	}
	.inline .label {
		margin-bottom: 0;
	}
	.label.strong {
		opacity: 1;
		font-size: 13px;
	}
	.input {
		position: relative;
		display: flex;
		align-items: center;
		height: 34px;
		padding: 0 10px;
		border-width: 1px;
		border-radius: 6px;
		font-size: 13px;
		white-space: nowrap;
	}
	.input.focused {
		outline: 2px solid var(--color-primary);
		outline-offset: -1px;
	}
	.caret {
		width: 1.5px;
		height: 15px;
		margin-left: 1px;
		flex-shrink: 0;
	}
	.status {
		margin-left: auto;
		padding-left: 6px;
		display: flex;
		align-items: center;
	}
	.ok {
		display: flex;
		align-items: center;
		gap: 4px;
		font-size: 11.5px;
		font-weight: 500;
	}
	.drop {
		display: grid;
		place-items: center;
		height: 52px;
		border-width: 1.5px;
		border-style: dashed;
		border-radius: 6px;
		font-size: 12px;
	}
	.drop.filled {
		border-style: solid;
	}
	.logo-preview {
		display: flex;
		align-items: center;
		height: 36px;
		padding: 6px 10px;
		border-radius: 4px;
	}
	.logo-preview :global(svg) {
		height: 100%;
		width: auto;
	}
	.swatches {
		display: flex;
		gap: 10px;
	}
	.swatch {
		width: 28px;
		height: 28px;
		border-radius: 50%;
		box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.12);
		transition: box-shadow 0.2s ease;
	}
	.swatch.selected {
		box-shadow:
			0 0 0 2px var(--color-card),
			0 0 0 4px var(--color-foreground);
	}
	.switch {
		position: relative;
		width: 38px;
		height: 22px;
		border-radius: 11px;
		background: oklch(from var(--color-foreground) l c h / 0.2);
		transition: background-color 0.25s ease;
	}
	.switch i {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 16px;
		height: 16px;
		border-radius: 50%;
		background: #fff;
		box-shadow: 0 1px 3px rgb(0 0 0 / 0.3);
		transition: transform 0.25s ease;
	}
	.switch.on {
		background: var(--color-primary);
	}
	.switch.success.on {
		background: var(--color-success);
	}
	.switch.on i {
		transform: translateX(16px);
	}
	.publish {
		margin: 4px 0 0;
		padding-top: 12px;
		border-top-width: 1px;
	}
</style>
