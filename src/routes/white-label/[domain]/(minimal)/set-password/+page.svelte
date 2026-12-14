<script lang="ts">
	import SetPasswordPage from '#lib/components/page/set-password-page.svelte';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<SetPasswordPage
	encryptionEnabled={data.encryptionEnabled}
	isRecoveryFlow={data.isRecoveryFlow}
	keyStore={data.keyStore}
	form={data.form}
	encryptionForm={data.encryptionForm}
/>
