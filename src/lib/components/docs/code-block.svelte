<script lang="ts" module>
	export type CodeBlockTab = {
		/** Tab label, e.g. "cURL"; the block's title when there is one tab. */
		label: string;
		/** Fence language, e.g. "bash"; sets `data-lang` on the panel. */
		lang?: string;
		/** The code as plain text: what the copy button copies. */
		code: string;
		/**
		 * Highlighted HTML for inside `<code>` (`highlightCode()` from
		 * `#lib/server/docs/highlight.ts`, run on the server). Without it the code is shown plain.
		 */
		html?: string;
	};
</script>

<script lang="ts">
	// A code block with language tabs and a copy button. Same markup as the guides' fenced
	// code (#lib/server/docs/highlight.ts renderCodeBlockHtml): tabs switch with CSS, the
	// docs layout handles the copy button, so the block holds no state.
	import { cn } from '#lib/client/utils.ts';

	type Props = { tabs: CodeBlockTab[]; class?: string };
	let { tabs, class: className }: Props = $props();

	const id = $props.id();
</script>

<div class={cn('docs-code', className)} data-docs-code>
	<div class="docs-code-bar">
		{#if tabs.length > 1}
			<div class="docs-code-tabs" role="radiogroup" aria-label="Language">
				{#each tabs as tab, index (index)}
					<label>
						<input type="radio" name="docs-code-{id}" value={index} checked={index === 0} />
						<span>{tab.label}</span>
					</label>
				{/each}
			</div>
		{:else}
			<span class="docs-code-title">{tabs[0]?.label}</span>
		{/if}
		<button type="button" class="docs-code-copy" data-docs-copy>Copy</button>
	</div>
	<!-- `html` is highlight.js output from the server (escaped code in spans), not user input. -->
	<!-- eslint-disable svelte/no-at-html-tags -->
	<div class="docs-code-panels">
		{#each tabs as tab, index (index)}
			<pre data-lang={tab.lang}><code class="hljs"
					>{#if tab.html}{@html tab.html}{:else}{tab.code}{/if}</code
				></pre>
		{/each}
	</div>
	<!-- eslint-enable svelte/no-at-html-tags -->
</div>
