<script lang="ts">
	import markdownDocument from '#lib/assets/terms/AcceptableUsePolicy.md?raw';
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import { m } from '#lib/paraglide/messages.js';
</script>

<Page
	title={m.blue_aqua_hornet_link()}
	lead={m.crazy_acidic_antelope_belong()}
	markNotTranslated={true}
>
	<Container>
		<Markdown markdown={markdownDocument} format />
	</Container>
</Page>
