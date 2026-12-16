<script lang="ts">
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import mcpDocs from '#lib/data/docs/mcp.md?raw';
</script>

<Page
	wide
	title="scrt.link for AI assistants"
	lead="Share secrets from Claude, ChatGPT and coding agents without the AI ever seeing them."
	markNotTranslated
>
	<Container variant="wide">
		<Markdown markdown={mcpDocs} format={true} formatCode />
	</Container>
</Page>
