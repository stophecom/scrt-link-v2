<script lang="ts">
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import CircleDashed from '@lucide/svelte/icons/circle-dashed';
	import CircleX from '@lucide/svelte/icons/circle-x';
	import RefreshCw from '@lucide/svelte/icons/refresh-cw';

	import BarChart from '#lib/components/admin/bar-chart.svelte';
	import {
		formatBytes,
		formatCount,
		formatDateTime,
		formatDuration,
		formatRelative
	} from '#lib/components/admin/format.ts';
	import HBars from '#lib/components/admin/h-bars.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { invalidateAll } from '$app/navigation';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let refreshing = $state(false);
	const refresh = async () => {
		refreshing = true;
		await invalidateAll();
		refreshing = false;
	};

	const STATUS = {
		ok: { icon: CircleCheck, class: 'text-success', label: 'Operational' },
		warning: { icon: CircleAlert, class: 'text-info', label: 'Warning' },
		down: { icon: CircleX, class: 'text-destructive', label: 'Down' },
		not_configured: { icon: CircleDashed, class: 'text-muted-foreground', label: 'Not configured' }
	} as const;

	const lastRun = $derived(data.cronRuns[0]);
	const cronStale = $derived(
		!lastRun || Date.now() - new Date(lastRun.startedAt).getTime() > data.cronStaleHours * 3_600_000
	);
	const cronOk = $derived(!cronStale && lastRun?.status === 'succeeded');

	const backlogItems = $derived([
		{
			label: 'Secrets waiting for cleanup',
			value: data.backlog.secretsDue,
			hint: 'Retrieved or expired over 7 days ago. The nightly job removes them; a growing number means it is not running.',
			warn: data.backlog.secretsDue > 0 && cronStale
		},
		{
			label: 'Expired email codes',
			value: data.backlog.verificationsExpired,
			hint: 'Removed by the nightly job.',
			warn: false
		},
		{
			label: 'Accounts with two-factor locked',
			value: data.backlog.mfaLocked,
			hint: 'Too many wrong codes. Likely someone needs help, or an account under attack.',
			warn: data.backlog.mfaLocked > 0
		},
		{
			label: 'Accounts with wrong two-factor codes',
			value: data.backlog.mfaFailing,
			hint: 'At least one wrong code since their last correct one.',
			warn: false
		},
		{ label: 'Secrets waiting to be opened', value: data.backlog.secretsPending, warn: false },
		{ label: 'Active sessions', value: data.backlog.activeSessions, warn: false }
	]);

	const summaryText = (summary: Record<string, unknown>) =>
		Object.entries(summary)
			.filter(([key]) => !key.endsWith('Error'))
			.map(([key, value]) => `${key.replace(/([A-Z])/g, ' $1').toLowerCase()}: ${value}`)
			.join(' · ');
	const summaryErrors = (summary: Record<string, unknown>) =>
		Object.entries(summary)
			.filter(([key]) => key.endsWith('Error'))
			.map(([key, value]) => `${key.replace(/Error$/, '')}: ${value}`);

	const totalEmails = $derived(data.email.reduce((sum, day) => sum + day.sent + day.failed, 0));
	const failedEmails = $derived(data.email.reduce((sum, day) => sum + day.failed, 0));
</script>

<header class="mb-8 flex flex-wrap items-end justify-between gap-4">
	<div>
		<h1 class="text-2xl font-bold">{m.admin_nav_monitoring()}</h1>
		<p class="text-muted-foreground text-sm">Checked {formatDateTime(data.checkedAt)}</p>
	</div>
	<Button variant="outline" size="sm" onclick={refresh} disabled={refreshing}>
		<RefreshCw class="mr-1 h-4 w-4 {refreshing ? 'animate-spin' : ''}" />
		Check again
	</Button>
</header>

