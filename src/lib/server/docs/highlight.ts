// Syntax highlighting and code block markup for the docs (/docs). Runs in Node only: at
// build time inside the mdsvex pipeline (remark-docs.ts, loaded by vite.config.ts) and on
// the server for pages that render code at request time (the API reference). Never import
// it from a component: highlight.js would end up in the browser bundle.
//
// Relative imports only: vite.config.ts loads this file before `#lib` resolves.

import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import http from 'highlight.js/lib/languages/http';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import plaintext from 'highlight.js/lib/languages/plaintext';
import python from 'highlight.js/lib/languages/python';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';

hljs.registerLanguage('bash', bash);
hljs.registerLanguage('http', http);
hljs.registerLanguage('javascript', javascript);
hljs.registerLanguage('json', json);
hljs.registerLanguage('plaintext', plaintext);
hljs.registerLanguage('python', python);
hljs.registerLanguage('typescript', typescript);
hljs.registerLanguage('xml', xml);

const ALIASES: Record<string, string> = {
	sh: 'bash',
	shell: 'bash',
	zsh: 'bash',
	curl: 'bash',
	js: 'javascript',
	mjs: 'javascript',
	ts: 'typescript',
	html: 'xml',
	svelte: 'xml',
	py: 'python',
	text: 'plaintext',
	txt: 'plaintext',
	jsonc: 'json'
};

// --- Highlighting ---

/** Escapes text for HTML element content and attribute values. */
export const escapeHtml = (text: string) =>
	text
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;')
		.replace(/'/g, '&#39;');

/** The registered highlight.js language for a fence language, or `plaintext`. */
export const normalizeLanguage = (lang?: string | null) => {
	const name = (lang ?? '').toLowerCase().trim();
	const resolved = ALIASES[name] ?? name;
	return hljs.getLanguage(resolved) ? resolved : 'plaintext';
};

/**
 * Highlights code with highlight.js. Returns HTML (spans with `hljs-*` classes) for the
 * inside of a `<code>` element. Unknown languages come back escaped, unhighlighted.
 */
export const highlightCode = (code: string, lang?: string | null) => {
	const language = normalizeLanguage(lang);
	if (language === 'plaintext') return escapeHtml(code);
	return hljs.highlight(code, { language, ignoreIllegals: true }).value;
};

// --- Code block markup ---

export type CodeTab = {
	/** Tab label, e.g. "cURL". Shown as the block's title when there is one tab. */
	label: string;
	/** Fence language, e.g. "bash". */
	lang: string;
	/** The code, plain text. */
	code: string;
};

/** Labels for fence languages when a block has no explicit title. */
export const languageLabel = (lang: string) =>
	(
		({
			bash: 'Shell',
			sh: 'Shell',
			shell: 'Shell',
			curl: 'cURL',
			js: 'JavaScript',
			javascript: 'JavaScript',
			ts: 'TypeScript',
			typescript: 'TypeScript',
			json: 'JSON',
			html: 'HTML',
			xml: 'XML',
			http: 'HTTP',
			py: 'Python',
			python: 'Python'
		}) as Record<string, string>
	)[lang.toLowerCase()] ?? (lang ? lang.toUpperCase() : 'Text');

/**
 * Renders a code block (one or more language tabs, a copy button) as HTML. Same markup and
 * classes as `CodeBlock.svelte`: the tabs switch with CSS (radio inputs), the copy button
 * is handled by the docs layout, so the block needs no script of its own.
 * `id` must be unique on the page: it names the radio group.
 */
export const renderCodeBlockHtml = (tabs: CodeTab[], id: string) => {
	const name = escapeHtml(id);
	const bar =
		tabs.length > 1
			? `<div class="docs-code-tabs" role="radiogroup" aria-label="Language">${tabs
					.map(
						(tab, index) =>
							`<label><input type="radio" name="${name}" value="${index}"${
								index === 0 ? ' checked' : ''
							} /><span>${escapeHtml(tab.label)}</span></label>`
					)
					.join('')}</div>`
			: `<span class="docs-code-title">${escapeHtml(tabs[0]?.label ?? '')}</span>`;

	const panels = tabs
		.map(
			(tab) =>
				`<pre data-lang="${escapeHtml(normalizeLanguage(tab.lang))}"><code class="hljs">${highlightCode(
					tab.code,
					tab.lang
				)}</code></pre>`
		)
		.join('');

	return `<div class="docs-code" data-docs-code><div class="docs-code-bar">${bar}<button type="button" class="docs-code-copy" data-docs-copy>Copy</button></div><div class="docs-code-panels">${panels}</div></div>`;
};
