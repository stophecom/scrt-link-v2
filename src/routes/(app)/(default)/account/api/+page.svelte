<script lang="ts">
	import { Code } from '@lucide/svelte';

	import ApiKeysCard from '#lib/components/blocks/api-keys-card.svelte';
	import UpgradeNotice from '#lib/components/blocks/upgrade-notice.svelte';
	import ApiTokenForm from '#lib/components/forms/api-token-form.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Button from '#lib/components/ui/button/button.svelte';
	import Card from '#lib/components/ui/card/index.ts';
	import Link from '#lib/components/ui/link/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let creatableOwners = $derived(data.owners.filter((owner) => owner.hasApiAccess));
	// Owners to list: those that can have keys, plus any holding keys from before a downgrade
	// (so they can still be revoked).
	let listedOwners = $derived(
		data.owners.filter((owner) => owner.hasApiAccess || owner.keys.length)
	);
</script>

{#if creatableOwners.length}
	<Card
		class="mb-6"
		title={m.actual_keen_rooster_find()}
		description={m.patchy_swift_fish_cuddle()}
	>
		<ApiTokenForm form={data.apiKeyForm} owners={creatableOwners} />
	</Card>
{:else}
	<UpgradeNotice tier={data.effectiveTier} class="mb-6" />
{/if}

{#each listedOwners as owner (owner.id)}
	<ApiKeysCard
		class="mb-6"
		title={owner.organizationId
			? m.api_keys_organization_title({ name: owner.name })
			: m.api_keys_personal_title()}
		apiKeys={owner.keys}
		showCreator={!!owner.organizationId}
	>
		{#if owner.organizationId}
			<p class="text-muted-foreground mb-4 text-sm">{m.org_api_keys_card_description()}</p>
			{#if owner.whiteLabelDomain}
				<Alert variant="info" class="mb-4" title={m.org_api_keys_domain_title()}>
					<p>{m.org_api_keys_domain_description({ domain: owner.whiteLabelDomain })}</p>
				</Alert>
			{:else}
				<Alert variant="destructive" class="mb-4" title={m.org_api_keys_no_domain_title()}>
					<p>{m.org_api_keys_no_domain_description()}</p>
					<Link href={localizeHref(`/account/org/${owner.organizationId}/white-label`)}>
						{m.org_api_keys_no_domain_cta()}
					</Link>
				</Alert>
			{/if}
		{/if}
	</ApiKeysCard>
{/each}

<Button variant="outline" href={localizeHref('/api-documentation')}>
	<Code class="me-2 h-4 w-4" />
	{m.deft_bright_insect_attend()}
</Button>
