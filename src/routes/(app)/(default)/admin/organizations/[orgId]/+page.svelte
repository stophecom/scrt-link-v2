<script lang="ts">
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ExternalLink from '@lucide/svelte/icons/external-link';

	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { formatDate, formatNumber } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const detail = $derived(data.detail);
	const yesNo = (value: boolean | null | undefined) => (value ? m.admin_yes() : m.admin_no());
	const billingContact = $derived(
		detail.members.find((member) => member.id === detail.billingOwnerId)
	);

	const facts = $derived([
		{ label: m.admin_user_tier(), value: detail.subscriptionTier ?? '—' },
		{
			label: m.admin_org_created(),
			value: detail.createdAt ? formatDate(detail.createdAt) : m.admin_org_unknown()
		},
		{ label: m.admin_orgs_col_members(), value: formatNumber(detail.members.length) },
		{ label: m.admin_org_pending_invites(), value: formatNumber(detail.pendingInvites) },
		{ label: m.admin_user_api_keys(), value: formatNumber(detail.activeApiKeys) },
		{ label: m.admin_org_require_mfa(), value: yesNo(detail.requireMfa) },
		{ label: m.admin_org_ip_logging(), value: yesNo(detail.auditIpLogging) },
		{ label: m.admin_org_agent_access(), value: yesNo(detail.allowAgentAccess) }
	]);
</script>

<Button variant="ghost" size="sm" href={localizeHref('/admin/organizations')} class="mb-4 -ml-3">
	<ArrowLeft class="mr-1 h-4 w-4" />
	{m.admin_org_back()}
</Button>

<h1 class="mb-6 truncate text-2xl font-bold">{detail.name}</h1>

<div class="mb-6 grid gap-6 md:grid-cols-2">
	<Card title={m.admin_org_section_settings()}>
		<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
			{#each facts as fact (fact.label)}
				<dt class="text-muted-foreground">{fact.label}</dt>
				<dd class="text-right font-medium">{fact.value}</dd>
			{/each}
			{#if billingContact}
				<dt class="text-muted-foreground">{m.admin_org_billing_contact()}</dt>
				<dd class="truncate text-right font-medium">{billingContact.email}</dd>
			{/if}
			{#if detail.stripeCustomerId}
				<dt class="text-muted-foreground">Stripe</dt>
				<dd class="text-right">
					<a
						href={`https://dashboard.stripe.com/customers/${encodeURIComponent(detail.stripeCustomerId)}`}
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

	<Card title={m.admin_org_section_white_label()}>
		{#if detail.whiteLabelSite}
			{@const site = detail.whiteLabelSite}
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
				<dt class="text-muted-foreground">{m.admin_org_domain()}</dt>
				<dd class="truncate text-right font-medium">
					{#if site.customDomain}
						<a
							href={`https://${site.customDomain}`}
							target="_blank"
							rel="noopener noreferrer"
							class="inline-flex items-center gap-1 underline-offset-4 hover:underline"
						>
							{site.customDomain}
							<ExternalLink class="h-3 w-3" />
						</a>
					{:else}
						—
					{/if}
				</dd>
				<dt class="text-muted-foreground">{m.admin_org_published()}</dt>
				<dd class="text-right font-medium">{yesNo(site.published)}</dd>
				<dt class="text-muted-foreground">{m.admin_org_private()}</dt>
				<dd class="text-right font-medium">{yesNo(site.private)}</dd>
				<dt class="text-muted-foreground">{m.admin_org_lifetime_secrets()}</dt>
				<dd class="text-right font-medium">{formatNumber(site.totalSecrets ?? 0)}</dd>
				<dt class="text-muted-foreground">{m.admin_org_created()}</dt>
				<dd class="text-right font-medium">{formatDate(site.createdAt)}</dd>
			</dl>
		{:else}
			<p class="text-muted-foreground text-sm">{m.admin_org_no_white_label()}</p>
		{/if}
	</Card>
</div>

<Card title={m.admin_org_section_members()}>
	{#if detail.members.length === 0}
		<p class="text-muted-foreground text-sm">{m.admin_org_no_members()}</p>
	{:else}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.admin_users_col_user()}</Table.Head>
					<Table.Head>{m.admin_users_col_role()}</Table.Head>
					<Table.Head class="hidden md:table-cell">{m.admin_user_mfa()}</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">
						{m.admin_orgs_col_secrets()}
					</Table.Head>
					<Table.Head class="hidden text-right md:table-cell">
						{m.admin_users_col_last_login()}
					</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each detail.members as member (member.id)}
					<Table.Row>
						<Table.Cell class="max-w-[260px]">
							<a
								href={localizeHref(`/admin/users/${member.id}`)}
								class="block truncate font-medium underline-offset-4 hover:underline"
							>
								{member.email}
							</a>
							{#if member.name}
								<span class="text-muted-foreground block truncate text-xs">{member.name}</span>
							{/if}
						</Table.Cell>
						<Table.Cell>{member.role}</Table.Cell>
						<Table.Cell class="hidden md:table-cell">
							{yesNo(Boolean(member.mfaEnabledAt))}
						</Table.Cell>
						<Table.Cell class="hidden text-right sm:table-cell">
							{formatNumber(member.secrets ?? 0)}
						</Table.Cell>
						<Table.Cell class="hidden text-right md:table-cell">
							{member.lastLoginAt ? formatDate(member.lastLoginAt) : m.admin_never()}
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</Card>
