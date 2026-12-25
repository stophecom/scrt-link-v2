// Machine-readable docs (server only): the Markdown twins of the guides (/docs/<slug>.md),
// /llms.txt (an index of the docs, https://llmstxt.org) and /llms-full.txt (every page in
// full). Guides are read from their .svx sources, which are plain Markdown.
//
// Other docs plug in by adding an LlmsSource to `llmsSources` (the API reference does,
// from #lib/server/docs/api-reference.ts).

import { getComparisons } from '#lib/data/comparisons/index.ts';
import { docsNav, flattenDocsNav, isActiveDocsHref } from '#lib/data/docs-nav.ts';

import { apiReferenceDocs } from './api-reference.ts';

// --- Types ---

/** One page of the docs, as Markdown. */
export type LlmsDoc = {
	title: string;
	/** Path without locale, e.g. `/docs/quickstart`. */
	href: string;
	/** One sentence, for the /llms.txt index. */
	description: string;
	/** The page body, without its title (added as `# title` when rendered). */
	markdown: string;
};

/** Produces pages for /llms.txt and /llms-full.txt. */
export type LlmsSource = () => LlmsDoc[] | Promise<LlmsDoc[]>;

// --- Guides ---

const sources = import.meta.glob<string>('/src/lib/docs/guides/*.svx', {
	query: '?raw',
	import: 'default',
	eager: true
});

const FRONTMATTER = /^---\n([\s\S]*?)\n---\n?/;

