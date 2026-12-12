<script lang="ts">
	import RecoverEncryptionPage from '#lib/components/page/recover-encryption-page.svelte';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<RecoverEncryptionPage
	form={data.form}
	resetForm={data.resetForm}
	hasRecoveryKey={data.hasRecoveryKey}
	secretRequestCount={data.secretRequestCount}
/>
