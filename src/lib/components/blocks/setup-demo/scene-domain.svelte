<script lang="ts">
	// Step 2: the white-label page. The domain form is saved, the DNS record shows up,
	// and a refresh confirms the domain.
	import { Check, RefreshCcw, Save, SquareArrowUpRight } from '@lucide/svelte';

	import Logo from '$lib/assets/images/logo.svg?component';
	import { m } from '$lib/paraglide/messages.js';

	import { typed } from '../white-label-demo/timeline';
	import { DEMO_CNAME, DEMO_DOMAIN, DEMO_ORG } from './brand';
	import { DOMAIN } from './script';

	let { t }: { t: number } = $props();

	const name = $derived(typed(DEMO_ORG, t, ...DOMAIN.name));
	const domain = $derived(typed(DEMO_DOMAIN, t, ...DOMAIN.domain));
	const saved = $derived(t >= DOMAIN.pending);
	const verified = $derived(t >= DOMAIN.verified);
	const fetching = $derived(t >= DOMAIN.refresh && t < DOMAIN.verified);
	const press = (at: number) => t >= at && t < at + 0.2;

	const labels = () => [
		m.flat_warm_fox_setup(),
		m.warm_swift_eagle_build(),
		m.clear_warm_panda_glow()
	];
</script>

<div class="d-appbar"><Logo class="h-6 w-6" />scrt.link</div>

<div class="page">
	<ol class="stepper">
		{#each labels() as label, i (i)}
			{@const done = i === 0 && saved}
			{@const current = i === (saved ? 1 : 0)}
			<li class:done class:current>
				<span class="dot"
					>{#if done}<Check class="h-3.5 w-3.5" strokeWidth={3} />{:else}{i + 1}{/if}</span
				>
				<span class="label">{label}</span>
			</li>
		{/each}
	</ol>

	<div class="d-card">
		<p class="d-card-title">1. {m.flat_warm_fox_setup()}</p>

		<span class="d-label">{m.quaint_flaky_swan_cry()}</span>
		<span class="d-input mb-3" class:focus={t < DOMAIN.name[1] + 0.1}>
			{name}{#if t < DOMAIN.name[1] + 0.1}<i class="d-caret"></i>{/if}
		</span>

		<span class="d-label">{m.spicy_jolly_gibbon_glow()}</span>
		<span class="d-input" class:focus={t >= DOMAIN.name[1] + 0.1 && t < DOMAIN.save}>
			{domain}{#if t >= DOMAIN.name[1] + 0.1 && t < DOMAIN.save}<i class="d-caret"></i>{/if}
		</span>
		<p class="d-desc">{m.small_house_goldfish_belong()}</p>

		{#if saved}
			<div class="alert" class:ok={verified}>
				<p class="flex items-center gap-2 font-semibold">
					{#if verified}<Check
							class="h-4 w-4"
							strokeWidth={2.5}
						/>{m.business_demo_domain_verified()}
					{:else}{m.awful_house_lizard_pick()}{/if}
					{#if fetching}<span class="d-spinner ms-auto"></span>{/if}
				</p>
				{#if !verified}
					<p class="mt-1 mb-2">{m.blue_weird_osprey_ask()}</p>
					<div class="flex items-end justify-between gap-4">
						<div class="records">
							<b>Type</b><b>Name</b><b>Value</b>
							<span>CNAME</span><span>share</span><span>{DEMO_CNAME}.</span>
						</div>
						<span
							class="d-btn line small"
							class:pressed={press(DOMAIN.refresh)}
							data-target="domain-refresh"
						>
							<RefreshCcw class="h-3.5 w-3.5" />{m.ago_equal_nuthatch_expand()}
						</span>
					</div>
				{/if}
			</div>
		{/if}

		<div class="mt-4 flex items-center justify-between">
			<span class="d-btn line" class:pressed={press(DOMAIN.save)} data-target="domain-save">
				{#if t >= DOMAIN.save && !saved}<span class="d-spinner"></span>{:else}<Save
						class="h-4 w-4"
					/>{/if}
				{m.caring_light_tiger_taste()}
			</span>
			{#if verified}
				<span class="d-btn ghost">{DEMO_DOMAIN}<SquareArrowUpRight class="h-4 w-4" /></span>
			{/if}
		</div>
	</div>
</div>

<style>
	.page {
		width: 660px;
		margin: 0 auto;
		padding-top: 14px;
	}
	.stepper {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		margin-bottom: 14px;
		font-size: 12px;
		font-weight: 600;
		color: var(--d-muted);
	}
	.stepper li {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.dot {
		display: grid;
		place-items: center;
		flex-shrink: 0;
		width: 26px;
		height: 26px;
		border: 2px solid var(--d-border);
		border-radius: 50%;
	}
	.current {
		color: var(--d-primary);
	}
	.current .dot {
		border-color: var(--d-primary);
	}
	.done {
		color: var(--d-fg);
	}
	.done .dot {
		border-color: var(--d-primary);
		background: var(--d-primary);
		color: #fff;
	}
	.alert {
		margin-top: 12px;
		padding: 12px 14px;
		border: 1px solid var(--d-border);
		border-radius: 8px;
		font-size: 13px;
	}
	.alert.ok {
		border-color: oklch(from var(--d-success) l c h / 0.35);
		background: oklch(from var(--d-success) l c h / 0.08);
		color: var(--d-success);
	}
	.records {
		display: grid;
		grid-template-columns: auto auto 1fr;
		gap: 0 18px;
		font-family: ui-monospace, 'SF Mono', Menlo, monospace;
		font-size: 12.5px;
	}
	.records b {
		font-family: var(--font-sans, inherit);
	}
</style>
