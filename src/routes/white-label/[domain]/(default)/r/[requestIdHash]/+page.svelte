<script lang="ts">
	import SecretResponse from '#lib/components/blocks/secret-response.svelte';
	import WhiteLabelPage from '#lib/components/page/white-label-page.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();

	let successMessage = $state('');
</script>

<WhiteLabelPage
	metaTitle={data.title || m.brave_kind_lamb_give()}
	title={data.title || m.brave_kind_lamb_give()}
	lead={data.lead || m.warm_safe_dove_tell()}
>
	<SecretResponse {data} bind:successMessage />
</WhiteLabelPage>
