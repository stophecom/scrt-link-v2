<script lang="ts">
	import { Trash } from '@lucide/svelte';
	import type { Snippet } from 'svelte';

	import Button from '#lib/components/ui/button/button.svelte';
	import { buttonVariants } from '#lib/components/ui/button/index.ts';
	import Card from '#lib/components/ui/card/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import { type ApiKeyScope, apiKeyStatus } from '#lib/data/api-keys.ts';
	import { formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { enhance } from '$app/forms';

	import { apiKeyScopeLabel } from './api-key-labels.ts';

	// The list shape of #lib/server/api-keys (never the key or its hash).
	type ApiKeyItem = {
		id: string;
		description: string | null;
		keyHint: string | null;
		scopes: ApiKeyScope[];
		organizationId: string | null;
		createdAt: Date;
		expiresAt: Date | null;
		lastUsedAt: Date | null;
		creatorEmail: string | null;
		creatorName: string | null;
	};

	type Props = {
		title: string;
		apiKeys: ApiKeyItem[];
		/** Organization keys are shared, so say who created each one. */
		showCreator?: boolean;
		/** Notes above the list, e.g. the organization's domain restriction. */
		children?: Snippet;
		class?: string;
	};

	let { title, apiKeys, showCreator = false, children, class: className }: Props = $props();

	let isConfirmationDialogOpen = $state(false);
	let selectedKeyForDeletion = $state<ApiKeyItem | null>(null);
</script>

<Card class={className} {title}>
	{@render children?.()}

	{#if apiKeys.length}
		<ul class="grid gap-3">
			{#each apiKeys as item (item.id)}
				{@const isExpired = apiKeyStatus(item.expiresAt) === 'expired'}
				<li
					class="bg-background/60 border-border flex flex-wrap items-start justify-between gap-3 border p-3 px-4 sm:flex-nowrap"
					class:opacity-70={isExpired}
				>
					<div class="grid min-w-0 flex-1 gap-1.5">
						<div class="flex flex-wrap items-center gap-2">
							<span class="truncate font-medium">{item.description}</span>
							<code class="text-muted-foreground text-xs">{item.keyHint ?? 'ak_…'}</code>
							{#if isExpired}
								<span
									class="border-destructive/50 text-destructive rounded-sm border px-1.5 text-xs"
								>
									{m.api_key_expired()}
								</span>
							{/if}
						</div>
						<div class="flex flex-wrap gap-1">
							{#each item.scopes as scope (scope)}
								<span
									class="bg-muted text-muted-foreground rounded-sm px-1.5 py-0.5 text-xs"
									title={scope}
								>
									{apiKeyScopeLabel(scope)}
								</span>
							{/each}
						</div>
						<p class="text-muted-foreground text-xs">
							{m.api_key_created_at({ date: formatDate(item.createdAt) })}
							{#if showCreator && (item.creatorName || item.creatorEmail)}
								· {m.api_key_created_by({ name: item.creatorName || item.creatorEmail || '' })}
							{/if}
							·
							{#if !item.expiresAt}
								{m.api_key_never_expires()}
							{:else if isExpired}
								{m.api_key_expired_at({ date: formatDate(item.expiresAt) })}
							{:else}
								{m.api_key_expires_at({ date: formatDate(item.expiresAt) })}
							{/if}
							·
							{item.lastUsedAt
								? m.api_key_last_used({ date: formatDate(item.lastUsedAt) })
								: m.api_key_never_used()}
						</p>
					</div>

					<Button
						variant="ghost"
						class="text-destructive shrink-0"
						onclick={() => {
							selectedKeyForDeletion = item;
							isConfirmationDialogOpen = true;
						}}
					>
						<Trash class="me-2 h-4 w-4" />{m.tense_spicy_jannes_hug()}
					</Button>
				</li>
			{/each}
		</ul>
	{:else}
		<p class="text-muted-foreground text-sm">
			{m.dry_tame_warthog_hurl()}
		</p>
	{/if}
</Card>

<Dialog.Root bind:open={isConfirmationDialogOpen}>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m.soft_aloof_barbel_splash()}</Dialog.Title>
			<Dialog.Description>
				<Markdown
					format
					markdown={m.firm_zippy_warthog_chop({
						description: selectedKeyForDeletion?.description || ''
					})}
				/>
			</Dialog.Description>
		</Dialog.Header>
		<Dialog.Footer>
			<Dialog.Close class={buttonVariants({ variant: 'outline' })}>
				{m.big_due_warthog_rest()}
			</Dialog.Close>
			<form
				method="post"
				use:enhance
				action="?/revokeAPIToken"
				onsubmit={() => (isConfirmationDialogOpen = false)}
			>
				<input type="hidden" name="keyId" value={selectedKeyForDeletion?.id} />
				{#if selectedKeyForDeletion?.organizationId}
					<input
						type="hidden"
						name="organizationId"
						value={selectedKeyForDeletion.organizationId}
					/>
				{/if}
				<Button type="submit" variant="destructive" class="max-sm:mb-2">
					{m.tense_spicy_jannes_hug()}
				</Button>
			</form>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
