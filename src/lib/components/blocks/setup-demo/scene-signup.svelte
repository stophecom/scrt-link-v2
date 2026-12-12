<script lang="ts">
	// Step 1: the /signup page, then the welcome wizard's "Create a team" step.
	import { Check } from '@lucide/svelte';

	import Google from '$lib/assets/images/Google.svg?component';
	import Logo from '$lib/assets/images/logo.svg?component';
	import { m } from '$lib/paraglide/messages.js';

	import { typed } from '../white-label-demo/timeline';
	import { DEMO_EMAIL, DEMO_ORG } from './brand';
	import { SIGNUP } from './script';

	let { t }: { t: number } = $props();

	const email = $derived(typed(DEMO_EMAIL, t, ...SIGNUP.email));
	const org = $derived(typed(DEMO_ORG, t, ...SIGNUP.org));
	const press = (at: number) => t >= at && t < at + 0.2;
</script>

<div class="d-appbar"><Logo class="h-6 w-6" />scrt.link</div>

{#if t < SIGNUP.wizard}
	<div class="signup">
		<p class="d-title">{m.tough_jumpy_anteater_taste()}</p>
		<p class="d-lead mb-6">{m.teary_brief_robin_scoop()}</p>

		<span class="d-label">{m.clear_lost_goose_beam()}</span>
		<span class="d-input mb-3" class:focus={t >= SIGNUP.email[0] && t < SIGNUP.continue}>
			{email}{#if t >= SIGNUP.email[0] && t < SIGNUP.continue}<i class="d-caret"></i>{/if}
		</span>
		<span
			class="d-btn primary w-full"
			class:pressed={press(SIGNUP.continue)}
			data-target="email-continue"
		>
			{#if t >= SIGNUP.continue + 0.15}<span class="d-spinner"></span>{/if}
			{m.full_awake_puffin_pray()}
		</span>
		<hr class="my-5" />
		<span class="d-btn line w-full"><Google class="h-4 w-4" />{m.gross_tiny_raven_read()}</span>
	</div>
{:else}
	<div class="dim"></div>
	<div class="wizard d-card">
		<div class="mb-4 flex gap-1.5">
			{#each [0, 1, 2] as i (i)}
				<span class="step" class:on={i < 2}></span>
			{/each}
		</div>
		<p class="overline">{m.welcome_wizard_step_label({ current: 2, total: 3 })}</p>
		<p class="d-title">{m.welcome_wizard_team_title()}</p>
		<p class="d-lead mb-5">{m.welcome_wizard_team_intro()}</p>

		{#if t < SIGNUP.created}
			<span class="d-label">{m.welcome_wizard_team_name_label()}</span>
			<span class="d-input focus">{org}<i class="d-caret"></i></span>
			<div class="mt-5 flex justify-between">
				<span class="d-btn ghost">{m.welcome_wizard_skip()}</span>
				<span class="d-btn primary" class:pressed={press(SIGNUP.save)} data-target="wizard-save">
					{m.welcome_wizard_save_continue()}
				</span>
			</div>
		{:else}
			<p class="d-success">
				<Check class="h-4 w-4 shrink-0" strokeWidth={2.5} />
				{m.welcome_wizard_team_created({ name: DEMO_ORG })}
			</p>
		{/if}
	</div>
{/if}

<style>
	.signup {
		width: 360px;
		margin: 44px auto 0;
	}
	hr {
		border-color: var(--d-border);
	}
	.dim {
		position: absolute;
		inset: 0;
		background: oklch(from var(--d-fg) l c h / 0.45);
	}
	.wizard {
		position: absolute;
		top: 64px;
		left: 50%;
		width: 460px;
		translate: -50% 0;
		padding: 26px;
	}
	.step {
		flex: 1;
		height: 5px;
		border-radius: 3px;
		background: var(--d-border);
	}
	.step.on {
		background: var(--d-fg);
	}
	.overline {
		margin-bottom: 10px;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.05em;
		text-transform: uppercase;
		color: var(--d-muted);
	}
</style>
