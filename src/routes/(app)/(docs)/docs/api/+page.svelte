<script lang="ts">
	// Placeholder until the API reference (generated from the OpenAPI spec) replaces it.
	import Callout from '#lib/components/docs/callout.svelte';
	import DocsArticle from '#lib/components/docs/docs-article.svelte';
	import { localizeHref } from '#lib/paraglide/runtime.js';
</script>

<DocsArticle
	title="API reference"
	description="Every endpoint of the scrt.link REST API, with parameters, responses and examples."
>
	<Callout title="Coming soon">
		<p>
			The full reference is on its way. Until then, the
			<a href={localizeHref('/docs/send-a-secret')}>Send a secret</a> and
			<a href={localizeHref('/docs/request-a-secret')}>Request a secret</a> guides cover each
			endpoint, and <a href={localizeHref('/docs/authentication')}>Authentication</a> lists the scopes
			they need.
		</p>
	</Callout>
	<p>
		Base URL: <code>https://scrt.link/api/v1</code>. Requests and responses are JSON. Authenticate
		with an API key: <code>Authorization: Bearer ak_…</code>.
	</p>
</DocsArticle>
