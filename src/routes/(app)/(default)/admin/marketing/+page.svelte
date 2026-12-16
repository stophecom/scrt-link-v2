<script lang="ts">
	import BarChart from '#lib/components/admin/bar-chart.svelte';
	import { formatCount, percentOf } from '#lib/components/admin/format.ts';
	import HBars from '#lib/components/admin/h-bars.svelte';
	import KpiGrid from '#lib/components/admin/kpi-grid.svelte';
	import RangeHeader from '#lib/components/admin/range-header.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const kpis = $derived([
		{ key: 'signups', label: 'New users', value: data.signups },
		{
			key: 'attributed',
			label: 'From a campaign',
			hint: 'Signups whose visit had a utm_source',
			value: data.attributed
		},
		{ key: 'opted-in', label: 'Marketing opt-ins', value: data.consent.optedIn },
		{ key: 'opted-out', label: 'Marketing opt-outs', value: data.consent.optedOut }
	]);

	const asked = $derived(data.consent.asked);
</script>

<RangeHeader title={m.admin_nav_marketing()} range={data.range} from={data.from} to={data.to} />

<section class="mb-10" aria-label="Key figures">
	<KpiGrid items={kpis} />
</section>

<section class="mb-10" aria-labelledby="marketing-trend">
	<h2 id="marketing-trend" class="mb-4 text-lg font-semibold">Signups over time</h2>
	<BarChart
		title="New users"
		bucket={data.bucket}
		series={[{ label: 'From a campaign' }, { label: 'Direct or unknown', tone: 'muted' }]}
		points={data.series.map((point) => ({
			at: point.at,
			values: [point.attributed, point.direct]
		}))}
		height={160}
	/>
	<p class="text-muted-foreground mt-3 text-sm">
		{percentOf(data.attributed, data.signups)}% of signups in this period came from a tagged
		campaign link. Only signups in the same browser session as the campaign visit are attributed.
	</p>
</section>

<section class="mb-10" aria-labelledby="marketing-sources">
	<h2 id="marketing-sources" class="mb-4 text-lg font-semibold">Where signups came from</h2>
	<div class="grid gap-6 lg:grid-cols-3">
		<Card title="Source">
			<HBars items={data.sources} share="total" empty="No tagged signups in this period." />
		</Card>
		<Card title="Medium">
			<HBars items={data.mediums} share="total" empty="No medium in this period." />
		</Card>
		<Card title="Campaign">
			<HBars items={data.campaignNames} share="total" empty="No campaign in this period." />
		</Card>
	</div>
</section>

<section class="mb-10" aria-labelledby="marketing-campaigns">
	<h2 id="marketing-campaigns" class="mb-2 text-lg font-semibold">Campaign results</h2>
	<p class="text-muted-foreground mb-4 text-sm">
		How far each campaign's signups have got: verified their email, created a secret or request, pay
		(personally or through an organization).
	</p>
	{#if data.campaigns.length === 0}
		<p class="text-muted-foreground text-sm">No tagged signups in this period.</p>
	{:else}
		<Table.Root>
			<Table.Header>
				<Table.Row>
					<Table.Head>Source / medium</Table.Head>
					<Table.Head>Campaign</Table.Head>
					<Table.Head class="text-right">Signups</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">Verified</Table.Head>
					<Table.Head class="hidden text-right sm:table-cell">Activated</Table.Head>
					<Table.Head class="text-right">Paying</Table.Head>
				</Table.Row>
			</Table.Header>
			<Table.Body>
				{#each data.campaigns as row (`${row.source}|${row.medium}|${row.campaign}`)}
					<Table.Row>
						<Table.Cell class="max-w-[200px] truncate">
							{row.source}{row.medium ? ` / ${row.medium}` : ''}
						</Table.Cell>
						<Table.Cell class="max-w-[200px] truncate">{row.campaign ?? '—'}</Table.Cell>
						<Table.Cell class="text-right tabular-nums">{formatCount(row.signups)}</Table.Cell>
						<Table.Cell class="hidden text-right tabular-nums sm:table-cell">
							{percentOf(row.verified, row.signups)}%
						</Table.Cell>
						<Table.Cell class="hidden text-right tabular-nums sm:table-cell">
							{percentOf(row.activated, row.signups)}%
						</Table.Cell>
						<Table.Cell class="text-right tabular-nums">
							{formatCount(row.paying)}
							<span class="text-muted-foreground">({percentOf(row.paying, row.signups)}%)</span>
						</Table.Cell>
					</Table.Row>
				{/each}
			</Table.Body>
		</Table.Root>
	{/if}
</section>

<section aria-labelledby="marketing-audience">
	<h2 id="marketing-audience" class="mb-4 text-lg font-semibold">Audience</h2>
	<div class="grid gap-6 lg:grid-cols-2">
		<Card title="Work or personal email">
			<p class="text-muted-foreground mb-4 text-sm">Signups in this period, by email domain.</p>
			<HBars items={data.domains.split} share="total" />
			<h3 class="mt-6 mb-2 text-sm font-semibold">Most common company domains</h3>
			<HBars items={data.domains.workDomains} empty="No work email signups in this period." />
		</Card>
		<Card title="Marketing consent (now)">
			<dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-2 text-sm">
				<dt class="text-muted-foreground">Subscribed</dt>
				<dd class="text-right font-semibold tabular-nums">
					{formatCount(data.consent.subscribed)}
					<span class="text-muted-foreground font-normal">
						({percentOf(data.consent.subscribed, data.consent.users)}% of users)
					</span>
				</dd>
				<dt class="text-muted-foreground">Asked</dt>
				<dd class="text-right font-semibold tabular-nums">{formatCount(asked)}</dd>
				<dt class="text-muted-foreground">Said yes when asked</dt>
				<dd class="text-right font-semibold tabular-nums">
					{percentOf(data.consent.accepted, asked)}%
				</dd>
			</dl>
		</Card>
	</div>
</section>
