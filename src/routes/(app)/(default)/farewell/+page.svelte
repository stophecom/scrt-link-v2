<script lang="ts">
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import { m } from '#lib/paraglide/messages.js';
</script>

<!-- Shown after an account is deleted: thin, and nobody searches for it. -->
<svelte:head>
	<meta name="robots" content="noindex, follow" />
</svelte:head>

<Page title={m.ok_known_mule_cherish()} lead={m.sleek_ornate_baboon_transform()}>
	<Container>
		<Markdown markdown={m.keen_lost_oryx_stab()} format={true} />
	</Container>
</Page>
