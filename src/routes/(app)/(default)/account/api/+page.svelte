<script lang="ts">
	import ApiKeysCard from '#lib/components/blocks/api-keys-card.svelte';
	import UpgradeNotice from '#lib/components/blocks/upgrade-notice.svelte';
	import Link from '#lib/components/ui/link/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

{#if !data.owner.hasApiAccess}
	<UpgradeNotice tier={data.effectiveTier} class="mb-6" />
{/if}

<!-- Keys from before a downgrade stay listed, so they can still be revoked. -->
{#if data.owner.hasApiAccess || data.owner.keys.length}
	<ApiKeysCard class="mb-6" owners={[data.owner]} form={data.apiKeyForm} />
{/if}

{#if data.managedOrganizations.length}
	<p class="text-muted-foreground text-sm">
		{m.api_keys_organization_hint()}
		{#each data.managedOrganizations as org, index (org.id)}
			<Link href={localizeHref(`/account/org/${org.id}/api`)}>{org.name}</Link>{index <
			data.managedOrganizations.length - 1
				? ', '
				: ''}
		{/each}
	</p>
{/if}
