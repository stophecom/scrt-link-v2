<script lang="ts">
	// Shell of the developer docs: a slim top bar, the section navigation (a drawer on small
	// screens) and the page. Pages set their own width: DocsArticle for a reading column,
	// DocsSplit sections (with `wide`) for reference pages with a code column.
	import '#lib/components/docs/docs.css';

	import Menu from '@lucide/svelte/icons/menu';
	import X from '@lucide/svelte/icons/x';
	import type { Snippet } from 'svelte';

	import Logo from '#lib/assets/images/logo.svg?component';
	import DarkModeSwitcher from '#lib/components/blocks/dark-mode-switcher.svelte';
	import { codeCopy } from '#lib/components/docs/code-copy.ts';
	import DocsSidebar from '#lib/components/docs/docs-sidebar.svelte';
	import { githubUrl } from '#lib/data/app.ts';
	import { docsNav } from '#lib/data/docs-nav.ts';
	import { deLocalizeHref, localizeHref } from '#lib/paraglide/runtime.js';
	import { afterNavigate } from '$app/navigation';
	import { page } from '$app/state';

	let { children }: { children: Snippet } = $props();

	const pathname = $derived(deLocalizeHref(page.url.pathname));

	let menuOpen = $state(false);
	afterNavigate(() => (menuOpen = false));

	const topLinks = [
		{ label: 'API reference', href: '/docs/api' },
		{ label: 'API keys', href: '/account/api' }
	];
</script>

<svelte:window onkeydown={(event) => event.key === 'Escape' && (menuOpen = false)} />

<div class="docs-root min-h-screen" {@attach codeCopy}>
	<header
		class="border-border bg-background/90 supports-[backdrop-filter]:bg-background/75 sticky top-0 z-30 h-[var(--docs-topbar-height)] border-b backdrop-blur"
	>
		<div class="flex h-full items-center gap-3 px-4 sm:px-6">
			<button
				type="button"
				class="text-muted-foreground hover:text-foreground -ml-1 inline-flex h-9 w-9 items-center justify-center rounded-md lg:hidden"
				aria-expanded={menuOpen}
				aria-controls="docs-sidebar"
				onclick={() => (menuOpen = !menuOpen)}
			>
				{#if menuOpen}<X class="h-5 w-5" />{:else}<Menu class="h-5 w-5" />{/if}
				<span class="sr-only">{menuOpen ? 'Close navigation' : 'Open navigation'}</span>
			</button>

			<a href={localizeHref('/')} class="flex items-center gap-2" aria-label="scrt.link home">
				<Logo class="h-7 w-7" />
				<span class="text-foreground hidden font-semibold sm:inline">scrt.link</span>
			</a>
			<span class="bg-border h-5 w-px" aria-hidden="true"></span>
			<a href={localizeHref('/docs')} class="text-foreground font-medium">Docs</a>

			<nav aria-label="Docs shortcuts" class="ml-auto flex items-center gap-1 text-sm">
				{#each topLinks as link (link.href)}
					<a
						href={localizeHref(link.href)}
						class="text-muted-foreground hover:text-foreground hidden rounded-md px-3 py-1.5 transition-colors md:inline-block"
					>
						{link.label}
					</a>
				{/each}
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -->
				<a
					href={githubUrl}
					target="_blank"
					rel="noopener noreferrer"
					class="text-muted-foreground hover:text-foreground inline-flex h-9 w-9 items-center justify-center rounded-md"
					aria-label="scrt.link on GitHub"
				>
					<svg viewBox="0 0 24 24" class="h-4.5 w-4.5" fill="currentColor" aria-hidden="true">
						<path
							d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.604-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
						/>
					</svg>
				</a>
				<DarkModeSwitcher />
			</nav>
		</div>
	</header>

	<div class="lg:grid lg:grid-cols-[16rem_minmax(0,1fr)]">
		{#if menuOpen}
			<button
				type="button"
				class="fixed inset-0 top-[var(--docs-topbar-height)] z-20 bg-black/30 lg:hidden"
				aria-label="Close navigation"
				tabindex="-1"
				onclick={() => (menuOpen = false)}
			></button>
		{/if}
		<aside
			id="docs-sidebar"
			class="border-border bg-background fixed top-[var(--docs-topbar-height)] bottom-0 left-0 z-20 w-72 max-w-[85vw] overflow-y-auto border-r px-3 py-6 lg:sticky lg:z-0 lg:block lg:h-[calc(100vh-var(--docs-topbar-height))] lg:w-auto lg:max-w-none {menuOpen
				? 'block'
				: 'hidden'}"
		>
			<DocsSidebar nav={docsNav} {pathname} />
		</aside>

		<main id="docs-content" class="min-w-0">
			{@render children()}
		</main>
	</div>
</div>
