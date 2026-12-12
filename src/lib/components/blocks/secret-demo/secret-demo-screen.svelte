<script lang="ts">
	import {
		Check,
		Copy,
		Download,
		FileText,
		Flame,
		Lock,
		Send,
		Share2,
		Sun,
		UploadCloud,
		Video
	} from '@lucide/svelte';

	import Logo from '#lib/assets/images/logo.svg?component';
	import { SecretType } from '#lib/data/enums.ts';
	import { m } from '#lib/paraglide/messages.js';

	import { demoFile, demoTimer, type DemoType, demoUrl, REQUEST, type ScreenView } from './scenes';

	type Props = {
		type: DemoType;
		view: ScreenView;
		title: string;
		lead: string;
		/** Typed text (text, neogram) or URL (redirect). */
		text?: string;
		showCaret?: boolean;
		/** File or image has been picked. */
		picked?: boolean;
		pressed?: 'create' | 'copy' | 'action' | null;
		loading?: boolean;
		copied?: boolean;
		/** Content on the recipient's page (scrambled while it decrypts). */
		revealText?: string;
		/** 0 → 1 download progress (file). */
		progress?: number;
		/** Seconds left on the destruction timer (snap, neogram). */
		countdown?: number | null;
		/** 1 → 0: time left on the neogram's countdown bar. */
		remaining?: number;
		/** 0 → 1: the neogram's closing line types out. */
		outro?: number;
		/** 0 → 1: the revealed secret burns away. */
		burn?: number;
		/** Secret Request: the responder's typed answer. */
		answer?: string;
		/** Secret Request: the response is being submitted. */
		sending?: boolean;
		/** Secret Request: the requester's browser is decrypting the response. */
		decrypting?: boolean;
		createEl?: HTMLElement | null;
		copyEl?: HTMLElement | null;
		actionEl?: HTMLElement | null;
		dropEl?: HTMLElement | null;
	};

	let {
		type,
		view,
		title,
		lead,
		text = '',
		showCaret = false,
		picked = false,
		pressed = null,
		loading = false,
		copied = false,
		revealText = '',
		progress = 0,
		countdown = null,
		remaining = 1,
		outro = 0,
		burn = 0,
		answer = '',
		sending = false,
		decrypting = false,
		createEl = $bindable(null),
		copyEl = $bindable(null),
		actionEl = $bindable(null),
		dropEl = $bindable(null)
	}: Props = $props();

	const hasTimer = $derived(type === SecretType.SNAP || type === SecretType.NEOGRAM);
	// The neogram reveal is a full-screen page without the site header (see neogram-revelation.svelte).
	const isNeogram = $derived(type === SecretType.NEOGRAM && view === 'reveal');
	const outroText = $derived.by(() => {
		const line = m.red_glad_samuel_grip();
		return line.slice(0, Math.round(line.length * outro));
	});
	const isRequest = $derived(type === REQUEST);
	const shareUrl = $derived(
		isRequest ? 'https://scrt.link/r/3f9ac81e#Lq7xRm2Y' : 'https://scrt.link/s#2Bq9xW7hTn4kVpR'
	);
	const domain = $derived.by(() => {
		switch (view) {
			case 'visited':
				return new URL(demoUrl).host;
			case 'compose':
			case 'link':
				return `scrt.link/${type}`;
			case 'respond':
				return 'scrt.link/r/3f9ac81e#Lq7x';
			case 'inbox':
				return 'scrt.link/account/requests';
			default:
				return 'scrt.link/s#2Bq9xW7hTn4k';
		}
	});
</script>

