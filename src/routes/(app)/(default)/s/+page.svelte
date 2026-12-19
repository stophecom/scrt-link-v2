<script lang="ts">
	import Page from '#lib/components/page/default-page.svelte';
	import { SPage } from '#lib/components/pages/index.ts';
	import Container from '#lib/components/ui/container/container.svelte';
	import { m } from '#lib/paraglide/messages.js';

	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<!-- The reveal page: the secret's key is in the URL fragment, which crawlers never send,
     so every crawl sees an empty shell (a soft 404 in Search Console). Not blocked in
     robots.txt, so Google can read this tag; `/s/` there never matched `/s` or `/de/s`. -->
<svelte:head>
	<meta name="robots" content="noindex, follow" />
</svelte:head>

<Page title={m.each_light_mare_bump()} lead={m.warm_clean_horse_seek()}>
	<Container>
		<SPage form={data.form} />
	</Container>
</Page>
