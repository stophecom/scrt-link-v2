<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import { Select as SelectBitsUI } from 'bits-ui';
	import { SvelteURLSearchParams } from 'svelte/reactivity';

	import HBars from '#lib/components/admin/h-bars.svelte';
	import Pagination from '#lib/components/admin/pagination.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import Input from '#lib/components/ui/input/input.svelte';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { TierOptions } from '#lib/data/enums.ts';
	import { formatDate, formatNumber } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Sort = PageData['filters']['sort'];

	const tierOptions = $derived([
		{ value: '', label: m.admin_orgs_filter_tier_all() },
		...Object.values(TierOptions).map((tier) => ({ value: tier, label: tier }))
	]);
	const tierLabel = $derived(
		tierOptions.find((option) => option.value === data.filters.tier)?.label
	);

	const columns: { key: Sort; label: () => string; numeric: boolean; class?: string }[] = [
		{ key: 'name', label: m.admin_orgs_col_organization, numeric: false },
		{ key: 'tier', label: m.admin_users_col_tier, numeric: false, class: 'hidden md:table-cell' },
		{ key: 'members', label: m.admin_orgs_col_members, numeric: true },
		{
			key: 'secrets',
			label: m.admin_orgs_col_secrets,
			numeric: true,
			class: 'hidden sm:table-cell'
		},
		{
			key: 'created',
			label: m.admin_orgs_col_created,
			numeric: true,
			class: 'hidden md:table-cell'
		}
	];

	/** The current list URL with `changes` applied; a new filter or sort starts at page 1. */
	const listHref = (changes: Record<string, string | number>) => {
		const params = new SvelteURLSearchParams(page.url.search);
		if (!('page' in changes)) params.delete('page');
		for (const [key, value] of Object.entries(changes)) {
			if (value === '' || value === 1) params.delete(key);
			else params.set(key, String(value));
		}
		const query = params.toString();
		return `${page.url.pathname}${query ? `?${query}` : ''}`;
	};

	/** Clicking the sorted column flips the direction; another column starts descending (names A→Z). */
	const sortHref = (key: Sort) => {
		const ascending = key === data.filters.sort ? !data.filters.ascending : key === 'name';
		return listHref({ sort: key === 'created' ? '' : key, dir: ascending ? 'asc' : '' });
	};
</script>

<h1 class="mb-6 text-2xl font-bold">{m.admin_nav_organizations()}</h1>

<Card class="mb-6" title="Organizations by plan">
	<HBars items={data.tiers} share="total" />
</Card>

<div class="mb-4 flex flex-wrap items-end gap-3">
	<form method="GET" class="flex min-w-64 flex-1 items-center gap-2" role="search">
		<label for="admin-org-search" class="sr-only">{m.admin_orgs_search_placeholder()}</label>
		<Input
			id="admin-org-search"
			type="search"
			name="q"
			value={data.filters.query}
			placeholder={m.admin_orgs_search_placeholder()}
			autocomplete="off"
			class="flex-1"
		/>
		{#if data.filters.tier}
			<input type="hidden" name="tier" value={data.filters.tier} />
		{/if}
		<Button type="submit" variant="outline">
			<Search class="h-4 w-4" />
			<span class="sr-only sm:not-sr-only">{m.admin_users_search_button()}</span>
		</Button>
	</form>

	<Select.Root
		type="single"
		value={data.filters.tier}
		onValueChange={(value) => goto(listHref({ tier: value }))}
	>
		<Select.Trigger class="min-w-44" aria-label={m.admin_users_col_tier()}>
			<span class="truncate">{tierLabel}</span>
		</Select.Trigger>
		<Select.Content>
			<SelectBitsUI.Viewport class="p-1">
				{#each tierOptions as option (option.value)}
					<Select.Item
						class="data-highlighted:bg-muted flex h-10 w-full cursor-pointer items-center rounded-md px-3 text-sm outline-hidden select-none"
						value={option.value}
						label={option.label}
					></Select.Item>
				{/each}
			</SelectBitsUI.Viewport>
		</Select.Content>
	</Select.Root>
</div>

<p class="text-muted-foreground mb-2 text-sm" data-testid="admin-orgs-total">
	{m.admin_users_count({ count: formatNumber(data.total) })}
</p>

{#if data.organizations.length === 0}
	<p class="text-muted-foreground py-8 text-center">{m.admin_orgs_empty()}</p>
{:else}
	<Table.Root>
		<Table.Header>
			<Table.Row>
				{#each columns as column (column.key)}
					<Table.Head
						class="{column.numeric ? 'text-right' : ''} {column.class ?? ''}"
						aria-sort={data.filters.sort === column.key
							? data.filters.ascending
								? 'ascending'
								: 'descending'
							: 'none'}
					>
						<a
							href={sortHref(column.key)}
							data-sveltekit-noscroll
							class="hover:text-foreground inline-flex items-center gap-1 {column.numeric
								? 'flex-row-reverse'
								: ''}"
						>
							{column.label()}
							<span class="text-muted-foreground text-xs" aria-hidden="true">
								{#if data.filters.sort === column.key}{data.filters.ascending ? '↑' : '↓'}{/if}
							</span>
						</a>
					</Table.Head>
				{/each}
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.organizations as item (item.id)}
				<Table.Row>
					<Table.Cell class="max-w-[260px]">
						<a
							href={localizeHref(`/admin/organizations/${item.id}`)}
							class="block truncate font-medium underline-offset-4 hover:underline"
						>
							{item.name}
						</a>
						{#if item.customDomain}
							<span
								class="block truncate text-xs {item.published
									? 'text-success'
									: 'text-muted-foreground'}"
							>
								{item.customDomain}
							</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="hidden md:table-cell">{item.tier ?? '—'}</Table.Cell>
					<Table.Cell class="text-right">{formatNumber(item.memberCount)}</Table.Cell>
					<Table.Cell class="hidden text-right sm:table-cell">
						{formatNumber(item.totalSecrets)}
					</Table.Cell>
					<Table.Cell class="hidden text-right md:table-cell">
						{item.createdAt ? formatDate(item.createdAt) : '—'}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
{/if}

<Pagination
	page={data.page}
	pageCount={data.pageCount}
	href={(target) => listHref({ page: target })}
/>