{#snippet ember(k: number)}
	{#if k > 0}
		<div class="embers" style="opacity:{Math.sin(k * Math.PI)}">
			{#each Array.from({ length: 14 }, (_, i) => i) as i (i)}
				<span
					style="left:{8 + ((i * 37) % 84)}%; transform:translateY({-k *
						(40 + ((i * 23) % 60))}px) scale({1 - k * 0.6})"
				></span>
			{/each}
		</div>
	{/if}
{/snippet}

{#snippet photo()}
	<svg viewBox="0 0 300 200" class="photo" preserveAspectRatio="xMidYMid slice">
		<defs>
			<linearGradient id="demo-sky" x1="0" y1="0" x2="0" y2="1">
				<stop offset="0" stop-color="#f6b58f" />
				<stop offset="1" stop-color="#f7e0c4" />
			</linearGradient>
		</defs>
		<rect width="300" height="200" fill="url(#demo-sky)" />
		<circle cx="210" cy="78" r="26" fill="#fdf1dc" />
		<path d="M0 150 L70 80 L120 125 L170 70 L240 135 L300 100 L300 200 L0 200 Z" fill="#5b8392" />
		<path d="M0 175 L90 120 L160 165 L230 125 L300 160 L300 200 L0 200 Z" fill="#172941" />
	</svg>
{/snippet}

<div class="screen">
	<div class="statusbar">
		<span>9:41</span>
		<span class="dots"><i></i><i></i><i></i></span>
	</div>
	<div class="urlbar">
		<Lock class="h-3 w-3 shrink-0" />
		<span class="truncate">{domain}</span>
	</div>

	{#if view === 'visited'}
		<!-- The page the redirect lands on: a stand-in for a private meeting room. -->
		<div class="page visited">
			<div class="meeting">
				<Video class="h-8 w-8" />
				<span class="bar w-32"></span>
				<span class="bar w-20 opacity-60"></span>
			</div>
			<div class="tiles">
				<span></span><span></span><span></span><span></span>
			</div>
		</div>
	{:else if isNeogram}
		<div class="page neogram" style="opacity:{1 - burn}; filter:blur({burn * 8}px)">
			<div class="countdown" style="visibility:{countdown === null ? 'hidden' : 'visible'}">
				<span class="track"><span style="transform:scaleX({remaining})"></span></span>
				<span class="seconds">{countdown ?? ''}</span>
			</div>
			<p>{revealText}</p>
			{#if outroText}<p class="outro">{outroText}</p>{/if}
		</div>
	{:else}
		<div class="page">
			<header>
				<div class="logo">
					<Logo class="h-7 w-7" />
					<span class="wordmark">scrt.link</span>
				</div>
				<span class="mode"><Sun class="h-3.5 w-3.5" /></span>
			</header>

			{#if view === 'destroyed'}
				<div class="card destroyed">
					<Flame class="h-6 w-6" />
					<p>{m.pretty_swift_parrot_ask()}</p>
				</div>
			{:else if view === 'respond'}
				<!-- The responder's page (/r/…): the requester's note, then the encrypted reply form. -->
				<p class="title">{m.brave_kind_lamb_give()}</p>
				<p class="lead">{m.warm_safe_dove_tell()}</p>
				<div class="card">
					<p class="note">{revealText}</p>
					<div class="field short">
						{#if answer}
							<span class="value">{answer}</span>
						{:else}
							<span class="placeholder">{m.pale_soft_wren_hint()}</span>
						{/if}
						<span class="caret" class:on={showCaret}></span>
					</div>
					<span
						class="btn primary block"
						class:is-pressed={pressed === 'action'}
						bind:this={actionEl}
					>
						{#if sending}<span class="spinner"></span>{:else}<Send
								class="h-3.5 w-3.5"
							/>{m.bold_true_ram_send()}{/if}
					</span>
				</div>
			{:else if view === 'inbox'}
				<!-- Back in the requester's account: the response decrypts with their key. -->
				<p class="title">{m.safe_deep_wolf_read()}</p>
				<p class="lead">{m.secret_demo_request_received()}</p>
				<div class="card reveal">
					<p
						class="muted mb-2 flex items-center gap-2"
						style:visibility={decrypting ? 'visible' : 'hidden'}
					>
						<span class="spinner small"></span>{m.slow_calm_newt_spin()}
					</p>
					<p class="secret">{revealText}</p>
					<div class="actions">
						<span class="btn primary"
							><Copy class="h-3.5 w-3.5" />{m.knotty_fuzzy_scallop_fall()}</span
						>
					</div>
				</div>
			{:else if view === 'reveal'}
				<p class="title">{m.each_light_mare_bump()}</p>
				<p class="lead">{m.warm_clean_horse_seek()}</p>

				{#if type === SecretType.SNAP}
					<div class="card snap" style="opacity:{1 - burn}; filter:blur({burn * 10}px)">
						{@render photo()}
						{#if countdown !== null}
							<span class="timer light">{countdown}</span>
						{/if}
					</div>
				{:else if type === SecretType.FILE}
					<div class="card reveal" style="opacity:{1 - burn}; transform:scale({1 - burn * 0.06})">
						<div class="file-row">
							<FileText class="h-8 w-8 shrink-0" />
							<div class="min-w-0">
								<p class="truncate font-medium">{revealText}</p>
								<p class="muted">{demoFile.size}</p>
							</div>
						</div>
						<div class="progress"><span style="transform:scaleX({progress})"></span></div>
						<div class="actions">
							<span
								class="btn primary"
								class:is-pressed={pressed === 'action'}
								bind:this={actionEl}
							>
								{#if progress >= 1}<Check class="h-3.5 w-3.5" />{:else}<Download
										class="h-3.5 w-3.5"
									/>{/if}
								{m.flat_warm_resp_download_attachment()}
							</span>
						</div>
					</div>
				{:else if type === SecretType.REDIRECT}
					<div class="card reveal">
						<p class="muted mb-2 flex items-center gap-2">
							<span class="spinner small"></span>{m.secret_demo_redirecting()}
						</p>
						<p class="secret url">{revealText}</p>
					</div>
				{:else}
					<div class="card reveal" style="opacity:{1 - burn}; transform:scale({1 - burn * 0.06})">
						<p class="secret" style="filter:blur({burn * 6}px)">{revealText}</p>
						<div class="actions">
							<span class="btn ghost" class:is-pressed={pressed === 'action'} bind:this={actionEl}>
								<Flame class="h-3.5 w-3.5" />{m.left_cool_raven_zap()}
							</span>
							<span class="btn primary"
								><Copy class="h-3.5 w-3.5" />{m.knotty_fuzzy_scallop_fall()}</span
							>
						</div>
					</div>
				{/if}
				{@render ember(burn)}
			{:else}
				<p class="title">{title}</p>
				<p class="lead">{lead}</p>

				{#if view === 'link'}
					<div class="card link">
						<Check class="check h-6 w-6" />
						<h2>{isRequest ? m.proud_vivid_hawk_cheer() : m.fluffy_vivid_mare_flow()}</h2>
						<p class="url">{shareUrl}</p>
						<p class="muted">{m.real_actual_cockroach_type({ time: '24h' })}</p>
						<div class="actions">
							<span class="btn ghost"
								><Share2 class="h-3.5 w-3.5" />{m.careful_bald_frog_harbor()}</span
							>
							<span class="btn primary" class:is-pressed={pressed === 'copy'} bind:this={copyEl}>
								{#if copied}<Check class="h-3.5 w-3.5" />{:else}<Copy class="h-3.5 w-3.5" />{/if}
								{m.knotty_fuzzy_scallop_fall()}
							</span>
						</div>
					</div>
				{:else}
					<div class="card">
						{#if type === SecretType.FILE || type === SecretType.SNAP}
							{#if picked}
								<div class="picked">
									{#if type === SecretType.SNAP}
										<span class="thumb">{@render photo()}</span>
										<span class="truncate">{demoFile.image}</span>
									{:else}
										<FileText class="h-6 w-6 shrink-0" />
										<span class="truncate">{demoFile.name}</span>
									{/if}
									<span class="muted ms-auto shrink-0">{demoFile.size}</span>
								</div>
							{:else}
								<div class="dropzone" bind:this={dropEl}>
									<UploadCloud class="h-6 w-6" />
									<span>
										{type === SecretType.SNAP
											? m.jolly_whole_hyena_slurp()
											: m.ideal_jumpy_lionfish_scold()}
									</span>
								</div>
							{/if}
						{:else}
							<div class="field" class:single={type === SecretType.REDIRECT}>
								{#if text}
									<span class="value">{text}</span>
								{:else}
									<span class="placeholder">
										{type === SecretType.REDIRECT
											? 'https://'
											: isRequest
												? m.grand_male_jackal_persist()
												: m.tiny_mean_marmot_cheer()}
									</span>
								{/if}
								<span class="caret" class:on={showCaret}></span>
							</div>
						{/if}

						{#if hasTimer}
							<div class="timer-field">
								<span>{m.due_super_halibut_snap()}</span>
								<span class="input">{demoTimer}</span>
							</div>
						{/if}

						<span
							class="btn primary block"
							class:is-pressed={pressed === 'create'}
							bind:this={createEl}
						>
							{#if loading}<span class="spinner"
								></span>{:else if isRequest}{m.keen_bold_falcon_send()}{:else}{m.lazy_mealy_vole_harbor()}{/if}
						</span>
					</div>
				{/if}
			{/if}
		</div>
	{/if}
</div>

<style>
	.screen {
		--d-bg: hsl(38 37% 97%);
		--d-fg: hsl(217 51% 12%);
		--d-primary: #172941;
		--d-card: #fff;
		--d-border: hsl(38 15% 84%);
		--d-muted: hsl(217 20% 40%);
		/* The scrt.link logo SVG reads these directly. */
		--color-primary: var(--d-primary);
		--color-accent: hsl(0, 69%, 52%);
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		background: var(--d-bg);
		color: var(--d-fg);
		font-size: 14px;
		line-height: 1.45;
		transition:
			background-color 0.3s ease,
			color 0.3s ease;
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
		position: relative;
		padding: 18px 20px;
	}
	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		height: 40px;
		/* Room below the header, so short pages sit closer to the middle of the screen. */
		margin-bottom: 48px;
	}
	.logo {
		display: flex;
		align-items: center;
		gap: 6px;
		height: 30px;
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
	}
	.field {
		position: relative;
		height: 104px;
		padding: 9px 11px;
		border: 1.5px solid var(--d-primary);
		border-radius: 6px;
		background: var(--d-bg);
		overflow-wrap: anywhere;
	}
	.field.single {
		height: auto;
		min-height: 42px;
	}
	.field.short {
		height: 64px;
		margin-bottom: 12px;
	}
	.note {
		min-height: 44px;
		margin-bottom: 12px;
		padding: 10px 12px;
		border-radius: 6px;
		font-size: 13.5px;
		background: oklch(from var(--d-fg) l c h / 0.06);
		overflow-wrap: anywhere;
	}
	.placeholder,
	.muted {
		color: var(--d-muted);
	}
	.muted {
		font-size: 12px;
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
	.dropzone {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 8px;
		height: 104px;
		padding: 10px;
		border: 1.5px dashed var(--d-border);
		border-radius: 6px;
		text-align: center;
		font-size: 12.5px;
		color: var(--d-muted);
	}
	.picked {
		display: flex;
		align-items: center;
		gap: 10px;
		height: 104px;
		padding: 0 12px;
		border: 1.5px solid var(--d-primary);
		border-radius: 6px;
		font-size: 13px;
		font-weight: 500;
		animation: pop 0.35s ease;
	}
	.thumb {
		display: block;
		flex-shrink: 0;
		width: 56px;
		height: 56px;
		overflow: hidden;
		border-radius: 6px;
	}
	.thumb :global(svg) {
		width: 100%;
		height: 100%;
	}
	@keyframes pop {
		from {
			transform: scale(0.94);
			opacity: 0;
		}
	}
	.timer-field {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin-top: 10px;
		font-size: 12.5px;
	}
	.timer-field .input {
		width: 64px;
		padding: 4px 8px;
		border: 1px solid var(--d-border);
		border-radius: 6px;
		background: var(--d-bg);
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
			filter 0.12s ease;
	}
	.btn.block {
		display: flex;
		width: 100%;
		margin-top: 12px;
	}
	.btn.primary {
		background: var(--d-primary);
		color: #fff;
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
	.spinner.small {
		width: 12px;
		height: 12px;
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
		overflow-wrap: anywhere;
	}
	.secret.url {
		min-height: 0;
		white-space: normal;
	}
	.file-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.progress {
		height: 4px;
		margin-top: 16px;
		overflow: hidden;
		border-radius: 2px;
		background: oklch(from var(--d-fg) l c h / 0.1);
	}
	.progress span {
		display: block;
		height: 100%;
		background: var(--d-primary);
		transform-origin: 0 50%;
	}
	.card.snap {
		padding: 0;
		overflow: hidden;
		aspect-ratio: 3 / 4;
	}
	.photo {
		display: block;
		width: 100%;
		height: 100%;
	}
	.timer {
		position: absolute;
		top: 12px;
		right: 12px;
		display: grid;
		place-items: center;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		border: 2px solid currentColor;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.timer.light {
		color: #fff;
		background: rgb(0 0 0 / 0.3);
	}
	.card.destroyed {
		margin-top: 72px;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 22px 18px;
		text-align: center;
		color: var(--d-muted);
		animation: pop 0.35s ease;
	}
	.card.destroyed :global(svg) {
		color: hsl(0 69% 52%);
	}
	.neogram {
		height: calc(100% - 68px);
		padding-top: 22px;
		font-size: 17px;
		line-height: 1.5;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.countdown {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-bottom: 18px;
		font-size: 13px;
		font-variant-numeric: tabular-nums;
	}
	.countdown .track {
		flex: 1;
		height: 4px;
	}
	.countdown .track span {
		display: block;
		height: 100%;
		background: var(--d-primary);
		transform-origin: 0 50%;
	}
	.countdown .seconds {
		min-width: 1ch;
		text-align: right;
	}
	.outro {
		margin-top: 16px;
	}
	.visited {
		height: calc(100% - 68px);
		background: #1d2330;
		color: #cfd6e4;
	}
	.meeting {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 10px;
		padding: 40px 0 28px;
	}
	.bar {
		display: block;
		height: 10px;
		border-radius: 5px;
		background: currentColor;
		opacity: 0.35;
	}
	.tiles {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: 10px;
	}
	.tiles span {
		aspect-ratio: 4 / 3;
		border-radius: 10px;
		background: #2c3446;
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
