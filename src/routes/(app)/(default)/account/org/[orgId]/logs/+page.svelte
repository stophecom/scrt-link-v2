<script lang="ts">
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import Download from '@lucide/svelte/icons/download';
	import Globe from '@lucide/svelte/icons/globe';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import { tick } from 'svelte';

	import * as Avatar from '#lib/components/ui/avatar/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import Card from '#lib/components/ui/card/card.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.ts';
	import { Switch } from '#lib/components/ui/switch/index.ts';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { appName } from '#lib/data/app.ts';
	import {
		AuditAction,
		auditCategories,
		type AuditCategory,
		auditPeriods
	} from '#lib/data/audit.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { getLocale, localizeHref } from '#lib/paraglide/runtime.js';
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import type { PageData } from './$types';
	import ActorFilter from './actor-filter.svelte';
	import FilterSelect from './filter-select.svelte';

	let { data }: { data: PageData } = $props();

	const activity = $derived(data.activity);

	// Set while the change is being saved; the switch shows it and stays disabled.
	let pendingIpLogging = $state<boolean | null>(null);
	let ipLoggingForm = $state<HTMLFormElement>();

	const setIpLogging = async (enabled: boolean) => {
		// Turning it off erases what was recorded: confirm first.
		if (!enabled && !confirm(m.audit_ip_disable_confirm())) return;
		pendingIpLogging = enabled;
		await tick();
		ipLoggingForm?.requestSubmit();
	};
	const orgId = $derived(page.params.orgId);

	// Select value for "no filter" (bits-ui treats an empty value as no selection).
	const ALL = 'all';

	const applyFilter = (name: string, value: string) => {
		// A throwaway copy to build the new URL from, not reactive state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams(page.url.search);
		if (value === ALL) params.delete(name);
		else params.set(name, value);
		params.delete('cursor');
		goto(`?${params}`, { reset: false, replace: true });
	};

	const actionLabels: Record<string, () => string> = {
		[AuditAction.SECRET_CREATED]: m.audit_action_secret_created,
		[AuditAction.SECRET_VIEWED]: m.audit_action_secret_viewed,
		[AuditAction.SECRET_PASSWORD_FAILED]: m.audit_action_secret_password_failed,
		[AuditAction.SECRET_LOCKED]: m.audit_action_secret_locked,
		[AuditAction.SECRET_DELETED]: m.audit_action_secret_deleted,
		[AuditAction.SECRET_EXPIRED]: m.audit_action_secret_expired,
		[AuditAction.SECRET_REQUEST_CREATED]: m.audit_action_secret_request_created,
		[AuditAction.SECRET_REQUEST_ANSWERED]: m.audit_action_secret_request_answered,
		[AuditAction.SECRET_REQUEST_RESPONSE_VIEWED]: m.audit_action_secret_request_response_viewed,
		[AuditAction.SECRET_REQUEST_DELETED]: m.audit_action_secret_request_deleted,
		[AuditAction.SECRET_REQUEST_EXPIRED]: m.audit_action_secret_request_expired,
		[AuditAction.INVITE_CREATED]: m.audit_action_invite_created,
		[AuditAction.INVITE_UPDATED]: m.audit_action_invite_updated,
		[AuditAction.INVITE_REVOKED]: m.audit_action_invite_revoked,
		[AuditAction.MEMBER_JOINED]: m.audit_action_member_joined,
		[AuditAction.MEMBER_ROLE_CHANGED]: m.audit_action_member_role_changed,
		[AuditAction.MEMBER_REMOVED]: m.audit_action_member_removed,
		[AuditAction.MEMBER_SIGNED_IN]: m.audit_action_member_signed_in,
		[AuditAction.MEMBER_MFA_ENABLED]: m.audit_action_member_mfa_enabled,
		[AuditAction.MEMBER_MFA_DISABLED]: m.audit_action_member_mfa_disabled,
		[AuditAction.API_KEY_CREATED]: m.audit_action_api_key_created,
		[AuditAction.API_KEY_REVOKED]: m.audit_action_api_key_revoked,
		[AuditAction.WHITE_LABEL_UPDATED]: m.audit_action_white_label_updated,
		[AuditAction.WHITE_LABEL_DOMAIN_CHANGED]: m.audit_action_white_label_domain_changed,
		[AuditAction.ORGANIZATION_CREATED]: m.audit_action_organization_created,
		[AuditAction.ORGANIZATION_UPDATED]: m.audit_action_organization_updated,
		[AuditAction.ORGANIZATION_BILLING_CONTACT_CHANGED]:
			m.audit_action_organization_billing_contact_changed,
		[AuditAction.ORGANIZATION_PLAN_CHANGED]: m.audit_action_organization_plan_changed,
		[AuditAction.ORGANIZATION_IP_LOGGING_ENABLED]: m.audit_action_organization_ip_logging_enabled,
		[AuditAction.ORGANIZATION_IP_LOGGING_DISABLED]: m.audit_action_organization_ip_logging_disabled,
		[AuditAction.ORGANIZATION_MFA_REQUIRED]: m.audit_action_organization_mfa_required,
		[AuditAction.ORGANIZATION_MFA_NOT_REQUIRED]: m.audit_action_organization_mfa_not_required,
		[AuditAction.ORGANIZATION_AGENT_ACCESS_ENABLED]:
			m.audit_action_organization_agent_access_enabled,
		[AuditAction.ORGANIZATION_AGENT_ACCESS_DISABLED]:
			m.audit_action_organization_agent_access_disabled
	};

	const categoryLabels: Record<AuditCategory, () => string> = {
		secret: m.audit_category_secret,
		secret_request: m.audit_category_secret_request,
		invite: m.audit_category_invite,
		member: m.audit_category_member,
		api_key: m.audit_category_api_key,
		white_label: m.audit_category_white_label,
		organization: m.audit_category_organization
	};

	// The white-label site, named on its events and in the site filter.
	const whiteLabelSiteLabel = $derived(
		activity?.whiteLabelSite
			? activity.whiteLabelSite.domain || activity.whiteLabelSite.name || m.audit_site_white_label()
			: null
	);

	const periods = $derived(auditPeriods.filter((days) => days <= data.retentionDays));

	// Export the same events the filters show (the cursor is page-only).
	const exportHref = (format: 'csv' | 'jsonl') => {
		// A throwaway copy to build a link from, not reactive state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams(page.url.search);
		params.delete('cursor');
		params.set('format', format);
		return `${localizeHref(`/account/org/${orgId}/logs/export`)}?${params}`;
	};

	const pageHref = (cursor: string | null) => {
		// A throwaway copy to build a link from, not reactive state.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const params = new URLSearchParams(page.url.search);
		if (cursor) params.set('cursor', cursor);
		else params.delete('cursor');
		return `?${params}`;
	};

	const actorLabel = (event: { actorType: string; actorEmail: string | null }) => {
		switch (event.actorType) {
			case 'user':
				return event.actorEmail ?? '—';
			case 'api_key':
				return `${m.audit_actor_api_key()}${event.actorEmail ? ` · ${event.actorEmail}` : ''}`;
			case 'system':
				return m.audit_actor_system();
			default:
				return m.audit_actor_anonymous();
		}
	};

	// Keys already shown elsewhere or too noisy for the table (still in exports).
	const hiddenMetadata = new Set(['expiresAt', 'final', 'view', 'viewLimit']);

	// Metadata is flat and small: one compact line of "key: value" pairs.
	const formatMetadata = (metadata: Record<string, unknown> | null) => {
		if (!metadata) return '';
		const parts = Object.entries(metadata)
			.filter(([key, value]) => !hiddenMetadata.has(key) && value !== null && value !== '')
			.map(([key, value]) => `${key}: ${Array.isArray(value) ? value.join(', ') : String(value)}`);
		if (typeof metadata.view === 'number' && typeof metadata.viewLimit === 'number') {
			parts.unshift(`${metadata.view}/${metadata.viewLimit}`);
		} else if (typeof metadata.viewLimit === 'number') {
			parts.push(`viewLimit: ${metadata.viewLimit}`);
		}
		return parts.join(' · ');
	};

	const formatDate = (date: Date) =>
		new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium' }).format(new Date(date));
	const formatClock = (date: Date) =>
		new Intl.DateTimeFormat(getLocale(), { timeStyle: 'short' }).format(new Date(date));

	const formatTime = (date: Date) =>
		new Intl.DateTimeFormat(getLocale(), { dateStyle: 'medium', timeStyle: 'short' }).format(
			new Date(date)
		);

	const stats = $derived(
		activity
			? [
					{ label: m.audit_stat_secrets_created(), value: activity.totals.secretsCreated },
					{ label: m.audit_stat_secrets_viewed(), value: activity.totals.secretsViewed },
					{ label: m.audit_stat_secrets_expired(), value: activity.totals.secretsExpired },
					{ label: m.audit_stat_failed_passwords(), value: activity.totals.failedPasswords },
					{ label: m.audit_stat_requests_created(), value: activity.totals.requestsCreated },
					{ label: m.audit_stat_requests_answered(), value: activity.totals.requestsAnswered },
					{ label: m.audit_stat_active_members(), value: activity.totals.activeMembers }
				]
			: []
	);
