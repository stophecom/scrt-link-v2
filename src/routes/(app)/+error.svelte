<script lang="ts">
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import { page } from '$app/state';
</script>

<Page title={`${page.status}`} lead={page.error?.message || 'Unexpected error.'} leadAsHtml={false}>
	<Container>
		<span class="text-9xl">😥</span>
	</Container>
</Page>
