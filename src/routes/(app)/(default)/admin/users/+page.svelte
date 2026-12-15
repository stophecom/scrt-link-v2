<script lang="ts">
	import Search from '@lucide/svelte/icons/search';
	import ShieldUser from '@lucide/svelte/icons/shield-user';
	import { Select as SelectBitsUI } from 'bits-ui';
	import { SvelteURLSearchParams } from 'svelte/reactivity';

	import Button from '#lib/components/ui/button/button.svelte';
	import Input from '#lib/components/ui/input/input.svelte';
	import * as Select from '#lib/components/ui/select/index.ts';
	import * as Table from '#lib/components/ui/table/index.ts';
	import { Role } from '#lib/data/enums.ts';
	import { formatDate, formatNumber } from '#lib/i18n.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const roleOptions = $derived([
		{ value: '', label: m.admin_users_filter_role_all() },
		{ value: Role.ADMIN, label: m.admin_role_admin() },
		{ value: Role.USER, label: m.admin_role_user() }
	]);
	const roleLabel = $derived(
		roleOptions.find((option) => option.value === data.filters.role)?.label
	);

	/** The current list URL with `changes` applied; a new filter starts at page 1. */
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
</script>

<h1 class="mb-6 text-2xl font-bold">{m.admin_nav_users()}</h1>

<div class="mb-4 flex flex-wrap items-end gap-3">
	<form method="GET" class="flex min-w-64 flex-1 items-center gap-2" role="search">
		<label for="admin-user-search" class="sr-only">{m.admin_users_search_placeholder()}</label>
		<Input
			id="admin-user-search"
			type="search"
			name="q"
			value={data.filters.query}
			placeholder={m.admin_users_search_placeholder()}
			autocomplete="off"
			class="flex-1"
		/>
		{#if data.filters.role}
			<input type="hidden" name="role" value={data.filters.role} />
		{/if}
		<Button type="submit" variant="outline">
			<Search class="h-4 w-4" />
			<span class="sr-only sm:not-sr-only">{m.admin_users_search_button()}</span>
		</Button>
	</form>

	<Select.Root
		type="single"
		value={data.filters.role}
		onValueChange={(value) => goto(listHref({ role: value }))}
	>
		<Select.Trigger class="min-w-40" aria-label={m.admin_users_col_role()}>
			<span class="truncate">{roleLabel}</span>
		</Select.Trigger>
		<Select.Content>
			<SelectBitsUI.Viewport class="p-1">
				{#each roleOptions as option (option.value)}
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

<p class="text-muted-foreground mb-2 text-sm" data-testid="admin-users-total">
	{m.admin_users_count({ count: formatNumber(data.total) })}
</p>

{#if data.users.length === 0}
	<p class="text-muted-foreground py-8 text-center">{m.admin_users_empty()}</p>
{:else}
	<Table.Root>
		<Table.Header>
			<Table.Row>
				<Table.Head>{m.admin_users_col_user()}</Table.Head>
				<Table.Head>{m.admin_users_col_role()}</Table.Head>
				<Table.Head class="hidden md:table-cell">{m.admin_users_col_tier()}</Table.Head>
				<Table.Head class="hidden text-right sm:table-cell">
					{m.admin_users_col_last_login()}
				</Table.Head>
				<Table.Head class="hidden text-right md:table-cell">
					{m.admin_users_col_created()}
				</Table.Head>
			</Table.Row>
		</Table.Header>
		<Table.Body>
			{#each data.users as item (item.id)}
				<Table.Row>
					<Table.Cell class="max-w-[260px]">
						<a
							href={localizeHref(`/admin/users/${item.id}`)}
							class="block truncate font-medium underline-offset-4 hover:underline"
						>
							{item.email}
						</a>
						{#if item.name}
							<span class="text-muted-foreground block truncate text-xs">{item.name}</span>
						{/if}
					</Table.Cell>
					<Table.Cell>
						{#if item.role === Role.ADMIN}
							<span class="text-primary inline-flex items-center gap-1 text-sm font-medium">
								<ShieldUser class="h-4 w-4" />
								{m.admin_role_admin()}
							</span>
						{:else}
							<span class="text-muted-foreground text-sm">{m.admin_role_user()}</span>
						{/if}
					</Table.Cell>
					<Table.Cell class="hidden md:table-cell">{item.subscriptionTier ?? '—'}</Table.Cell>
					<Table.Cell class="hidden text-right sm:table-cell">
						{item.lastLoginAt ? formatDate(item.lastLoginAt) : m.admin_never()}
					</Table.Cell>
					<Table.Cell class="hidden text-right md:table-cell">
						{formatDate(item.createdAt)}
					</Table.Cell>
				</Table.Row>
			{/each}
		</Table.Body>
	</Table.Root>
{/if}

{#if data.pageCount > 1}
	<nav class="mt-4 flex items-center justify-between gap-2" aria-label={m.admin_pagination_label()}>
		<Button
			variant="outline"
			size="sm"
			href={data.page > 1 ? listHref({ page: data.page - 1 }) : undefined}
			disabled={data.page <= 1}
		>
			{m.admin_pagination_previous()}
		</Button>
		<span class="text-muted-foreground text-sm">
			{m.admin_pagination_status({ page: data.page, pageCount: data.pageCount })}
		</span>
		<Button
			variant="outline"
			size="sm"
			href={data.page < data.pageCount ? listHref({ page: data.page + 1 }) : undefined}
			disabled={data.page >= data.pageCount}
		>
			{m.admin_pagination_next()}
		</Button>
	</nav>
{/if}
