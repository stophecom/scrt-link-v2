<script lang="ts">
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import apiDocs from '#lib/data/docs/api.md?raw';
</script>

<Page wide title="API Documentation" lead="For hackers and developers." markNotTranslated>
	<Container variant="wide">
		<Markdown markdown={apiDocs} format={true} formatCode />
	</Container>
</Page>
