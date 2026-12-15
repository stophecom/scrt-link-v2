<script lang="ts">
	import ArrowRight from '@lucide/svelte/icons/arrow-right';

	import KpiGrid from '#lib/components/admin/kpi-grid.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const totals = $derived([
		{ key: 'users', label: 'Users', value: data.totals.users, href: localizeHref('/admin/users') },
		{
			key: 'organizations',
			label: 'Organizations',
			value: data.totals.organizations,
			href: localizeHref('/admin/organizations')
		},
		{
			key: 'paying-users',
			label: 'Paying users',
			hint: 'Users on a paid personal plan',
			value: data.paying.users
		},
		{
			key: 'paying-organizations',
			label: 'Paying organizations',
			hint: 'Organizations on a paid plan',
			value: data.paying.organizations
		},
		{ key: 'secrets', label: 'Secrets (all time)', value: data.totals.secrets },
		{ key: 'requests', label: 'Secret requests (all time)', value: data.totals.secretRequests },
		{
			key: 'white-label',
			label: 'Published white-label sites',
			value: data.totals.whiteLabelSites
		}
	]);
</script>

<div class="mb-6 flex flex-wrap items-center justify-between gap-4">
	<h1 class="text-2xl font-bold">{m.admin_nav_overview()}</h1>
	<Button variant="outline" size="sm" href={localizeHref('/admin/stats')}>
		{m.admin_nav_stats()}
		<ArrowRight class="ml-1 h-4 w-4" />
	</Button>
</div>

<section class="mb-10" aria-labelledby="overview-recent">
	<h2 id="overview-recent" class="mb-3 text-lg font-semibold">Last 30 days</h2>
	<KpiGrid items={data.kpis} previousLabel="30 days before" />
</section>

<section aria-labelledby="overview-totals">
	<h2 id="overview-totals" class="mb-3 text-lg font-semibold">Now</h2>
	<KpiGrid items={totals} />
</section>
