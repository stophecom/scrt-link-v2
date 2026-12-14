<script lang="ts">
	import ChartNoAxesCombined from '@lucide/svelte/icons/chart-no-axes-combined';
	import ConciergeBell from '@lucide/svelte/icons/concierge-bell';
	import Factory from '@lucide/svelte/icons/factory';
	import KeyRound from '@lucide/svelte/icons/key-round';
	import Link from '@lucide/svelte/icons/link';
	import LogOut from '@lucide/svelte/icons/log-out';
	import Menu from '@lucide/svelte/icons/menu';
	import Plus from '@lucide/svelte/icons/plus';
	import SettingsGroup from '@lucide/svelte/icons/settings';
	import User from '@lucide/svelte/icons/user';
	import { QueryClient, QueryClientProvider } from '@tanstack/svelte-query';
	import type { Snippet } from 'svelte';

	import { clearMasterKey, isKeyUnlocked, tryRestoreKey } from '#lib/client/key-manager.ts';
	import MarketingPrompt from '#lib/components/blocks/marketing-prompt.svelte';
	import PageTitle from '#lib/components/blocks/page-title.svelte';
	import PageWrapper from '#lib/components/blocks/page-wrapper.svelte';
	import WelcomeWizard from '#lib/components/blocks/welcome-wizard.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import * as DropdownMenu from '#lib/components/ui/dropdown-menu/index.js';
	import { Separator } from '#lib/components/ui/separator/index.ts';
	import { Spinner } from '#lib/components/ui/spinner/index.ts';
	import { Role } from '#lib/data/enums.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { withReturnPath } from '#lib/return-path.ts';
	import { browser } from '$app/env';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';

	// Create a client for react query
	const queryClient = new QueryClient({
		defaultOptions: {
			queries: {
				enabled: browser
			}
		}
	});

	let { children }: { children: Snippet } = $props();

	// Captured once at mount (NOT reactive): the wizard persists its own "seen" flag on
	// display, which flips page.data.showWelcomeWizard to false on the next load. Reading
	// it reactively would unmount the overlay mid-flow, so we snapshot the initial value.
	const showWelcomeWizard = page.data.showWelcomeWizard === true;
	// Same: answering it flips the flag, which would otherwise unmount it mid-animation.
	const showMarketingPrompt = page.data.showMarketingPrompt === true;
	const welcomeUserForm = page.data.welcomeUserForm;
	const welcomeOrganizationForm = page.data.welcomeOrganizationForm;
	const welcomeInviteForm = page.data.welcomeInviteForm;

	let pageTitle = $derived(page.data.pageTitle);

	// Centralized encryption key restoration
	let keyRestoreAttempted = $state(false);
	let encryptionEnabled = $derived(!!page.data.user?.encryptionEnabled);
	let encryptionUnlocked = $derived(keyRestoreAttempted && isKeyUnlocked());

	const encryptionRequiredPaths = ['/account/requests'];
	let routeRequiresEncryption = $derived(
		encryptionRequiredPaths.some((p) => page.url.pathname.includes(p))
	);
	let showEncryptionGate = $derived(
		routeRequiresEncryption && encryptionEnabled && !encryptionUnlocked
	);
	let showEncryptionSetup = $derived(routeRequiresEncryption && !encryptionEnabled);

	$effect(() => {
		if (browser) {
			const userId = page.data.user?.id;
			if (!userId) {
				clearMasterKey();
				keyRestoreAttempted = true;
				return;
			}
			tryRestoreKey(userId)
				.catch(() => false)
				.then(() => {
					keyRestoreAttempted = true;
				});
		}
	});

	const handleLogout = () => {
		return async ({ update }: { update: () => Promise<void> }) => {
			clearMasterKey();
			await update();
		};
	};

	// Navigation items
	const isAdmin = $derived(page.data.user?.role === Role.ADMIN);
	const userOrganizations = $derived(
		(page.data.userOrganizations ?? []) as { id: string; name: string }[]
	);

	type NavItem = { href: string; label: string; icon: typeof Link };

	const createNavItems: NavItem[] = $derived([
		{
			href: localizeHref('/account/secrets'),
			label: m.free_nimble_whale_fry(),
			icon: Link
		},
		{
			href: localizeHref('/account/requests'),
			label: m.calm_proud_ibis_list(),
			icon: ConciergeBell
		}
	]);

	const personalNavItems: NavItem[] = $derived([
		{
			href: localizeHref('/account/profile'),
			label: m.novel_proud_anaconda_zoom(),
			icon: User
		},
		{
			href: localizeHref('/account/settings'),
			label: m.nimble_quick_bird_sew(),
			icon: SettingsGroup
		},
		{
			href: localizeHref('/account/api'),
			label: m.super_funny_jackal_pause(),
			icon: KeyRound
		},
		...(isAdmin
			? [
					{
						href: localizeHref('/account/admin'),
						label: 'Admin',
						icon: ChartNoAxesCombined
					}
				]
			: [])
	]);

	const orgNavItems: NavItem[] = $derived(
		userOrganizations.map((org) => ({
			href: localizeHref(`/account/org/${org.id}`),
			label: org.name,
			icon: Factory
		}))
	);

	// Sidebar sections; the organization section offers to create one when empty.
	const navSections = $derived([
		{ title: m.nav_section_create(), items: createNavItems },
		{ title: m.lean_bold_worm_grow(), items: personalNavItems },
		{
			title: `${m.wild_inner_fox_honor()} / ${m.bold_slim_ram_roam()}`,
			items: orgNavItems,
			emptyItem: {
				href: localizeHref('/account/org/create'),
				label: m.drab_dark_squirrel_fetch(),
				icon: Plus
			}
		}
	]);

	const navItems = $derived(navSections.flatMap((section) => section.items));

	let currentPath = $derived(page.url.pathname);
	let currentItem = $derived(
		navItems.find((item) => currentPath.startsWith(item.href)) || navItems[0]
	);
