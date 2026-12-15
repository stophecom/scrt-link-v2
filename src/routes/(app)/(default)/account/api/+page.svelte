<script lang="ts">
	import ApiKeysCard from '#lib/components/blocks/api-keys-card.svelte';
	import UpgradeNotice from '#lib/components/blocks/upgrade-notice.svelte';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let hasApiAccess = $derived(data.owners.some((owner) => owner.hasApiAccess));
	// Owners to list: those that can have keys, plus any holding keys from before a downgrade
	// (so they can still be revoked).
	let listedOwners = $derived(
		data.owners.filter((owner) => owner.hasApiAccess || owner.keys.length)
	);
</script>

{#if !hasApiAccess}
	<UpgradeNotice tier={data.effectiveTier} class="mb-6" />
{/if}

{#if hasApiAccess || listedOwners.length}
	<ApiKeysCard class="mb-6" owners={listedOwners} form={data.apiKeyForm} />
{/if}