<section class="mb-10" aria-labelledby="monitoring-services">
	<h2 id="monitoring-services" class="mb-3 text-lg font-semibold">Services</h2>
	<ul class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" data-testid="admin-health">
		{#each data.health as check (check.name)}
			{@const status = STATUS[check.status]}
			<li class="border-border bg-card grid gap-1 rounded border p-4 shadow-sm">
				<span class="flex items-center justify-between gap-2">
					<span class="font-semibold">{check.name}</span>
					<span class="flex items-center gap-1 text-sm {status.class}">
						<status.icon class="h-4 w-4" aria-hidden="true" />{status.label}
					</span>
				</span>
				<span class="text-muted-foreground text-sm break-words">{check.detail}</span>
				{#if check.latencyMs !== null}
					<span class="text-muted-foreground text-xs tabular-nums">{check.latencyMs} ms</span>
				{/if}
			</li>
		{/each}
		<li class="border-border bg-card grid gap-1 rounded border p-4 shadow-sm">
			<span class="flex items-center justify-between gap-2">
				<span class="font-semibold">Nightly job</span>
				{#if cronOk}
					<span class="text-success flex items-center gap-1 text-sm">
						<CircleCheck class="h-4 w-4" aria-hidden="true" />Operational
					</span>
				{:else}
					<span class="text-destructive flex items-center gap-1 text-sm">
						<CircleX class="h-4 w-4" aria-hidden="true" />{cronStale ? 'Not running' : 'Failed'}
					</span>
				{/if}
			</span>
			<span class="text-muted-foreground text-sm">
				{#if lastRun}
					Last run {formatRelative(lastRun.startedAt)}, {lastRun.status}
				{:else}
					No run recorded yet
				{/if}
			</span>
		</li>
	</ul>
</section>

<div class="mb-10 grid gap-6 lg:grid-cols-2">
	<Card title="Stripe webhooks (7 days)">
		<dl class="mb-4 grid grid-cols-3 gap-2 text-center">
			<div>
				<dt class="text-muted-foreground text-xs">Processed</dt>
				<dd class="text-2xl font-bold tabular-nums">{formatCount(data.webhooks.processed)}</dd>
			</div>
			<div>
				<dt class="text-muted-foreground text-xs">Failed</dt>
				<dd
					class="text-2xl font-bold tabular-nums {data.webhooks.failed ? 'text-destructive' : ''}"
				>
					{formatCount(data.webhooks.failed)}
				</dd>
			</div>
			<div>
				<dt class="text-muted-foreground text-xs">Stuck</dt>
				<dd class="text-2xl font-bold tabular-nums {data.webhooks.stuck ? 'text-destructive' : ''}">
					{formatCount(data.webhooks.stuck)}
				</dd>
			</div>
		</dl>
		<p class="text-muted-foreground mb-4 text-sm">
			Last received: {data.webhooks.lastReceivedAt
				? formatRelative(data.webhooks.lastReceivedAt)
				: 'none in 7 days'}
		</p>
		{#if data.webhooks.recentFailures.length}
			<h3 class="mb-2 text-sm font-semibold">Needs a look</h3>
			<ul class="divide-border mb-4 divide-y text-sm">
				{#each data.webhooks.recentFailures as failure (failure.eventId)}
					<li class="py-2">
						<a
							href={`https://dashboard.stripe.com/events/${encodeURIComponent(failure.eventId)}`}
							target="_blank"
							rel="noopener noreferrer"
							class="font-medium underline-offset-4 hover:underline"
						>
							{failure.type}
						</a>
						<span class="text-muted-foreground"> · {formatRelative(failure.createdAt)}</span>
						<span class="text-destructive block truncate text-xs">
							{failure.error ?? 'Never processed'}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
		<h3 class="mb-2 text-sm font-semibold">Event types (30 days)</h3>
		<HBars items={data.webhooks.types} empty="No webhooks received." />
	</Card>

	<Card title="Email (14 days)">
		<p class="text-muted-foreground mb-4 text-sm">
			{formatCount(totalEmails)} transactional emails, {formatCount(failedEmails)} failed to send.
		</p>
		<BarChart
			title="Emails per day"
			bucket="day"
			series={[{ label: 'Sent' }, { label: 'Failed' }]}
			points={data.email.map((day) => ({ at: day.at, values: [day.sent, day.failed] }))}
			totalLabel="in 14 days"
		/>
	</Card>
</div>

<section class="mb-10" aria-labelledby="monitoring-cron">
	<h2 id="monitoring-cron" class="mb-3 text-lg font-semibold">Nightly job runs</h2>
	{#if data.cronRuns.length === 0}
		<p class="text-muted-foreground text-sm">
			No runs recorded yet. Runs are recorded from the next nightly job on.
		</p>
	{:else}
		<ul class="divide-border border-border divide-y rounded border text-sm">
			{#each data.cronRuns as run (run.id)}
				{@const errors = summaryErrors(run.summary)}
				<li class="grid gap-1 p-3 sm:grid-cols-[10rem_6rem_1fr]">
					<span class="tabular-nums">{formatDateTime(run.startedAt)}</span>
					<span
						class={run.status === 'succeeded'
							? 'text-success'
							: run.status === 'failed'
								? 'text-destructive'
								: 'text-muted-foreground'}
					>
						{run.status}{run.durationMs !== null ? ` · ${formatDuration(run.durationMs)}` : ''}
					</span>
					<span class="text-muted-foreground min-w-0 break-words">
						{summaryText(run.summary)}
						{#each errors as message (message)}
							<span class="text-destructive block">{message}</span>
						{/each}
					</span>
				</li>
			{/each}
		</ul>
	{/if}
</section>

<div class="mb-10 grid gap-6 lg:grid-cols-2">
	<Card title="Rate limiting (14 days)">
		<p class="text-muted-foreground mb-4 text-sm">
			{formatCount(data.rateLimiting.activeEntries)} active limiter entries now.
		</p>
		<BarChart
			title="Blocked requests"
			bucket="day"
			points={data.rateLimiting.series.map((day) => ({ at: day.at, values: [day.blocked] }))}
			totalLabel="in 14 days"
		/>
		<h3 class="mt-6 mb-2 text-sm font-semibold">By limiter (7 days)</h3>
		<HBars items={data.rateLimiting.reasons} empty="Nothing blocked." share="total" />
	</Card>

	<Card title="Attention">
		<ul class="divide-border divide-y text-sm">
			{#each backlogItems as item (item.label)}
				<li class="flex items-center justify-between gap-4 py-2" title={item.hint}>
					<span>{item.label}</span>
					<span class="font-semibold tabular-nums {item.warn ? 'text-destructive' : ''}">
						{formatCount(item.value)}
					</span>
				</li>
			{/each}
		</ul>
		<h3 class="mt-6 mb-2 text-sm font-semibold">Configuration</h3>
		<ul class="divide-border divide-y text-sm">
			{#each data.configuration as item (item.label)}
				<li class="flex items-center justify-between gap-4 py-2">
					<span>{item.label}</span>
					<span class="font-medium {item.warning ? 'text-destructive' : ''}">{item.value}</span>
				</li>
			{/each}
		</ul>
	</Card>
</div>

<div class="mb-10 grid gap-6 lg:grid-cols-2">
	<Card title="Database">
		<p class="text-muted-foreground mb-4 text-sm">
			{formatBytes(data.database.bytes)} in total. Largest tables:
		</p>
		<HBars
			items={data.database.tables.map((table) => ({
				label: table.name,
				value: Math.round(table.bytes / 1024),
				note: `about ${formatCount(table.rows)} rows`
			}))}
			unit=" KB"
		/>
	</Card>

	<Card title="Admin actions">
		{#if data.adminActions.length === 0}
			<p class="text-muted-foreground text-sm">No admin actions recorded.</p>
		{:else}
			<ul class="divide-border divide-y text-sm">
				{#each data.adminActions as action (action.id)}
					<li class="py-2">
						<span class="font-medium">{action.actorEmail ?? 'Unknown'}</span>
						<span class="text-muted-foreground">{action.action.replace(/^admin\./, '')}</span>
						{#if action.targetType === 'user' && action.targetId}
							<a
								href={localizeHref(`/admin/users/${action.targetId}`)}
								class="underline-offset-4 hover:underline"
							>
								{action.targetLabel ?? action.targetId}
							</a>
						{:else if action.targetLabel}
							<span>{action.targetLabel}</span>
						{/if}
						{#if action.metadata.from || action.metadata.to}
							<span class="text-muted-foreground">
								({action.metadata.from} → {action.metadata.to})
							</span>
						{/if}
						<span class="text-muted-foreground block text-xs">
							{formatDateTime(action.occurredAt)}{action.client
								? ` · ${action.client}`
								: ''}{action.country ? ` · ${action.country}` : ''}
						</span>
					</li>
				{/each}
			</ul>
		{/if}
	</Card>
</div>
