<script lang="ts">
	// Renders its children only once the signed-in user's Master Key is in memory.
	// Outside /account (whose layout does this itself), nothing restores the key from
	// IndexedDB, so forms that need it on mount would wait forever.
	import type { Snippet } from 'svelte';

	import { isKeyUnlocked, tryRestoreKey } from '#lib/client/key-manager.ts';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/card.svelte';
	import { Spinner } from '#lib/components/ui/spinner/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';
	import { withReturnPath } from '#lib/return-path.ts';
	import { browser } from '$app/env';
	import { page } from '$app/state';

	let { children }: { children: Snippet } = $props();

	let keyRestoreAttempted = $state(false);
	let unlocked = $state(false);

	$effect(() => {
		if (!browser) return;
		const userId = page.data.user?.id;
		if (!userId) {
			keyRestoreAttempted = true;
			return;
		}
		tryRestoreKey(userId)
			.catch(() => false)
			.then(() => {
				unlocked = isKeyUnlocked();
				keyRestoreAttempted = true;
			});
	});
</script>

{#if !keyRestoreAttempted}
	<div class="flex justify-center py-12">
		<Spinner class="h-6 w-6" />
	</div>
{:else if !unlocked}
	<Card>
		<div class="py-8 text-center">
			<p class="text-muted-foreground mb-4">{m.dim_quiet_raven_lock()}</p>
			<Button
				href={withReturnPath(localizeHref('/encryption'), page.url.pathname + page.url.search)}
			>
				{m.maroon_heavy_lemur_emerge()}
			</Button>
		</div>
	</Card>
{:else}
	{@render children()}
{/if}
