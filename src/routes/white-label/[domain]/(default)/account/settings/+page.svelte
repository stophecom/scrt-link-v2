<script lang="ts">
	import TwoFactorCard from '$lib/components/blocks/two-factor-card.svelte';

	import type { LayoutData } from '../$types';
	import AccountCard from '../account-card.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData & LayoutData } = $props();
</script>

<AccountCard user={data.user} form={data.userForm} organizationName={data.userOrganization?.name} />

<TwoFactorCard email={data.user.email} status={data.mfaStatus} requiredBy={data.mfaRequiredBy} />
