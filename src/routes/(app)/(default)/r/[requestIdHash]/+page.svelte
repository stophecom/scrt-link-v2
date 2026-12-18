<script lang="ts">
	import SecretResponse from '#lib/components/blocks/secret-response.svelte';
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import { m } from '#lib/paraglide/messages.js';

	let { data } = $props();

	let successMessage = $state('');
</script>

<!-- A secret request link: personal to one recipient, no search value. robots.txt blocks
     `/r/` but not the localized `/de/r/…`, so the tag covers those. -->
<svelte:head>
	<meta name="robots" content="noindex, follow" />
</svelte:head>

<Page
	title={m.brave_kind_lamb_give()}
	lead={m.warm_safe_dove_tell()}
	metaDescription={m.warm_safe_dove_tell()}
>
	<Container>
		<SecretResponse {data} bind:successMessage />
	</Container>
</Page>