</script>

<QueryClientProvider client={queryClient}>
	<PageWrapper metaTitle={currentItem.label}>
		<Container variant="wide" class="py-6">
			<div class="flex flex-col space-y-8 lg:flex-row lg:space-y-0 lg:space-x-12">
				<!-- Mobile Navigation (Dropdown) -->
				<div class="mb-4 block lg:hidden">
					<DropdownMenu.Root>
						<DropdownMenu.Trigger>
							{#snippet child({ props })}
								<Button {...props} variant="outline" class="w-full justify-between">
									<span class="flex items-center">
										{#if currentItem}
											<svelte:component this={currentItem.icon} class="mr-2 h-4 w-4" />
											{currentItem.label}
										{/if}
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
									{#each section.items.length ? section.items : section.emptyItem ? [section.emptyItem] : [] as item (item.href)}
										<DropdownMenu.Item
											class={currentPath.startsWith(item.href) ? 'bg-muted font-medium' : ''}
										>
											<a href={item.href} class="flex w-full min-w-0 items-center">
												<svelte:component this={item.icon} class="mr-2 h-4 w-4 shrink-0" />
												<span class="truncate">{item.label}</span>
											</a>
										</DropdownMenu.Item>
									{/each}
								</DropdownMenu.Group>
								<DropdownMenu.Separator />
							{/each}
							<DropdownMenu.Item>
								<form
									class="w-full"
									method="post"
									action="/account?/logout"
									use:enhance={handleLogout}
								>
									<button type="submit" class="flex w-full items-center text-left">
										<LogOut class="mr-2 h-4 w-4" />
										<span>{m.wacky_big_raven_honor()}</span>
									</button>
								</form>
							</DropdownMenu.Item>
						</DropdownMenu.Content>
					</DropdownMenu.Root>
				</div>

				<!-- Desktop Navigation (Sidebar) -->
				<aside class="hidden shrink-0 lg:block lg:w-1/4">
					<nav class="flex flex-col space-y-1">
						{#each navSections as section, index (section.title)}
							<div
								class="text-muted-foreground px-2 pb-1 text-xs font-medium tracking-wide uppercase {index
									? 'pt-4'
									: ''}"
							>
								{section.title}
							</div>
							{#each section.items.length ? section.items : section.emptyItem ? [section.emptyItem] : [] as item (item.href)}
								<Button
									href={item.href}
									variant={currentPath.startsWith(item.href) ? 'secondary' : 'ghost'}
									class="justify-start {currentPath.startsWith(item.href)
										? 'bg-muted hover:bg-muted'
										: 'hover:bg-transparent hover:underline'}"
								>
									<svelte:component this={item.icon} class="mr-2 h-4 w-4 shrink-0" />
									<span class="truncate">{item.label}</span>
								</Button>
							{/each}
						{/each}
					</nav>
					<Separator class="my-2" />
					<div class="mt-1">
						<form method="post" action="/account?/logout" use:enhance={handleLogout}>
							<Button
								type="submit"
								variant="ghost"
								class="w-full justify-start hover:bg-transparent hover:underline"
							>
								<LogOut class="mr-2 h-4 w-4" />
								{m.wacky_big_raven_honor()}
							</Button>
						</form>
					</div>
				</aside>

				<!-- Main Content Area -->
				<div class="min-w-0 flex-1 lg:max-w-3xl">
					<PageTitle class="xs:text-2xl sr-only mb-4 text-2xl md:text-4xl" title={pageTitle} />

					{#if routeRequiresEncryption && !keyRestoreAttempted}
						<div class="flex justify-center py-12">
							<Spinner class="h-6 w-6" />
						</div>
					{:else if showEncryptionSetup}
						<Card>
							<div class="py-8 text-center">
								<p class="text-muted-foreground mb-4">{m.tense_calm_seal_warn()}</p>
								<Button href={localizeHref('/account/settings')}>{m.bold_safe_tiger_lock()}</Button>
							</div>
						</Card>
					{:else if showEncryptionGate}
						<Card>
							<div class="py-8 text-center">
								<p class="text-muted-foreground mb-4">{m.dim_quiet_raven_lock()}</p>
								<Button
									href={withReturnPath(
										localizeHref('/encryption'),
										page.url.pathname + page.url.search
									)}
								>
									{m.maroon_heavy_lemur_emerge()}
								</Button>
							</div>
						</Card>
					{:else}
						{@render children()}
					{/if}
				</div>
			</div>
		</Container>
	</PageWrapper>

	{#if showWelcomeWizard && welcomeUserForm && welcomeOrganizationForm && welcomeInviteForm}
		<WelcomeWizard
			userForm={welcomeUserForm}
			organizationForm={welcomeOrganizationForm}
			inviteForm={welcomeInviteForm}
		/>
	{:else if showMarketingPrompt}
		<MarketingPrompt />
	{/if}
</QueryClientProvider>
