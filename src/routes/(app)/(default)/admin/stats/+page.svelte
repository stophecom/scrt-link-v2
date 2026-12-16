<script lang="ts">
	import { bucketTitle } from '#lib/admin/period.ts';
	import BarChart from '#lib/components/admin/bar-chart.svelte';
	import { formatCount } from '#lib/components/admin/format.ts';
	import HBars from '#lib/components/admin/h-bars.svelte';
	import KpiGrid from '#lib/components/admin/kpi-grid.svelte';
	import RangeHeader from '#lib/components/admin/range-header.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type SeriesKey = keyof Omit<PageData['series'][number], 'at'>;

	const CHARTS: { key: SeriesKey; title: string }[] = [
		{ key: 'signups', title: 'New users' },
		{ key: 'signins', title: 'Sign-ins' },
		{ key: 'secrets', title: 'Secrets created' },
		{ key: 'retrieved', title: 'Secrets retrieved' },
		{ key: 'requests', title: 'Secret requests' },
		{ key: 'responses', title: 'Responses' },
		{ key: 'organizations', title: 'New organizations' },
		{ key: 'subscriptions', title: 'New subscriptions' }
	];

	const CHANNEL_LABELS: Record<string, string> = {
		web: 'Website',
		api: 'API',
		mcp: 'AI agents (MCP)',
		white_label: 'White-label sites'
	};
	const SIGNUP_LABELS: Record<string, string> = { email: 'Email and password', google: 'Google' };
	const relabel = (items: { label: string; value: number }[], labels: Record<string, string>) =>
		items.map((item) => ({ ...item, label: labels[item.label] ?? item.label }));
	const capitalize = (items: { label: string; value: number }[]) =>
		items.map((item) => ({
			...item,
			label: item.label.charAt(0).toUpperCase() + item.label.slice(1)
		}));
</script>

<RangeHeader title={m.admin_nav_stats()} range={data.range} from={data.from} to={data.to} />

<section class="mb-10" aria-label="Key figures">
	<KpiGrid items={data.kpis} />
</section>

<section class="mb-10" aria-labelledby="stats-trend">
	<h2 id="stats-trend" class="mb-4 text-lg font-semibold">Over time</h2>
	<div class="grid gap-x-8 gap-y-10 sm:grid-cols-2">
		{#each CHARTS as chart (chart.key)}
			<BarChart
				title={chart.title}
				bucket={data.bucket}
				points={data.series.map((point) => ({ at: point.at, values: [point[chart.key]] }))}
			/>
		{/each}
	</div>
	<details class="mt-6">
		<summary class="text-muted-foreground cursor-pointer text-sm">Show as table</summary>
		<div class="mt-3 max-h-96 overflow-auto">
			<table class="w-full text-sm tabular-nums">
				<thead class="bg-card sticky top-0">
					<tr class="text-muted-foreground border-b text-left">
						<th scope="col" class="py-2 pr-4 font-medium">Period</th>
						{#each CHARTS as chart (chart.key)}
							<th scope="col" class="py-2 pr-4 text-right font-medium">{chart.title}</th>
						{/each}
					</tr>
				</thead>
				<tbody>
					{#each data.series as point (point.at)}
						<tr class="border-b">
							<th scope="row" class="py-1.5 pr-4 text-left font-normal">
								{bucketTitle(point.at, data.bucket)}
							</th>
							{#each CHARTS as chart (chart.key)}
								<td class="py-1.5 pr-4 text-right">{formatCount(point[chart.key])}</td>
							{/each}
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</details>
</section>

<section class="mb-10" aria-labelledby="stats-period">
	<h2 id="stats-period" class="mb-4 text-lg font-semibold">In this period</h2>
	<div class="grid gap-6 lg:grid-cols-2">
		<Card title="Signups: how far they got">
			<p class="text-muted-foreground mb-4 text-sm">
				Accounts created in this period and what they have done since.
			</p>
			<HBars items={data.funnel} share="first" />
		</Card>
		<Card title="Secrets by type">
			<HBars items={capitalize(data.secretTypes)} share="total" />
		</Card>
		<Card title="Secrets by channel">
			<HBars items={relabel(data.channels, CHANNEL_LABELS)} share="total" />
		</Card>
		<Card title="Signup method">
			<HBars items={relabel(data.signupMethods, SIGNUP_LABELS)} share="total" />
		</Card>
	</div>
</section>

<section aria-labelledby="stats-now">
	<h2 id="stats-now" class="mb-4 text-lg font-semibold">Now</h2>
	<div class="grid gap-6 lg:grid-cols-2">
		<Card title="Users by plan">
			<HBars items={data.tiers.users} share="total" />
		</Card>
		<Card title="Organizations by plan">
			<HBars items={data.tiers.organizations} share="total" />
		</Card>
		<Card title="Feature adoption">
			<p class="text-muted-foreground mb-4 text-sm">Share of all users.</p>
			<HBars items={data.adoption} max={100} unit="%" />
		</Card>
		<Card title="Secrets by type (all time)">
			<p class="text-muted-foreground mb-4 text-sm">
				{formatCount(data.lifetime.secrets)} secrets and {formatCount(data.lifetime.secretRequests)} secret
				requests since launch.
			</p>
			<HBars items={data.lifetime.secretTypes} share="total" />
		</Card>
	</div>
</section>
