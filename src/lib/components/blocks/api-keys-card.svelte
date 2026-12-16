<script lang="ts">
	import Building2 from '@lucide/svelte/icons/building-2';
	import Code from '@lucide/svelte/icons/code';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Plus from '@lucide/svelte/icons/plus';
	import Trash from '@lucide/svelte/icons/trash-2';
	import TriangleAlert from '@lucide/svelte/icons/triangle-alert';
	import User from '@lucide/svelte/icons/user';
	import type { Infer, SuperValidated } from 'sveltekit-superforms';

	import ApiTokenForm, { type ApiKeyFormOwner } from '#lib/components/forms/api-token-form.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import { buttonVariants } from '#lib/components/ui/button/index.ts';
	import Card from '#lib/components/ui/card/index.ts';
	import CopyButton from '#lib/components/ui/copy-button/index.ts';
	import * as Dialog from '#lib/components/ui/dialog/index.ts';
	import Input from '#lib/components/ui/input/input.svelte';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { type ApiKeyScope, apiKeyStatus } from '#lib/data/api-keys.ts';
	import { formatDate } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import type { ApiTokenFormSchema } from '#lib/validators/formSchemas.ts';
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

	type Owner = Omit<ApiKeyFormOwner, 'usedKeys'> & {
		hasApiAccess: boolean;
		keys: ApiKeyItem[];
	};

	type Props = {
		owners: Owner[];
		form: SuperValidated<Infer<ApiTokenFormSchema>>;
		/** Defaults to the description of personal keys. */
		description?: string;
		class?: string;
	};

	let { owners, form, description, class: className }: Props = $props();

	// Keys due within this many days are flagged, so they get replaced in time.
	const EXPIRING_SOON_DAYS = 14;
	const DAY = 86_400_000;

	const now = new Date();

	const usedKeys = (owner: Owner) =>
		owner.keys.filter((key) => apiKeyStatus(key.expiresAt, now) === 'active').length;

	const creatableOwners = $derived(
		owners
			.filter((owner) => owner.hasApiAccess)
			.map((owner) => ({ ...owner, usedKeys: usedKeys(owner) }))
	);
	const canCreate = $derived(creatableOwners.some((owner) => owner.usedKeys < owner.keyLimit));
	// Only users who manage an organization have keys of more than one owner.
	const showOwner = $derived(owners.length > 1);

	// Every key in one list, usable ones first, newest first.
	const rows = $derived(
		owners
			.flatMap((owner) => owner.keys.map((key) => ({ ...key, ownerName: owner.name })))
			.sort((a, b) => {
				const expired = (row: ApiKeyItem) => apiKeyStatus(row.expiresAt, now) === 'expired';
				return (
					Number(expired(a)) - Number(expired(b)) || b.createdAt.getTime() - a.createdAt.getTime()
				);
			})
	);

	let isCreateOpen = $state(false);
	let createdApiKey = $state<{ token: string; description: string | null } | null>(null);

	let keyToRevoke = $state<ApiKeyItem | null>(null);

	const openCreate = () => {
		createdApiKey = null;
		isCreateOpen = true;
	};
</script>

