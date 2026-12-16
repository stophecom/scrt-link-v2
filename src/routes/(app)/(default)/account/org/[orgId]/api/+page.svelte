<script lang="ts">
	import ApiKeysCard from '#lib/components/blocks/api-keys-card.svelte';
	import Alert from '#lib/components/ui/alert/alert.svelte';
	import Link from '#lib/components/ui/link/index.ts';
	import { m } from '#lib/paraglide/messages.js';
	import { localizeHref } from '#lib/paraglide/runtime.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

{#if !data.owner.hasApiAccess}
	<Alert class="mb-6" title={m.org_api_keys_plan_required_title()}>
		<p>{m.org_api_keys_plan_required_description()}</p>
		<Link href={localizeHref('/pricing') + '?tab=business'}>{m.teaser_white_label_cta()}</Link>
	</Alert>
{:else if !data.owner.whiteLabelDomain}
	<Alert variant="destructive" class="mb-6" title={m.api_keys_organization_no_domain_title()}>
		<p>{m.api_key_owner_organization_no_domain()}</p>
		<Link href={localizeHref(`/account/org/${data.org.id}/white-label`)}>
			{m.bold_slim_ram_roam()}
		</Link>
	</Alert>
{/if}

<!-- Keys from before a downgrade stay listed, so they can still be revoked. -->
{#if data.owner.hasApiAccess || data.owner.keys.length}
	<ApiKeysCard
		class="mb-6"
		owners={[data.owner]}
		form={data.apiKeyForm}
		description={data.owner.whiteLabelDomain
			? m.api_keys_organization_description({ domain: data.owner.whiteLabelDomain })
			: m.api_keys_organization_description_no_domain()}
	/>
{/if}
