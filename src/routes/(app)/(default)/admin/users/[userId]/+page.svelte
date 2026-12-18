<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ExternalLink from '@lucide/svelte/icons/external-link';
	import ShieldUser from '@lucide/svelte/icons/shield-user';

	import Alert from '#lib/components/ui/alert/alert.svelte';
	import * as Avatar from '#lib/components/ui/avatar/index.ts';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import Input from '#lib/components/ui/input/input.svelte';
	import { Role } from '#lib/data/enums.ts';
	import { formatDate, formatNumber } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { enhance } from '$app/forms';

	import type { ActionData, PageData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	const detail = $derived(data.detail);
	const isAdmin = $derived(detail.role === Role.ADMIN);
	let submitting = $state(false);

	const yesNo = (value: boolean | null | undefined) => (value ? m.admin_yes() : m.admin_no());

	const accountFacts = $derived([
		{ label: m.admin_user_tier(), value: detail.subscriptionTier ?? '—' },
		{ label: m.admin_user_email_verified(), value: yesNo(detail.emailVerified) },
		{ label: m.admin_user_password_sign_in(), value: yesNo(detail.hasPassword) },
		{ label: m.admin_user_google_sign_in(), value: yesNo(detail.hasGoogle) },
		{
			label: m.admin_user_mfa(),
			value: detail.mfaEnabledAt ? formatDate(detail.mfaEnabledAt) : m.admin_no()
		},
		{ label: m.admin_user_encryption(), value: yesNo(detail.encryptionEnabled) },
		{ label: m.admin_user_marketing(), value: yesNo(detail.marketingOptIn) },
		{
			label: m.admin_user_signup_campaign(),
			value: detail.signupAttribution
				? [
						detail.signupAttribution.source,
						detail.signupAttribution.medium,
						detail.signupAttribution.campaign
					]
						.filter(Boolean)
						.join(' / ')
				: '—'
		},
		{ label: m.admin_user_created(), value: formatDate(detail.createdAt) },
		{
			label: m.admin_user_last_login(),
			value: detail.lastLoginAt ? formatDate(detail.lastLoginAt) : m.admin_never()
		}
	]);

	const usageFacts = $derived([
		{ label: m.admin_user_stored_secrets(), value: formatNumber(detail.storedSecrets) },
		{ label: m.admin_user_lifetime_secrets(), value: formatNumber(detail.lifetimeSecrets ?? 0) },
		{
			label: m.admin_user_lifetime_requests(),
			value: formatNumber(detail.lifetimeSecretRequests ?? 0)
		},
		{ label: m.admin_user_api_keys(), value: formatNumber(detail.activeApiKeys) },
		{ label: m.admin_user_active_sessions(), value: formatNumber(detail.activeSessions) }
	]);

	const mfaLocked = $derived(
		detail.mfaLockedUntil !== null && new Date(detail.mfaLockedUntil) > new Date()
	);
</script>

<Button variant="ghost" size="sm" href={localizeHref('/admin/users')} class="mb-4 -ml-3">
	<ArrowLeft class="mr-1 h-4 w-4" />
	{m.admin_user_back()}
</Button>

<div class="mb-6 flex items-center gap-4">
	<Avatar.Root class="h-12 w-12">
		<Avatar.Image src={detail.picture} alt={detail.name} />
		<Avatar.Fallback class="bg-foreground text-background uppercase">
			{Array.from(detail.email)[0]}
		</Avatar.Fallback>
	</Avatar.Root>
	<div class="min-w-0">
		<h1 class="truncate text-2xl font-bold">{detail.email}</h1>
		<p class="text-muted-foreground flex items-center gap-2 text-sm">
			{#if detail.name}<span class="truncate">{detail.name}</span> ·{/if}
			{#if isAdmin}
				<span class="text-primary inline-flex items-center gap-1 font-medium">
					<ShieldUser class="h-4 w-4" />{m.admin_role_admin()}
				</span>
			{:else}
				{m.admin_role_user()}
			{/if}
		</p>
	</div>
</div>

<div class="mb-6 grid gap-6 md:grid-cols-2">
	<Card title={m.admin_user_section_account()}>
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
			{#each accountFacts as fact (fact.label)}
				<dt class="text-muted-foreground">{fact.label}</dt>
				<dd class="text-right font-medium">{fact.value}</dd>
			{/each}
			{#if detail.mfaEnabledAt && detail.mfaFailedAttempts}
				<dt class="text-muted-foreground">{m.admin_user_mfa_failed_attempts()}</dt>
				<dd class="text-right font-medium">{formatNumber(detail.mfaFailedAttempts)}</dd>
			{/if}
			{#if mfaLocked && detail.mfaLockedUntil}
				<dt class="text-destructive">{m.admin_user_mfa_locked_until()}</dt>
				<dd class="text-destructive text-right font-medium">{formatDate(detail.mfaLockedUntil)}</dd>
			{/if}
			{#if detail.stripeCustomerId}
				<dt class="text-muted-foreground">Stripe</dt>
				<dd class="text-right">
					<a
						href={`https://dashboard.stripe.com/customers/${detail.stripeCustomerId}`}
						target="_blank"
						rel="noopener noreferrer"
						class="inline-flex items-center gap-1 font-medium underline-offset-4 hover:underline"
					>
						{detail.stripeCustomerId}
						<ExternalLink class="h-3 w-3" />
					</a>
				</dd>
			{/if}
		</dl>
	</Card>

	<Card title={m.admin_user_section_usage()}>
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
			{#each usageFacts as fact (fact.label)}
				<dt class="text-muted-foreground">{fact.label}</dt>
				<dd class="text-right font-medium">{fact.value}</dd>
			{/each}
		</dl>
	</Card>
</div>

<Card class="mb-6" title={m.admin_user_section_organizations()}>
	{#if detail.memberships.length === 0 && detail.whiteLabelSites.length === 0}
		<p class="text-muted-foreground text-sm">{m.admin_user_no_organizations()}</p>
	{:else}
		<ul class="divide-border divide-y text-sm">
			{#each detail.memberships as item (item.organizationId)}
				<li class="flex items-center justify-between gap-4 py-2">
					<a
						href={localizeHref(`/admin/organizations/${item.organizationId}`)}
						class="truncate font-medium underline-offset-4 hover:underline"
					>
						{item.name}
					</a>
					<span class="text-muted-foreground shrink-0">
						{item.role} · {item.subscriptionTier ?? '—'}
					</span>
				</li>
			{/each}
			{#each detail.whiteLabelSites as site (site.id)}
				<li class="flex items-center justify-between gap-4 py-2">
					<span class="truncate font-medium">{site.name ?? site.customDomain ?? '—'}</span>
					<span class="text-muted-foreground shrink-0">
						{m.admin_user_white_label()}{site.customDomain ? ` · ${site.customDomain}` : ''}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</Card>

<Card title={m.admin_user_role_title()} description={m.admin_user_role_description()}>
	{#if form?.error}
		<Alert variant="destructive" class="mb-4">{form.error}</Alert>
	{:else if form?.success}
		<p class="text-success mb-4 text-sm" role="status">{m.admin_user_role_saved()}</p>
	{/if}

	{#if isAdmin && data.isSelf}
		<p class="text-muted-foreground text-sm">{m.admin_user_role_error_self()}</p>
	{:else if !data.canChangeRoles}
		<p class="text-muted-foreground mb-3 text-sm">{m.admin_user_role_error_mfa_required()}</p>
		<Button variant="outline" href={localizeHref('/account/profile')}>
			{m.admin_user_role_setup_mfa()}
		</Button>
	{:else}
		<form
			method="POST"
			action="?/setRole"
			use:enhance={({ cancel }) => {
				const message = isAdmin
					? m.admin_user_role_confirm_revoke({ email: detail.email })
					: m.admin_user_role_confirm_grant({ email: detail.email });
				if (!confirm(message)) return cancel();
				submitting = true;
				return async ({ update }) => {
					// Clear the code: each one works once.
					await update({ reset: true });
					submitting = false;
				};
			}}
		>
			<input type="hidden" name="role" value={isAdmin ? Role.USER : Role.ADMIN} />
			<label for="admin-role-code" class="mb-1 block text-sm font-medium">
				{m.admin_user_role_code_label()}
			</label>
			<p id="admin-role-code-hint" class="text-muted-foreground mb-2 text-sm">
				{m.admin_user_role_code_hint()}
			</p>
			<div class="flex flex-wrap items-center gap-3">
				<Input
					id="admin-role-code"
					name="code"
					inputmode="numeric"
					autocomplete="one-time-code"
					pattern={'[0-9]{6}'}
					maxlength={6}
					required
					aria-describedby="admin-role-code-hint"
					class="w-32 font-mono tracking-widest"
					data-testid="admin-role-code"
				/>
				<Button
					type="submit"
					variant={isAdmin ? 'destructive' : 'default'}
					disabled={submitting}
					data-testid="admin-role-toggle"
				>
					{isAdmin ? m.admin_user_role_revoke() : m.admin_user_role_grant()}
				</Button>
			</div>
		</form>
	{/if}
</Card>