{#snippet expiry(key: ApiKeyItem, labelled = false)}
	{@const status = apiKeyStatus(key.expiresAt, now)}
	{#if !key.expiresAt}
		<span class="text-muted-foreground">
			{labelled ? m.api_key_never_expires() : m.api_key_expiration_never()}
		</span>
	{:else if status === 'expired'}
		<span
			class="border-destructive/50 text-destructive bg-destructive/5 inline-flex rounded-sm border px-1.5 py-0.5 text-xs font-medium"
			title={formatDate(key.expiresAt)}
		>
			{m.api_key_expired()}
		</span>
	{:else if key.expiresAt.getTime() - now.getTime() < EXPIRING_SOON_DAYS * DAY}
		<span
			class="border-info/50 text-info bg-info/5 inline-flex rounded-sm border px-1.5 py-0.5 text-xs font-medium"
			title={formatDate(key.expiresAt)}
		>
			{m.api_key_expires_in_days({
				days: Math.max(1, Math.ceil((key.expiresAt.getTime() - now.getTime()) / DAY))
			})}
		</span>
	{:else if labelled}
		{m.api_key_expires_at({ date: formatDate(key.expiresAt) })}
	{:else}
		{formatDate(key.expiresAt)}
	{/if}
{/snippet}

<Card class={className}>
	<div class="mb-6 flex flex-wrap items-start justify-between gap-4">
		<div class="max-w-xl">
			<h2 class="mb-1 text-2xl font-semibold">{m.super_funny_jackal_pause()}</h2>
			<p class="text-muted-foreground text-sm">{description ?? m.api_keys_page_description()}</p>
		</div>
		<div class="flex flex-wrap gap-2">
			<Button variant="outline" href={localizeHref('/docs/authentication')}>
				<Code class="me-2 h-4 w-4" />
				{m.deft_bright_insect_attend()}
			</Button>
			{#if creatableOwners.length}
				<Button
					onclick={openCreate}
					disabled={!canCreate}
					title={canCreate ? undefined : m.api_key_limit_reached_hint()}
				>
					<Plus class="me-2 h-4 w-4" />
					{m.actual_keen_rooster_find()}
				</Button>
			{/if}
		</div>
	</div>

	{#if rows.length}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head class="min-w-44">{m.api_key_column_name()}</Table.Head>
					{#if showOwner}
						<Table.Head class="hidden md:table-cell">{m.api_key_owner_label()}</Table.Head>
					{/if}
					<Table.Head class="hidden lg:table-cell">{m.api_key_scopes_label()}</Table.Head>
					<Table.Head class="hidden sm:table-cell">{m.api_key_expiration_label()}</Table.Head>
					<Table.Head><span class="sr-only">{m.tense_spicy_jannes_hug()}</span></Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each rows as key (key.id)}
					{@const isExpired = apiKeyStatus(key.expiresAt, now) === 'expired'}
					<Table.Row class={isExpired ? 'opacity-70' : undefined}>
						<Table.Cell class="align-top">
							<div class="font-medium">{key.description}</div>
							<code class="text-muted-foreground text-xs">{key.keyHint ?? 'ak_…'}</code>
							<div class="text-muted-foreground mt-1 text-xs">
								<span class="whitespace-nowrap">
									{m.api_key_created_at({ date: formatDate(key.createdAt) })}
								</span>
								{#if key.organizationId && (key.creatorName || key.creatorEmail)}
									<span class="whitespace-nowrap">
										{m.api_key_created_by({ name: key.creatorName || key.creatorEmail || '' })}
									</span>
								{/if}
							</div>
							<div class="text-muted-foreground text-xs">
								<!-- Small screens: the owner column is hidden. -->
								{#if showOwner}<span class="md:hidden">{key.ownerName} ·</span>{/if}
								<span class="whitespace-nowrap">
									{key.lastUsedAt
										? m.api_key_last_used({ date: formatDate(key.lastUsedAt) })
										: m.api_key_never_used()}
								</span>
							</div>
							<!-- Small screens: the expiration column is hidden. -->
							<div class="mt-1 text-xs sm:hidden">{@render expiry(key, true)}</div>
						</Table.Cell>
						{#if showOwner}
							<Table.Cell class="hidden align-top md:table-cell">
								<span class="inline-flex items-center gap-1.5 text-sm">
									{#if key.organizationId}
										<Building2 class="text-muted-foreground h-3.5 w-3.5 shrink-0" />
									{:else}
										<User class="text-muted-foreground h-3.5 w-3.5 shrink-0" />
									{/if}
									{key.ownerName}
								</span>
							</Table.Cell>
						{/if}
						<Table.Cell class="hidden align-top lg:table-cell">
							<div class="flex max-w-52 flex-wrap gap-1">
								{#each key.scopes as scope (scope)}
									<code
										class="bg-muted text-muted-foreground rounded-sm px-1.5 py-0.5 text-xs whitespace-nowrap"
										title={apiKeyScopeLabel(scope)}
									>
										{scope}
									</code>
								{/each}
							</div>
						</Table.Cell>
						<Table.Cell class="hidden align-top text-sm whitespace-nowrap sm:table-cell">
							{@render expiry(key)}
						</Table.Cell>
						<Table.Cell class="text-right align-top">
							<Button
								variant="ghost"
								size="icon"
								class="text-destructive hover:text-destructive h-9 w-9"
								onclick={() => (keyToRevoke = key)}
								aria-label={m.api_key_revoke_label({ name: key.description ?? '' })}
								title={m.tense_spicy_jannes_hug()}
							>
								<Trash class="h-4 w-4" />
							</Button>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
			{#if owners.some((owner) => owner.organizationId)}
				<Table.Caption class="mt-4 text-start text-xs">
					{m.api_keys_shared_caption()}
				</Table.Caption>
			{/if}
		</Table.Root>
	{:else}
		<div
			class="border-border flex flex-col items-center gap-3 rounded-md border border-dashed px-6 py-12 text-center"
		>
			<KeyRound class="text-muted-foreground h-8 w-8" />
			<p class="font-medium">{m.dry_tame_warthog_hurl()}</p>
			<p class="text-muted-foreground max-w-sm text-sm">{m.api_keys_empty_description()}</p>
			{#if creatableOwners.length}
				<Button onclick={openCreate}>
					<Plus class="me-2 h-4 w-4" />
					{m.actual_keen_rooster_find()}
				</Button>
			{/if}
		</div>
	{/if}
</Card>

<Dialog.Root bind:open={isCreateOpen}>
	<Dialog.Content class="max-h-[90vh] overflow-y-auto sm:max-w-xl">
		{#if createdApiKey}
			<Dialog.Header>
				<Dialog.Title>{m.api_key_created_title()}</Dialog.Title>
				<Dialog.Description>{createdApiKey.description}</Dialog.Description>
			</Dialog.Header>
			<Alert variant="info" Icon={TriangleAlert} title={m.api_key_created_warning_title()}>
				<p>{m.api_key_created_warning_description()}</p>
			</Alert>
			<div class="flex items-center gap-2">
				<Input
					type="text"
					readonly
					class="font-mono text-sm"
					value={createdApiKey.token}
					aria-label={m.api_key_created_title()}
					onfocus={(event) => event.currentTarget.select()}
				/>
				<CopyButton text={createdApiKey.token} />
			</div>
			<div class="text-muted-foreground text-sm">
				<Markdown format markdown={m.api_key_created_usage()} />
			</div>
			<Dialog.Footer>
				<Button onclick={() => (isCreateOpen = false)}>{m.api_key_created_done()}</Button>
			</Dialog.Footer>
		{:else}
			<Dialog.Header>
				<Dialog.Title>{m.actual_keen_rooster_find()}</Dialog.Title>
				<Dialog.Description>{m.api_key_create_description()}</Dialog.Description>
			</Dialog.Header>
			<ApiTokenForm
				{form}
				owners={creatableOwners}
				onCreated={(key) => (createdApiKey = key)}
				onCancel={() => (isCreateOpen = false)}
			/>
		{/if}
	</Dialog.Content>
</Dialog.Root>

<Dialog.Root
	open={!!keyToRevoke}
	onOpenChange={(open) => {
		if (!open) keyToRevoke = null;
	}}
>
	<Dialog.Content>
		<Dialog.Header>
			<Dialog.Title>{m.api_key_revoke_title()}</Dialog.Title>
			<Dialog.Description>
				<Markdown
					format
					markdown={m.api_key_revoke_description({ name: keyToRevoke?.description ?? '' })}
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
				class="max-sm:mb-2"
				onsubmit={() => setTimeout(() => (keyToRevoke = null))}
			>
				<input type="hidden" name="keyId" value={keyToRevoke?.id} />
				{#if keyToRevoke?.organizationId}
					<input type="hidden" name="organizationId" value={keyToRevoke.organizationId} />
				{/if}
				<Button type="submit" variant="destructive" class="w-full">
					{m.tense_spicy_jannes_hug()}
				</Button>
			</form>
		</Dialog.Footer>
	</Dialog.Content>
</Dialog.Root>