/** Reads `key: value` lines of a guide's frontmatter (flat YAML strings only). */
const parseFrontmatter = (source: string) => {
	const block = FRONTMATTER.exec(source)?.[1] ?? '';
	const fields: Record<string, string> = {};
	for (const line of block.split('\n')) {
		const match = /^(\w+):\s*(.*)$/.exec(line);
		if (match) fields[match[1]] = match[2].trim().replace(/^(['"])(.*)\1$/, '$2');
	}
	return fields;
};

const guideHref = (slug: string) => (slug === 'index' ? '/docs' : `/docs/${slug}`);

/** Every guide as Markdown, keyed by slug (`index` is the overview at /docs). */
export const getGuideDocs = (): Map<string, LlmsDoc> =>
	new Map(
		Object.entries(sources).map(([path, source]) => {
			const slug = path
				.split('/')
				.at(-1)!
				.replace(/\.svx$/, '');
			const { title = slug, description = '' } = parseFrontmatter(source);
			const markdown = source.replace(FRONTMATTER, '').trim();
			return [slug, { title, href: guideHref(slug), description, markdown }];
		})
	);

/** The guides, in sidebar order (pages missing from the nav last). */
const guideSource: LlmsSource = () => {
	const guides = [...getGuideDocs().values()];
	const order = flattenDocsNav().map((item) => item.href);
	const rank = (doc: LlmsDoc) => {
		const index = order.findIndex((href) => isActiveDocsHref(doc.href, href));
		return index === -1 ? order.length : index;
	};
	return guides.sort((a, b) => rank(a) - rank(b));
};

// --- Sources ---

/**
 * What /llms.txt and /llms-full.txt list, in this order: the guides, then the API reference
 * (/docs/api and /docs/api/<tag>, generated from the OpenAPI spec).
 */
export const llmsSources: LlmsSource[] = [guideSource, apiReferenceDocs];

const allDocs = async () => (await Promise.all(llmsSources.map((source) => source()))).flat();

// --- Rendering ---

/** Root-relative links (`](/docs/...)`) made absolute, so the text works out of context. */
export const absolutizeLinks = (markdown: string, origin: string) =>
	markdown.replace(/\]\((\/[^)\s]*)\)/g, (_, path: string) => `](${origin}${path})`);

/** A page as a standalone Markdown document: title, description, body. */
export const renderDocMarkdown = (doc: LlmsDoc, origin: string) =>
	`# ${doc.title}\n\n${doc.description ? `> ${doc.description}\n\n` : ''}${absolutizeLinks(
		doc.markdown,
		origin
	)}\n`;

// Pages outside the docs that help a model answer questions about scrt.link.
const siteLinks: { title: string; path: string; description: string }[] = [
	{ title: 'Homepage', path: '/', description: 'What scrt.link is and how to share a secret.' },
	{
		title: 'Security',
		path: '/security',
		description: 'Security architecture and encryption design.'
	},
	{ title: 'Pricing', path: '/pricing', description: 'Plans and what each includes.' },
	{
		title: 'Business and white-label',
		path: '/business',
		description: 'Teams, custom domains, audit log.'
	},
	{ title: 'FAQ', path: '/faq', description: 'Common questions.' },
	{ title: 'Blog', path: '/blog', description: 'Product updates and how things work.' },
	{ title: 'Contact', path: '/contact', description: 'Support and sales.' }
];

const optionalLinks: { title: string; path: string }[] = [
	{ title: 'Privacy policy', path: '/privacy-policy' },
	{ title: 'Terms of service', path: '/terms-of-service' },
	{ title: 'GDPR', path: '/gdpr' },
	{ title: 'SLA', path: '/sla' },
	{ title: 'Acceptable use policy', path: '/acceptable-use-policy' }
];

/** /llms.txt: what scrt.link is, a linked index of the docs by section, the site, comparisons. */
export const buildLlmsTxt = async (origin: string) => {
	const docs = await allDocs();
	const sectionOf = (doc: LlmsDoc) =>
		docsNav.find((section) =>
			flattenDocsNav([section]).some((item) => isActiveDocsHref(doc.href, item.href))
		)?.title ?? 'More';

	const sections = new Map<string, LlmsDoc[]>();
	for (const doc of docs) {
		const title = sectionOf(doc);
		sections.set(title, [...(sections.get(title) ?? []), doc]);
	}

	const lines = [
		'# scrt.link',
		'',
		"> scrt.link shares sensitive information (passwords, keys, notes, files) as end-to-end encrypted one-time links. Secrets are encrypted on the sender's device with AES-256-GCM; the key is in the link's fragment (`#`), which browsers never send to a server, so scrt.link stores only ciphertext. A secret is destroyed once it has been viewed. Open source, operated under Swiss law.",
		'',
		'Secret types: text, file, redirect, snap (an image shown for a few seconds) and neogram (an animated message). The REST API, the client SDK (`@scrt-link/client`) and the CLI (`@scrt-link/cli`) create text, redirect and neogram secrets. The MCP server (`@scrt-link/mcp`) lets coding agents request and share secrets without seeing them; the hosted connector (`https://scrt.link/api/mcp`) does the same in Claude and ChatGPT. If an agent needs a credential from a person, it should create a secret request rather than ask for it in the chat.',
		'',
		`Every docs page is also available as Markdown: add \`.md\` to its URL (for example ${origin}/docs/quickstart.md). All docs in one file: ${origin}/llms-full.txt. OpenAPI spec of the REST API: ${origin}/api/v1/openapi.json.`,
		''
	];
	for (const [title, sectionDocs] of sections) {
		lines.push(`## Docs: ${title}`, '');
		for (const doc of sectionDocs) {
			lines.push(
				`- [${doc.title}](${origin}${doc.href}.md)${doc.description ? `: ${doc.description}` : ''}`
			);
		}
		lines.push('');
	}

	lines.push('## Site', '');
	for (const link of siteLinks) {
		lines.push(
			`- [${link.title}](${origin}${link.path === '/' ? '' : link.path}): ${link.description}`
		);
	}
	lines.push(
		'- [Source code](https://github.com/stophecom/scrt-link-v2): The app and every package, MIT licensed.',
		'',
		'## Comparisons',
		'',
		`- [One-time secret sharing tools, compared](${origin}/alternatives): scrt.link and its alternatives side by side.`,
		...getComparisons().map(
			({ slug, title, metaDescription }) =>
				`- [${title}](${origin}/alternatives/${slug}): ${metaDescription}`
		),
		'',
		'## Optional',
		''
	);
	for (const link of optionalLinks) lines.push(`- [${link.title}](${origin}${link.path})`);
	lines.push('');

	return lines.join('\n');
};

/** /llms-full.txt: every page in full, separated by rules. */
export const buildLlmsFullTxt = async (origin: string) => {
	const docs = await allDocs();
	return docs
		.map((doc) => `${renderDocMarkdown(doc, origin)}\nSource: ${origin}${doc.href}\n`)
		.join('\n---\n\n');
};

/** Response headers for Markdown and llms files. */
export const markdownHeaders = (contentType = 'text/markdown; charset=utf-8') => ({
	'Content-Type': contentType,
	'Cache-Control': 'public, max-age=300',
	'X-Robots-Tag': 'noindex'
});
