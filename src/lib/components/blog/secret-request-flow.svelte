<!--
	Blog illustration: the full round trip of a secret request, as a sequence
	diagram with three lanes (requester's browser, server, responder's browser).
	Lanes sit side by side from `lg` up and stack into one column below that.
	Static markup only, so it renders inside a server-rendered mdsvex post.
	Layout mirrors secret-link-flow.svelte.
-->
<script lang="ts">
	import { ArrowDown, ArrowLeft, ArrowRight, BellRing, Laptop, Server } from '@lucide/svelte';
	import type { Component } from 'svelte';

	import { cn } from '#lib/client/utils.ts';

	type Lane = 'requester' | 'server' | 'responder';

	const laneLabel: Record<Lane, string> = {
		requester: 'Your browser',
		server: 'scrt.link server',
		responder: "Responder's browser"
	};

	// Shared by every row so lanes and arrow gutters line up across rows.
	const cols = 'lg:grid-cols-[1fr_5.5rem_1fr_5.5rem_1fr]';
</script>

{#snippet card(lane: Lane, steps: { n?: number; Icon?: Component; title: string; text: string }[])}
	<div
		class={cn(
			'rounded-lg border px-3 py-2.5 shadow-sm',
			lane === 'server' ? 'border-primary/30 bg-card' : 'border-border bg-card'
		)}
	>
		<p
			class="text-muted-foreground mb-1.5 text-[11px] font-semibold tracking-wide uppercase lg:hidden"
		>
			{laneLabel[lane]}
		</p>
		<ol class="space-y-1.5">
			{#each steps as { n, Icon, title, text } (title)}
				<li class="flex gap-2.5">
					{#if n}
						<span
							class="bg-primary text-primary-foreground mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-semibold"
						>
							{n}
						</span>
					{:else if Icon}
						<span class="bg-muted mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full">
							<Icon class="text-muted-foreground h-3.5 w-3.5" />
						</span>
					{/if}
					<p class="min-w-0 text-sm leading-6">
						<span class="font-semibold">{title}</span>
						<span class="text-muted-foreground">{text}</span>
					</p>
				</li>
			{/each}
		</ol>
	</div>
{/snippet}

{#snippet arrow(direction: 'right' | 'left', label: string, accent = false)}
	<div class="flex flex-col items-center justify-center gap-0.5 py-0.5 lg:py-0">
		<span
			class={cn(
				'rounded-full border px-2 py-0.5 text-center font-mono text-[11px] leading-4',
				accent ? 'border-accent/40 bg-accent/5 text-accent' : 'border-border bg-card'
			)}
		>
			{label}
		</span>
		<ArrowDown class="text-muted-foreground h-4 w-4 lg:hidden" />
		{#if direction === 'right'}
			<ArrowRight class="text-muted-foreground hidden h-4 w-4 lg:block" />
		{:else}
			<ArrowLeft class="text-muted-foreground hidden h-4 w-4 lg:block" />
		{/if}
	</div>
{/snippet}

<!--
	Wider than the text column and centered on the page (see secret-link-flow.svelte
	for why the offset is taken from the page container, not the column).
-->
<figure
	class="not-prose my-8"
	style:--w="min(60rem, calc(100vw - 2.4rem))"
	style:width="var(--w)"
	style:margin-left="calc((min(48rem, 100vw) - 2.8rem - var(--w)) / 2)"
	aria-label="How a secret request is created, answered and read"
>
	<div class="bg-muted/60 border-border relative rounded-xl border p-3 lg:p-4">
		<!-- Lane backgrounds (side-by-side layout only) -->
		<div
			class={cn('pointer-events-none absolute inset-3 hidden gap-0 lg:inset-4 lg:grid', cols)}
			aria-hidden="true"
		>
			<div class="bg-background/70 rounded-lg"></div>
			<div></div>
			<div class="bg-primary/10 rounded-lg"></div>
			<div></div>
			<div class="bg-background/70 rounded-lg"></div>
		</div>

		<div class="relative space-y-2 lg:space-y-2.5 lg:p-2">
			<!-- Lane headers -->
			<div class={cn('hidden items-center pb-0.5 lg:grid', cols)}>
				<p class="flex items-center justify-center gap-2 text-sm font-semibold">
					<Laptop class="text-muted-foreground h-4 w-4" />{laneLabel.requester}
				</p>
				<span></span>
				<p class="flex items-center justify-center gap-2 text-sm font-semibold">
					<Server class="text-muted-foreground h-4 w-4" />{laneLabel.server}
				</p>
				<span></span>
				<p class="flex items-center justify-center gap-2 text-sm font-semibold">
					<Laptop class="text-muted-foreground h-4 w-4" />{laneLabel.responder}
				</p>
			</div>

			<!-- 1–3: create the request -->
			<div class={cn('grid items-center gap-2 lg:gap-0', cols)}>
				{@render card('requester', [
					{ n: 1, title: 'Generate a key pair:', text: 'RSA-2048, new for each request.' },
					{ n: 2, title: 'Lock the private key', text: 'with your Master Key.' },
					{ n: 3, title: 'Encrypt your note', text: 'with a random key.' }
				])}
				{@render arrow('right', 'public + locked keys')}
				{@render card('server', [
					{
						Icon: Server,
						title: 'Stored:',
						text: 'public key, locked private key, encrypted note. Nothing it can open.'
					}
				])}
				<span class="hidden lg:block"></span>
				<span class="hidden lg:block"></span>
			</div>

			<!-- 4–5: the link travels past the server -->
			<div class={cn('grid items-center gap-2 lg:gap-0', cols)}>
				{@render card('requester', [
					{ n: 4, title: 'Share the link', text: 'via chat, email or SMS.' }
				])}
				<div class="flex flex-col items-center justify-center gap-1 lg:col-span-3 lg:px-2">
					<span
						class="border-accent/40 bg-accent/5 text-accent rounded-full border px-2.5 py-0.5 text-center text-[11px] leading-4 font-medium"
					>
						The note key travels inside the link, never via the server
					</span>
					<ArrowDown class="text-accent h-4 w-4 lg:hidden" />
					<span
						class="border-accent/60 hidden h-0 w-full border-t-2 border-dashed lg:block"
						aria-hidden="true"
					></span>
				</div>
				{@render card('responder', [
					{ n: 5, title: 'Open the link:', text: 'note decrypted with the key from the #.' }
				])}
			</div>

			<!-- 6–8: answer, encrypted for the requester only -->
			<div class={cn('grid items-center gap-2 lg:gap-0', cols)}>
				<span class="hidden lg:block"></span>
				<span class="hidden lg:block"></span>
				<div class="max-lg:order-3">
					{@render card('server', [
						{
							n: 8,
							title: 'Store once:',
							text: 'the first answer wins. You get a notification.'
						}
					])}
				</div>
				<div class="max-lg:order-2">{@render arrow('left', 'ciphertext + locked key')}</div>
				<div class="max-lg:order-1">
					{@render card('responder', [
						{ n: 6, title: 'Encrypt the answer', text: 'with a fresh AES-256 key.' },
						{ n: 7, title: 'Lock that key', text: 'with your public key.' }
					])}
				</div>
			</div>

			<!-- 9: read it -->
			<div class={cn('grid items-center gap-2 lg:gap-0', cols)}>
				<div class="max-lg:order-3">
					{@render card('requester', [
						{ n: 9, title: 'Unlock and decrypt', text: 'with your password, locally.' }
					])}
				</div>
				<div class="max-lg:order-2">{@render arrow('left', 'ciphertext + locked keys')}</div>
				<div class="max-lg:order-1">
					{@render card('server', [
						{
							Icon: BellRing,
							title: 'Waiting for you:',
							text: 'still sealed, deleted after 30 days.'
						}
					])}
				</div>
				<span class="hidden lg:block"></span>
				<span class="hidden lg:block"></span>
			</div>
		</div>
	</div>
	<figcaption class="text-muted-foreground mt-3 text-center text-sm">
		The responder can lock the box, but only your password can open it again.
	</figcaption>
</figure>
