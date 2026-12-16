// A small Markdown-to-HTML renderer for the API reference (server only): turns the
// descriptions of the OpenAPI spec (#lib/server/openapi) into HTML at request time.
//
// Covers the subset the spec is written in, not all of CommonMark: ATX headings,
// paragraphs, `-` and `1.` lists (one level), GFM pipe tables, fenced code, and inline
// code, **bold**, *emphasis*, [links](url) and hard-wrapped lines. Everything else is
// rendered as escaped text. The spec is our own content, so the subset is enforced by
// review and the tests, not by a parser.

import { escapeHtml, highlightCode, normalizeLanguage } from './highlight.ts';

// --- Inline ---

const SAFE_URL = /^(https?:\/\/|\/|#|mailto:)/i;

/** Renders the inline Markdown of one block (code spans, emphasis, links) as HTML. */
export const renderInlineMarkdown = (text: string): string => {
	// Code spans are literal: set them aside (as \uE000<n>\uE000, a private-use
	// character) while emphasis and links are rendered around them, then put them back.
	const codeSpans: string[] = [];
	const withoutCode = text.replace(/(`+)([\s\S]*?[^`])\1(?!`)/g, (_, _ticks, code: string) => {
		codeSpans.push(`<code>${escapeHtml(code.trim())}</code>`);
		return `\uE000${codeSpans.length - 1}\uE000`;
	});
	return renderSpans(withoutCode).replace(/\uE000(\d+)\uE000/g, (_, index) => codeSpans[+index]);
};

const renderSpans = (text: string) =>
	escapeHtml(text)
		.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label: string, href: string) => {
			// Escaped already; undo `&amp;` so query strings survive the attribute.
			const url = href.replace(/&amp;/g, '&');
			if (!SAFE_URL.test(url)) return label;
			const external = /^https?:\/\//i.test(url);
			return `<a href="${escapeHtml(url)}"${
				external ? ' rel="noopener noreferrer"' : ''
			}>${label}</a>`;
		})
		.replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, '<strong>$1</strong>')
		.replace(/(^|[^*\w])\*(?=\S)([^*]*?\S)\*(?![*\w])/g, '$1<em>$2</em>')
		.replace(/ {2,}\n|\\\n/g, '<br>');

// --- Blocks ---

const HEADING = /^(#{1,6})\s+(.*?)\s*#*$/;
const BULLET = /^[-*]\s+(.*)$/;
const ORDERED = /^\d+[.)]\s+(.*)$/;
const FENCE = /^(```+|~~~+)\s*([\w-]*)/;
const TABLE_DIVIDER = /^\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?$/;

const tableCells = (line: string) =>
	line
		.trim()
		.replace(/^\||\|$/g, '')
		// A `|` inside a code span (escaped as `\|` in GFM) stays in its cell.
		.split(/(?<!\\)\|/)
		.map((cell) => cell.trim().replace(/\\\|/g, '|'));

const renderTable = (lines: string[]) => {
	const [head, , ...rows] = lines;
	const th = tableCells(head)
		.map((cell) => `<th>${renderInlineMarkdown(cell)}</th>`)
		.join('');
	const body = rows
		.map(
			(row) =>
				`<tr>${tableCells(row)
					.map((cell) => `<td>${renderInlineMarkdown(cell)}</td>`)
					.join('')}</tr>`
		)
		.join('');
	return `<table><thead><tr>${th}</tr></thead><tbody>${body}</tbody></table>`;
};

export type RenderMarkdownOptions = {
	/**
	 * Added to every heading level (`##` with 1 becomes `<h3>`, `###` with -1 `<h2>`), so a
	 * description's headings fit the page's outline. Kept within `<h1>`…`<h6>`.
	 */
	headingOffset?: number;
	/** Gives headings an id: `<prefix>-<slug>`. */
	headingIdPrefix?: string;
};

// Strips tags until none are left: a single pass can leave a tag behind when one is nested
// in another (`<<b>script>`). The slug is reduced to [a-z0-9-] anyway; this only keeps tag
// names out of it.
const stripTags = (html: string) => {
	let previous;
	let text = html;
	do {
		previous = text;
		text = text.replace(/<[^>]*>/g, '');
	} while (text !== previous);
	return text;
};

const slugify = (text: string) =>
	stripTags(text.toLowerCase())
		.replace(/&[a-z#0-9]+;/g, '')
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-+|-+$/g, '');

/** Renders a Markdown document (the subset described above) as HTML. */
export const renderMarkdown = (markdown: string, options: RenderMarkdownOptions = {}): string => {
	const { headingOffset = 0, headingIdPrefix } = options;
	const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
	const blocks: string[] = [];
	let index = 0;

	const isBlank = (line: string | undefined) => line === undefined || line.trim() === '';
	const startsBlock = (line: string) =>
		HEADING.test(line) ||
		BULLET.test(line) ||
		ORDERED.test(line) ||
		FENCE.test(line) ||
		line.trim().startsWith('|');

	while (index < lines.length) {
		const line = lines[index];

		if (isBlank(line)) {
			index++;
			continue;
		}

		const fence = FENCE.exec(line);
		if (fence) {
			const code: string[] = [];
			index++;
			while (index < lines.length && !lines[index].startsWith(fence[1])) code.push(lines[index++]);
			index++;
			const lang = normalizeLanguage(fence[2]);
			blocks.push(
				`<pre data-lang="${lang}"><code class="hljs">${highlightCode(code.join('\n'), lang)}</code></pre>`
			);
			continue;
		}

		const heading = HEADING.exec(line);
		if (heading) {
			const level = Math.max(1, Math.min(6, heading[1].length + headingOffset));
			const content = renderInlineMarkdown(heading[2]);
			const id = headingIdPrefix ? ` id="${headingIdPrefix}-${slugify(content)}"` : '';
			blocks.push(`<h${level}${id}>${content}</h${level}>`);
			index++;
			continue;
		}

		if (line.trim().startsWith('|') && TABLE_DIVIDER.test(lines[index + 1]?.trim() ?? '')) {
			const rows: string[] = [];
			while (index < lines.length && lines[index].trim().startsWith('|')) rows.push(lines[index++]);
			blocks.push(renderTable(rows));
			continue;
		}

		const listPattern = BULLET.test(line) ? BULLET : ORDERED.test(line) ? ORDERED : null;
		if (listPattern) {
			const items: string[] = [];
			while (index < lines.length && !isBlank(lines[index])) {
				const item = listPattern.exec(lines[index]);
				if (item) items.push(item[1]);
				// A continuation line (indented, or lazily wrapped) belongs to the last item.
				else items[items.length - 1] += `\n${lines[index].trim()}`;
				index++;
			}
			const tag = listPattern === BULLET ? 'ul' : 'ol';
			blocks.push(
				`<${tag}>${items.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</${tag}>`
			);
			continue;
		}

		// The first line always belongs to the paragraph (e.g. a `|` line that isn't a table).
		const paragraph: string[] = [lines[index++]];
		while (index < lines.length && !isBlank(lines[index]) && !startsBlock(lines[index])) {
			paragraph.push(lines[index++]);
		}
		blocks.push(`<p>${renderInlineMarkdown(paragraph.join('\n'))}</p>`);
	}

	return blocks.join('\n');
};
