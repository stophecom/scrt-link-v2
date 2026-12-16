<script lang="ts">
	import Activity from '@lucide/svelte/icons/activity';
	import ArrowLeft from '@lucide/svelte/icons/arrow-left';
	import ChartColumn from '@lucide/svelte/icons/chart-column';
	import Factory from '@lucide/svelte/icons/factory';
	import LayoutDashboard from '@lucide/svelte/icons/layout-dashboard';
	import Mail from '@lucide/svelte/icons/mail';
	import Megaphone from '@lucide/svelte/icons/megaphone';
	import Menu from '@lucide/svelte/icons/menu';
	import Users from '@lucide/svelte/icons/users';
	import type { Snippet } from 'svelte';

	import PageWrapper from '#lib/components/blocks/page-wrapper.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Separator } from '#lib/components/ui/separator/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { deLocalizeHref, localizeHref } from '#lib/paraglide/runtime.js';
	import { page } from '$app/state';

	let { children }: { children: Snippet } = $props();

	type NavItem = { href: string; label: string; icon: typeof Users };
	type NavSection = { title: string; items: NavItem[] };

	const navSections: NavSection[] = $derived([
		{
			title: m.admin_nav_section_insights(),
			items: [
				{ href: '/admin', label: m.admin_nav_overview(), icon: LayoutDashboard },
				{ href: '/admin/stats', label: m.admin_nav_stats(), icon: ChartColumn },
				{ href: '/admin/marketing', label: m.admin_nav_marketing(), icon: Megaphone }
			]
		},
		{
			title: m.admin_nav_section_people(),
			items: [
				{ href: '/admin/users', label: m.admin_nav_users(), icon: Users },
				{ href: '/admin/organizations', label: m.admin_nav_organizations(), icon: Factory }
			]
		},
		{
			title: m.admin_nav_section_operations(),
			items: [{ href: '/admin/monitoring', label: m.admin_nav_monitoring(), icon: Activity }]
		},
		{
			title: m.admin_nav_section_tools(),
			items: [{ href: '/admin/email-previews', label: m.admin_nav_email_previews(), icon: Mail }]
		}
	]);

	const navItems = $derived(navSections.flatMap((section) => section.items));

	// Compared without the locale prefix. `/admin` is a prefix of every item, so it
	// only matches itself; the others also match their sub-pages.
	const currentPath = $derived(deLocalizeHref(page.url.pathname));
	const isActive = (href: string) =>
		href === '/admin' ? currentPath === href : currentPath.startsWith(href);
	const currentItem = $derived(navItems.find((item) => isActive(item.href)) ?? navItems[0]);
</script>

<svelte:head>
	<meta name="robots" content="noindex, nofollow" />
</svelte:head>

<PageWrapper metaTitle={`${m.admin_title()} · ${currentItem.label}`}>
	<Container variant="wide" class="py-6">
		<div class="flex flex-col space-y-8 lg:flex-row lg:space-y-0 lg:space-x-12">
			<!-- Mobile navigation -->
			<div class="mb-4 block lg:hidden">
				<DropdownMenu.Root>
					<DropdownMenu.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="outline" class="w-full justify-between">
								<span class="flex items-center">
									<currentItem.icon class="mr-2 h-4 w-4" />
									{currentItem.label}
								</span>
								<Menu class="h-4 w-4 opacity-50" />
							</Button>
						{/snippet}
					</DropdownMenu.Trigger>
					<DropdownMenu.Content class="w-[var(--bits-dropdown-menu-anchor-width)]">
						{#each navSections as section (section.title)}
							<DropdownMenu.Group>
								<DropdownMenu.Label
									class="text-muted-foreground px-2 py-1 text-xs font-medium tracking-wide uppercase"
								>
									{section.title}
								</DropdownMenu.Label>
								{#each section.items as item (item.href)}
									<DropdownMenu.Item class={isActive(item.href) ? 'bg-muted font-medium' : ''}>
										{#snippet child({ props })}
											<a href={localizeHref(item.href)} {...props}>
												<item.icon class="mr-2 h-4 w-4 shrink-0" />
												<span class="truncate">{item.label}</span>
											</a>
										{/snippet}
									</DropdownMenu.Item>
								{/each}
							</DropdownMenu.Group>
							<DropdownMenu.Separator />
						{/each}
						<DropdownMenu.Item>
							{#snippet child({ props })}
								<a href={localizeHref('/account')} {...props}>
									<ArrowLeft class="mr-2 h-4 w-4" />
									{m.admin_nav_back_to_account()}
								</a>
							{/snippet}
						</DropdownMenu.Item>
					</DropdownMenu.Content>
				</DropdownMenu.Root>
			</div>

			<!-- Desktop navigation -->
			<aside class="hidden shrink-0 lg:block lg:w-1/5">
				<nav class="flex flex-col space-y-1" aria-label={m.admin_title()}>
					{#each navSections as section, index (section.title)}
						<div
							class="text-muted-foreground px-2 pb-1 text-xs font-medium tracking-wide uppercase {index
								? 'pt-4'
								: ''}"
						>
							{section.title}
						</div>
						{#each section.items as item (item.href)}
							<Button
								href={localizeHref(item.href)}
								variant={isActive(item.href) ? 'secondary' : 'ghost'}
								aria-current={isActive(item.href) ? 'page' : undefined}
								class="justify-start {isActive(item.href)
									? 'bg-muted hover:bg-muted'
									: 'hover:bg-transparent hover:underline'}"
							>
								<item.icon class="mr-2 h-4 w-4 shrink-0" />
								<span class="truncate">{item.label}</span>
							</Button>
						{/each}
					{/each}
				</nav>
				<Separator class="my-2" />
				<Button
					href={localizeHref('/account')}
					variant="ghost"
					class="w-full justify-start hover:bg-transparent hover:underline"
				>
					<ArrowLeft class="mr-2 h-4 w-4" />
					{m.admin_nav_back_to_account()}
				</Button>
			</aside>

			<div class="min-w-0 flex-1">
				{@render children()}
			</div>
		</div>
	</Container>
</PageWrapper>
