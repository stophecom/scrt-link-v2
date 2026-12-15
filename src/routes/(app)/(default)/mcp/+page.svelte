<script lang="ts">
	import Page from '#lib/components/page/default-page.svelte';
	import Container from '#lib/components/ui/container/container.svelte';
	import Markdown from '#lib/components/ui/markdown/index.ts';
	import mcpDocs from '#lib/data/docs/mcp.md?raw';
</script>

<Page
	wide
	title="MCP server for AI agents"
	lead="Let AI agents request and share secrets without ever seeing them."
	markNotTranslated
>
	<Container variant="wide">
		<Markdown markdown={mcpDocs} format={true} formatCode />
	</Container>
</Page>
