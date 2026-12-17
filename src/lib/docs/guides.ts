// The docs guides: Markdown pages in ./guides/<slug>.svx, compiled by the docs mdsvex
// pipeline (#lib/server/docs/remark-docs.ts). Shared by the browser and the server; each
// guide is its own chunk, loaded when its page opens. `index` is the overview at /docs.

import type { Component } from 'svelte';

import type { DocHeading } from '#lib/server/docs/remark-docs.ts';

/** A guide's frontmatter, plus the headings remarkDocs adds. */
export type GuideMetadata = {
	title: string;
	/** One sentence: the page lead, meta description and /llms.txt entry. */
	description: string;
	headings: DocHeading[];
};

export type Guide = { slug: string; component: Component; metadata: GuideMetadata };

const modules = import.meta.glob<{ default: Component; metadata: GuideMetadata }>('./guides/*.svx');

const slugOf = (path: string) => path.slice('./guides/'.length, -'.svx'.length);
const loaders = new Map(Object.entries(modules).map(([path, load]) => [slugOf(path), load]));

/** The slugs of all guides (`index` included). */
export const guideSlugs = () => [...loaders.keys()];

/** The URL path of a guide: `/docs` for `index`, else `/docs/<slug>`. */
export const guideHref = (slug: string) => (slug === 'index' ? '/docs' : `/docs/${slug}`);

/** The Markdown twin of a guide: `/docs.md` or `/docs/<slug>.md`. */
export const guideMarkdownHref = (slug: string) => `${guideHref(slug)}.md`;

/** Loads a guide's component and metadata, or null if there is none with this slug. */
export const loadGuide = async (slug: string): Promise<Guide | null> => {
	const load = loaders.get(slug);
	if (!load) return null;
	const module = await load();
	return { slug, component: module.default, metadata: module.metadata };
};