</script>

<h1 class="mb-2 text-2xl font-bold">{m.audit_title()}</h1>

{#if !activity}
	<Card title={m.audit_upgrade_title()} description={m.audit_upgrade_description()}>
		<Button href={localizeHref(`/account/org/${orgId}/billing`)} class="mt-4">
			{m.audit_upgrade_cta()}
		</Button>
	</Card>
{:else}
	<p class="mb-6 text-lg leading-normal">
		{m.audit_description({ days: data.retentionDays })}
	</p>

	<!-- Filters apply on change. The URL holds them, so a filtered view can be shared and exported. -->
	<div class="mb-6 flex flex-wrap items-end gap-3">
		<FilterSelect
			id="filter-period"
			label={m.audit_period_label()}
			value={String(activity.period)}
			options={periods.map((days) => ({
				value: String(days),
				label: m.audit_period_days({ days })
			}))}
			onChange={(value) => applyFilter('period', value)}
			class="min-w-36"
		/>
		<FilterSelect
			id="filter-category"
			label={m.audit_category_label()}
			value={activity.filters.category || ALL}
			options={[
				{ value: ALL, label: m.audit_category_all() },
				...auditCategories.map((category) => ({
					value: category,
					label: categoryLabels[category]()
				}))
			]}
			onChange={(value) => applyFilter('category', value)}
		/>
		<ActorFilter
			id="filter-actor"
			label={m.audit_column_actor()}
			value={activity.filters.actor || ALL}
			fixedOptions={[
				{ value: ALL, label: m.audit_actor_all() },
				{ value: 'anonymous', label: m.audit_actor_anonymous() },
				{ value: 'api_key', label: m.audit_actor_api_key() },
				{ value: 'system', label: m.audit_actor_system() }
			]}
			people={activity.actors.map((actor) => ({
				value: actor.email,
				label: actor.name || actor.email,
				description: actor.name ? actor.email : null
			}))}
			peopleHeading={m.audit_actor_people()}
			placeholder={m.audit_actor_search()}
			noResults={m.audit_actor_no_results()}
			onChange={(value) => applyFilter('actor', value)}
		/>
		{#if whiteLabelSiteLabel}
			<FilterSelect
				id="filter-site"
				label={m.audit_site_label()}
				value={activity.filters.site || ALL}
				options={[
					{ value: ALL, label: m.audit_site_all() },
					{ value: 'main', label: appName },
					{ value: 'white_label', label: whiteLabelSiteLabel }
				]}
				onChange={(value) => applyFilter('site', value)}
			/>
		{/if}

		<DropdownMenu.Root>
			<DropdownMenu.Trigger>
				{#snippet child({ props })}
					<Button {...props} class="h-12 gap-1.5">
						<Download class="h-4 w-4" />{m.audit_download()}<ChevronDown
							class="-me-1 h-4 w-4 opacity-70"
						/>
					</Button>
				{/snippet}
			</DropdownMenu.Trigger>
			<DropdownMenu.Content align="start" class="w-48">
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a href={exportHref('csv')} data-sveltekit-reload {...props}>CSV</a>
					{/snippet}
				</DropdownMenu.Item>
				<DropdownMenu.Item>
					{#snippet child({ props })}
						<a href={exportHref('jsonl')} data-sveltekit-reload {...props}>JSON Lines</a>
					{/snippet}
				</DropdownMenu.Item>
			</DropdownMenu.Content>
		</DropdownMenu.Root>
	</div>

	<!-- Summary for the period -->
	<Card class="mb-6">
		<dl class="grid grid-cols-2 gap-x-6 gap-y-5 sm:grid-cols-3 lg:grid-cols-4">
			{#each stats as stat (stat.label)}
				<div>
					<dt class="text-muted-foreground text-sm leading-tight">{stat.label}</dt>
					<dd class="text-2xl font-bold">{stat.value}</dd>
				</div>
			{/each}
		</dl>
	</Card>

	<!-- Events -->
	<div id="events" class="scroll-mt-24"></div>
	<Card title={m.audit_events_title()} class="mb-6">
		{#if activity.events.length}
			<Table.Root>
				<Table.Header>
					<Table.Row>
						<Table.Head>{m.audit_column_time()}</Table.Head>
						<Table.Head>{m.audit_column_event()}</Table.Head>
						<Table.Head>{m.audit_column_actor()}</Table.Head>
						<Table.Head>{m.audit_column_target()}</Table.Head>
					</Table.Row>
				</Table.Header>
				<Table.Body>
					{#each activity.events as event (event.id)}
						<Table.Row>
							<Table.Cell class="text-xs whitespace-nowrap">
								<div>{formatDate(event.occurredAt)}</div>
								<div class="text-muted-foreground">{formatClock(event.occurredAt)}</div>
							</Table.Cell>
							<Table.Cell class="min-w-56">
								<div class="flex flex-wrap items-center gap-x-2 gap-y-1">
									<span class="text-sm font-medium">
										{actionLabels[event.action]?.() ?? event.action}
									</span>
									<!-- The main site is the default: only white-label events are marked. -->
									{#if whiteLabelSiteLabel && event.whiteLabelSiteId}
										<span
											class="border-primary/40 bg-primary/10 text-primary inline-flex max-w-48 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] leading-none"
											title={m.audit_site_label()}
										>
											<Globe class="size-3 shrink-0" />
											<span class="truncate">{whiteLabelSiteLabel}</span>
										</span>
									{/if}
								</div>
								<code class="text-muted-foreground font-mono text-[11px] whitespace-nowrap">
									{event.action}
								</code>
								{#if formatMetadata(event.metadata)}
									<div class="text-muted-foreground text-xs">{formatMetadata(event.metadata)}</div>
								{/if}
							</Table.Cell>
							<Table.Cell class="min-w-48 text-sm">
								<div class="[overflow-wrap:anywhere]">{actorLabel(event)}</div>
								<div class="text-muted-foreground text-xs">
									{[event.country, event.client].filter(Boolean).join(' · ')}
								</div>
								{#if event.ipAddress}
									<div
										class="text-muted-foreground font-mono text-xs"
										title={event.userAgent ?? undefined}
									>
										{event.ipAddress}
									</div>
								{/if}
							</Table.Cell>
							<Table.Cell
								class="max-w-40 truncate font-mono text-xs"
								title={event.targetLabel ?? event.targetId ?? undefined}
							>
								{event.targetLabel ?? event.targetId ?? '—'}
							</Table.Cell>
						</Table.Row>
					{/each}
				</Table.Body>
			</Table.Root>
		{:else}
			<p class="text-muted-foreground py-6 text-center text-sm">{m.audit_no_events()}</p>
		{/if}

		{#if activity.nextCursor || !activity.isFirstPage}
			<div class="mt-4 flex justify-between gap-2">
				{#if !activity.isFirstPage}
					<Button href={pageHref(null)} variant="ghost">{m.audit_latest()}</Button>
				{:else}
					<span></span>
				{/if}
				{#if activity.nextCursor}
					<Button href={pageHref(activity.nextCursor)} variant="outline">
						{m.audit_older()}
					</Button>
				{/if}
			</div>
		{/if}
	</Card>

	<!-- Members' activity in the period -->
	<Card
		title={m.audit_members_title()}
		description={m.audit_members_description_click()}
		class="mb-6"
	>
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>{m.cuddly_flat_salmon_express()}</Table.Head>
					<Table.Head>{m.bad_close_anaconda_forgive()}</Table.Head>
					<Table.Head>{m.audit_members_last_active()}</Table.Head>
					<Table.Head class="text-right">{m.audit_stat_secrets_created()}</Table.Head>
					<Table.Head class="text-right">{m.audit_stat_requests_created()}</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each activity.members as member (member.userId)}
					<Table.Row>
						<Table.Cell>
							<button
								type="button"
								class="hover:bg-muted -m-1 flex items-center gap-2 rounded-md p-1 text-start {activity
									.filters.actor === member.email
									? 'bg-muted'
									: ''}"
								title={m.audit_members_show_activity()}
								onclick={() => {
									applyFilter('actor', member.email);
									document.getElementById('events')?.scrollIntoView({ behavior: 'smooth' });
								}}
							>
								<Avatar.Root class="h-7 w-7">
									<Avatar.Image src={member.picture} alt={member.name ?? member.email} />
									<Avatar.Fallback
										class="border-foreground bg-foreground text-background border text-xs uppercase"
									>
										{Array.from(member.email)[0]}
									</Avatar.Fallback>
								</Avatar.Root>
								<div>
									{#if member.name}
										<div class="text-sm leading-tight font-medium">{member.name}</div>
									{/if}
									<div class="text-muted-foreground text-xs">{member.email}</div>
								</div>
							</button>
						</Table.Cell>
						<Table.Cell class="text-sm">{member.role}</Table.Cell>
						<Table.Cell class="text-sm">
							{member.lastActiveAt ? formatTime(member.lastActiveAt) : '—'}
						</Table.Cell>
						<Table.Cell class="text-right font-medium">{member.secretsCreated}</Table.Cell>
						<Table.Cell class="text-right font-medium">{member.requestsCreated}</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	</Card>

	<!-- Privacy: opt-in IP logging (the page is owner-only, and so is this setting) -->
	<Card title={m.audit_ip_title()}>
		<form
			bind:this={ipLoggingForm}
			method="POST"
			action="?/setIpLogging"
			use:enhance={() =>
				async ({ update }) => {
					await update();
					pendingIpLogging = null;
				}}
		>
			<input type="hidden" name="enabled" value={String(pendingIpLogging ?? data.ipLogging)} />
			<div class="flex items-center gap-3">
				<Switch
					id="ip-logging"
					disabled={pendingIpLogging !== null}
					bind:checked={() => pendingIpLogging ?? data.ipLogging, setIpLogging}
				/>
				<label for="ip-logging" class="cursor-pointer font-medium">
					{m.audit_ip_switch_label()}
				</label>
			</div>
		</form>
		<div class="mt-4 flex items-start gap-3">
			<ShieldCheck class="text-primary mt-0.5 h-5 w-5 shrink-0" />
			<p class="text-muted-foreground text-sm leading-normal">
				{data.ipLogging ? m.audit_ip_description_on() : m.audit_ip_description_off()}
			</p>
		</div>
	</Card>
{/if}
