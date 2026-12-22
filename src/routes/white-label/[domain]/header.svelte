<script lang="ts">
	import type { SvelteHTMLElements } from 'svelte/elements';

	import * as Avatar from '#lib/components/ui/avatar/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import Container from '#lib/components/ui/container/container.svelte';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { page } from '$app/state';

	let isLoginPage = $derived(page.url.pathname.endsWith('/login'));
	let isSPage = $derived(page.url.pathname.endsWith('/s'));

	type Props = {
		logoDarkMode?: string;
		logo?: string;
		wide?: boolean;
		name: string | null;
		user: App.Locals['user'];
	};

	let { logo, logoDarkMode, user, wide, name, ...rest }: Props & SvelteHTMLElements['header'] =
		$props();

	// Both logos are rendered and CSS picks one: the server doesn't know the visitor's color
	// mode, and hydration keeps a server-rendered `src`, so choosing in JS would leave
	// dark-mode visitors with the light logo.
	let darkLogo = $derived(logoDarkMode ?? logo);
</script>

<header class="bg-card shadow-sm" {...rest}>
	<Container class="flex justify-between py-2" variant={wide ? 'wide' : 'default'}>
		<a class="inline-flex h-12 w-36 items-center" href={localizeHref('/')}>
			{#if logo}
				<img src={logo} alt="Logo" class="max-h-full max-w-full object-contain dark:hidden" />
			{:else}
				<span class="font-medium dark:hidden">{name}</span>
			{/if}
			{#if darkLogo}
				<img
					src={darkLogo}
					alt="Logo"
					class="hidden max-h-full max-w-full object-contain dark:block"
				/>
			{:else}
				<span class="hidden font-medium dark:inline">{name}</span>
			{/if}
		</a>
		<div class="ml-auto flex items-center">
			{#if user}
				<a href={localizeHref('/account/secrets')} class="relative ms-2">
					<Avatar.Root>
						<Avatar.Image src={user.picture} alt={user.name} />
						<Avatar.Fallback
							class="border-foreground bg-foreground text-background border uppercase"
						>
							{Array.from(user.email)[0]}
						</Avatar.Fallback>
					</Avatar.Root>
				</a>
			{:else if !isLoginPage && !isSPage}
				<Button variant="outline" href={localizeHref('/login')}>
					{m.simple_dry_boar_dazzle()}
				</Button>
			{/if}
		</div>
	</Container>
</header>
