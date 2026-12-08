<!--
	Blog illustration: the chain of keys a requester walks down to read a
	response. Each key unlocks the next; only the first one (the password)
	is never stored anywhere. Static markup only, so it renders inside a
	server-rendered mdsvex post and follows the theme.
-->
<script lang="ts">
	import { ArrowDown, Brain, FileText, Key, KeyRound, LockKeyhole } from '@lucide/svelte';
	import type { Component } from 'svelte';

	type Link = {
		Icon: Component;
		name: string;
		detail: string;
		where: string;
		accent?: boolean;
	};

	const chain: Link[] = [
		{
			Icon: Brain,
			name: 'Your password',
			detail: 'PBKDF2-SHA-256, 600,000 iterations',
			where: 'Only in your head',
			accent: true
		},
		{
			Icon: KeyRound,
			name: 'Master Key',
			detail: 'AES-256-GCM',
			where: 'Stored locked · in memory while signed in'
		},
		{
			Icon: Key,
			name: 'Request private key',
			detail: 'RSA-2048 (OAEP)',
			where: 'Stored locked by the Master Key'
		},
		{
			Icon: LockKeyhole,
			name: 'Response key',
			detail: 'AES-256-GCM, one per response',
			where: 'Stored locked by the public key'
		},
		{
			Icon: FileText,
			name: 'The response',
			detail: 'Text, files, or both',
			where: 'Stored encrypted'
		}
	];
</script>

<figure class="not-prose my-10" aria-label="The chain of keys that protects a response">
	<div class="bg-muted/60 border-border rounded-xl border p-4 sm:p-6">
		<ol class="mx-auto max-w-md">
			{#each chain as { Icon, name, detail, where, accent }, i (name)}
				<li>
					<div
						class={[
							'flex items-center gap-3 rounded-lg border p-3 shadow-sm',
							accent ? 'border-accent/40 bg-accent/5' : 'border-border bg-card'
						]}
					>
						<span
							class={[
								'grid h-10 w-10 shrink-0 place-items-center rounded-md',
								accent ? 'bg-accent/10' : 'bg-muted'
							]}
						>
							<Icon class={['h-5 w-5', accent ? 'text-accent' : 'text-muted-foreground']} />
						</span>
						<div class="min-w-0 flex-1">
							<p class="text-sm font-semibold">{name}</p>
							<p class="text-muted-foreground font-mono text-xs">{detail}</p>
							<p
								class={[
									'mt-0.5 text-xs sm:hidden',
									accent ? 'text-accent' : 'text-muted-foreground'
								]}
							>
								{where}
							</p>
						</div>
						<p
							class={[
								'hidden max-w-[11rem] text-right text-xs sm:block',
								accent ? 'text-accent font-semibold' : 'text-muted-foreground'
							]}
						>
							{where}
						</p>
					</div>
					{#if i < chain.length - 1}
						<p
							class="text-muted-foreground flex items-center justify-center gap-1.5 py-1.5 text-xs"
						>
							<ArrowDown class="h-3.5 w-3.5" /> unlocks
						</p>
					{/if}
				</li>
			{/each}
		</ol>
	</div>
	<figcaption class="text-muted-foreground mt-3 text-center text-sm">
		Every key below the password is stored only in locked form. Remove the password and the chain
		can't be opened.
	</figcaption>
</figure>
