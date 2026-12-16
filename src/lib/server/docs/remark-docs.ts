// Remark plugin for the docs guides (src/lib/docs/guides/*.svx), run by the docs mdsvex
// instance in vite.config.ts at build time. Keeps the guide sources plain Markdown (so
// /docs/<slug>.md and llms-full.txt can serve them as they are) and turns:
//   - fenced code into highlighted code blocks; consecutive fences with `tab="Label"` in
//     their meta become one block with language tabs, `title="Label"` names a single one
//   - `> [!NOTE]` / `[!TIP]` / `[!WARNING]` / `[!DANGER]` blockquotes into callouts
//   - h2/h3 into anchored headings, listed in the page metadata (`headings`) for the TOC
//
// mdsvex 0.12 bundles remark-parse 8 (mdast without micromark), so nodes are walked by hand
// rather than with unist-util-visit. Relative imports only (loaded before `#lib` resolves).

import { languageLabel, renderCodeBlockHtml } from './highlight.ts';

type Node = {
	type: string;
	value?: string;
	lang?: string | null;
	meta?: string | null;
	depth?: number;
	label?: string;
	identifier?: string;
	children?: Node[];
	data?: Record<string, unknown>;
};

type VFileLike = { data?: { fm?: Record<string, unknown> } };

export type DocHeading = { depth: 2 | 3; text: string; id: string };

// Text inside the Svelte template: braces would start an expression.
const escapeSvelte = (html: string) => html.replace(/\{/g, '&#123;').replace(/\}/g, '&#125;');

// mdsvex escapes inline code for Svelte before this plugin runs; headings need plain text.
const unescapeEntities = (text: string) =>
	text
		.replace(/&#123;/g, '{')
		.replace(/&#125;/g, '}')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&amp;/g, '&');

/** The id a heading gets: lowercase words joined by hyphens. */
export const slugifyHeading = (text: string) =>
	text
		.toLowerCase()
		.replace(/[`'"’]/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');

const textOf = (node: Node): string =>
	node.value !== undefined && (node.type === 'text' || node.type === 'inlineCode')
		? unescapeEntities(node.value)
		: (node.children ?? []).map(textOf).join('');

const metaAttribute = (meta: string | null | undefined, name: string) =>
	meta ? (new RegExp(`${name}="([^"]*)"`).exec(meta)?.[1] ?? null) : null;

// --- Code blocks ---

const transformCode = (parent: Node, counter: { value: number }) => {
	const children = parent.children ?? [];
	const result: Node[] = [];

	for (let i = 0; i < children.length; i++) {
		const node = children[i];
		if (node.type !== 'code') {
			result.push(node);
			continue;
		}

		const group = [node];
		if (metaAttribute(node.meta, 'tab') !== null) {
			while (
				children[i + 1]?.type === 'code' &&
				metaAttribute(children[i + 1].meta, 'tab') !== null
			) {
				group.push(children[++i]);
			}
		}

		const tabs = group.map((code) => ({
			label:
				metaAttribute(code.meta, 'tab') ??
				metaAttribute(code.meta, 'title') ??
				languageLabel(code.lang ?? ''),
			lang: code.lang ?? '',
			code: code.value ?? ''
		}));

		result.push({
			type: 'html',
			value: escapeSvelte(renderCodeBlockHtml(tabs, `docs-code-${counter.value++}`))
		});
	}

	parent.children = result;
};

// --- Callouts ---

const CALLOUT_TITLES: Record<string, string> = {
	note: 'Note',
	tip: 'Tip',
	warning: 'Warning',
	danger: 'Danger'
};

const transformCallout = (node: Node) => {
	const paragraph = node.children?.[0];
	const first = paragraph?.type === 'paragraph' ? paragraph.children?.[0] : undefined;
	if (!paragraph || !first) return;

	let variant: string | null = null;
	if (first.type === 'text') {
		const match = /^\[!(NOTE|TIP|WARNING|DANGER)\]\s*/i.exec(first.value ?? '');
		if (match) {
			variant = match[1].toLowerCase();
			first.value = (first.value ?? '').slice(match[0].length);
		}
	} else if (first.type === 'linkReference') {
		// remark-parse 8 reads `[!NOTE]` as a shortcut reference without a definition.
		const match = /^!(note|tip|warning|danger)$/i.exec(textOf(first));
		if (match) {
			variant = match[1].toLowerCase();
			paragraph.children = paragraph.children?.slice(1);
			const next = paragraph.children?.[0];
			if (next?.type === 'text') next.value = (next.value ?? '').replace(/^\s+/, '');
		}
	}
	if (!variant) return;

	if (!paragraph.children?.some((child) => child.type !== 'text' || child.value?.trim())) {
		node.children = node.children?.slice(1);
	}

	node.data = {
		...node.data,
		hName: 'div',
		hProperties: { className: ['docs-callout'], 'data-variant': variant }
	};
	node.children = [
		{
			type: 'paragraph',
			data: { hProperties: { className: ['docs-callout-title'] } },
			children: [{ type: 'text', value: CALLOUT_TITLES[variant] }]
		},
		...(node.children ?? [])
	];
};

// --- Plugin ---

/** The remark plugin. Adds `headings` to the page's frontmatter metadata. */
// Untyped parameters: mdsvex's bundled remark has its own (older) unist types.
export const remarkDocs = () => (tree: unknown, file: unknown) => {
	const headings: DocHeading[] = [];
	const usedIds = new Set<string>();
	const counter = { value: 0 };

	const walk = (node: Node) => {
		if (node.type === 'heading' && (node.depth === 2 || node.depth === 3)) {
			const text = textOf(node).trim();
			let id = slugifyHeading(text) || 'section';
			for (let n = 2; usedIds.has(id); n++) id = `${slugifyHeading(text)}-${n}`;
			usedIds.add(id);
			node.data = { ...node.data, hProperties: { id } };
			headings.push({ depth: node.depth, text, id });
		}

		if (node.type === 'blockquote') transformCallout(node);

		// Braces in prose would start a Svelte expression: emit them as entities.
		if (node.type === 'text' && /[{}]/.test(node.value ?? '')) {
			node.type = 'html';
			node.value = escapeSvelte((node.value ?? '').replace(/</g, '&lt;').replace(/>/g, '&gt;'));
		}

		if (node.children) {
			node.children.forEach(walk);
			transformCode(node, counter);
		}
	};
	walk(tree as Node);

	const { data } = file as VFileLike;
	if (data?.fm) data.fm.headings = headings;
};
