<script lang="ts">
	import { Check, KeyRound, Link, Lock, Server } from '@lucide/svelte';
	import { onMount } from 'svelte';

	import { cn } from '#lib/client/utils.ts';
	import { m } from '#lib/paraglide/messages.js';

	import { easeInOut, prog, scramble, typed } from '../white-label-demo/timeline';

	type Props = { class?: string };
	let { class: className = '' }: Props = $props();

	// One loop, in seconds. Every visual is derived from `t`.
	const DURATION = 10;
	/** Still frame for reduced motion: everything in place. */
	const POSTER = 8;

	const secret = $derived(m.secret_demo_text_secret());
	const KEY = 'DjPkmhBaXm9D936F4PyUQYhH4';
	const CIPHER = 'U2FsdGVkX1+9vQ4mK0pZr7wLx3';

	let t = $state(0);
	let el: HTMLDivElement | undefined = $state();

	onMount(() => {
		if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
			t = POSTER;
			return;
		}
		let inView = false;
		const io = new IntersectionObserver(([entry]) => (inView = entry.isIntersecting), {
			threshold: 0.3
		});
		if (el) io.observe(el);

		let raf = 0;
		let last = performance.now();
		const tick = (now: number) => {
			const dt = Math.min(0.1, (now - last) / 1000);
			last = now;
			if (inView && document.visibilityState === 'visible') t = (t + dt) % DURATION;
			raf = requestAnimationFrame(tick);
		};
		raf = requestAnimationFrame(tick);
		return () => {
			cancelAnimationFrame(raf);
			io.disconnect();
		};
	});

	const seed = $derived(Math.floor(t * 18));
	const scene = $derived({
		// 1. Type the secret.
		plain: typed(secret, t, 0.3, 1.6),
		caret: t > 0.2 && t < 3.0,
		// 2. A random key is created in the browser.
		keyIn: easeInOut(prog(t, 1.9, 2.3)),
		key: scramble(KEY, prog(t, 2.0, 2.8), seed),
		// 3. The secret is encrypted in place.
		encrypting: t >= 3.0,
		cipher: scramble(CIPHER, prog(t, 3.0, 3.9), seed),
		statusIn: easeInOut(prog(t, 3.6, 4.0)),
		// 4. Only the ciphertext travels to the server.
		packet: easeInOut(prog(t, 4.3, 5.4)),
		packetOn: t >= 4.3 && t < 5.5,
		stored: t >= 5.4,
		// 5. The key chip becomes the link to share: the key sits after the #.
		linking: t >= 5.9,
		prefix: typed('https://scrt.link/s#', t, 5.9, 6.8),
		labelIn: 1 - easeInOut(prog(t, 5.7, 6.1)),
		// Fade out before the loop restarts.
		fade: 1 - easeInOut(prog(t, DURATION - 0.5, DURATION))
	});
</script>

<!-- Stacked: server on top, browser below; only ciphertext travels up the wire. -->
<div
	bind:this={el}
	aria-hidden="true"
	class={cn('mx-auto flex w-full max-w-lg flex-col', className)}
	style="opacity:{scene.fade}"
>
	<!-- Server: same width as the browser window -->
	<div class="border-border bg-card flex items-center gap-4 rounded-lg border px-5 py-4 shadow-sm">
		<span class="bg-muted grid h-10 w-10 shrink-0 place-items-center rounded-md">
			<Server class="text-muted-foreground h-5 w-5" />
		</span>
		<div class="min-w-0 flex-1">
			<p class="text-sm font-semibold">{m.e2e_demo_server_title()}</p>
			<p class="text-muted-foreground text-xs">{m.e2e_demo_server_note()}</p>
		</div>
		<span
			class="bg-muted text-muted-foreground flex max-w-[45%] items-center gap-1 truncate rounded px-2 py-1 font-mono text-[11px] transition-opacity duration-300"
			style="opacity:{scene.stored ? 1 : 0.3}"
		>
			{#if scene.stored}<Lock class="h-3 w-3 shrink-0" />{/if}
			<span class="truncate">{scene.stored ? CIPHER : '—'}</span>
		</span>
	</div>

	<!-- Wire -->
	<div class="relative mx-auto h-14 w-px">
		<span class="wire-line"></span>
		{#if scene.packetOn}
			<span class="packet bg-primary text-primary-foreground" style="--p:{scene.packet}">
				<Lock class="h-3 w-3" />
			</span>
		{/if}
	</div>

	<!-- Browser window -->
	<div class="border-border bg-card overflow-hidden rounded-lg border shadow-lg">
		<div class="border-border flex items-center gap-3 border-b px-3 py-2">
			<span class="flex gap-1.5">
				<i class="bg-border h-2.5 w-2.5 rounded-full"></i>
				<i class="bg-border h-2.5 w-2.5 rounded-full"></i>
				<i class="bg-border h-2.5 w-2.5 rounded-full"></i>
			</span>
			<span
				class="bg-muted flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2.5 py-1 font-mono text-xs"
			>
				<Lock class="text-muted-foreground h-3 w-3 shrink-0" />
				<span class="truncate">scrt.link</span>
			</span>
		</div>

		<div class="flex flex-col gap-4 p-5 sm:p-6">
			<!-- Secret: plaintext, then ciphertext -->
			<div
				class={cn(
					'flex min-h-11 items-center gap-2 rounded-md border px-3 py-2 font-mono text-sm transition-colors duration-300',
					scene.encrypting ? 'border-border bg-muted' : 'border-primary'
				)}
			>
				{#if scene.encrypting}
					<Lock class="text-primary h-4 w-4 shrink-0" />
					<span class="text-muted-foreground break-all">{scene.cipher}</span>
				{:else}
					<span class="break-all">{scene.plain}</span>
					<span class="caret bg-foreground -ms-1.5 h-4 w-px" class:on={scene.caret}></span>
				{/if}
			</div>

			<!-- Key, created locally -->
			<div
				class="space-y-1 text-xs"
				style="opacity:{scene.keyIn}; transform:translateY({(1 - scene.keyIn) * 6}px)"
			>
				<span class="text-muted-foreground block" style="opacity:{scene.labelIn}">
					{m.e2e_demo_key_label()}
				</span>
				<span
					class={cn(
						'inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 font-mono transition-colors duration-500',
						scene.linking
							? 'border-border bg-background shadow-sm'
							: 'border-accent/40 bg-accent/5 text-accent'
					)}
				>
					{#if scene.linking}
						<Link class="text-muted-foreground h-3.5 w-3.5 shrink-0" />
					{:else}
						<KeyRound class="h-3.5 w-3.5 shrink-0" />
					{/if}
					<span class="break-all">
						{scene.prefix}<span class={scene.linking ? 'text-accent font-semibold' : ''}>
							{scene.key}
						</span>
					</span>
				</span>
			</div>

			<!-- Status -->
			<p
				class="text-muted-foreground flex items-center gap-1.5 text-xs"
				style="opacity:{scene.statusIn}"
			>
				<Check class="text-primary h-3.5 w-3.5" />
				{m.e2e_demo_encrypted()}
			</p>
		</div>
	</div>
</div>

<style>
	.caret {
		display: inline-block;
		opacity: 0;
	}
	.caret.on {
		opacity: 1;
	}
	.wire-line {
		position: absolute;
		inset: 0;
		background-image: linear-gradient(to bottom, var(--color-border) 50%, transparent 50%);
		background-size: 1px 6px;
	}
	/* Travels up, from the browser to the server. */
	.packet {
		position: absolute;
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: 999px;
		left: 50%;
		top: calc((1 - var(--p)) * 100%);
		translate: -50% -50%;
	}
</style>
