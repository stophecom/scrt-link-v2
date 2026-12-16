// Rehype plugin that removes unsafe URLs from rendered Markdown (browser and server).
//
// remark-rehype copies link and image destinations into `href`/`src` verbatim,
// so `[x](javascript:alert(1))` would render a live script link. The Markdown
// component renders organization-provided text (white-label descriptions), so
// URLs are checked against an allowlist of schemes; anything else is dropped,
// leaving the link text without a destination.

// Only the parts of hast (the HTML syntax tree) this plugin touches.
type HastNode = {
	type: string;
	properties?: Record<string, unknown>;
	children?: HastNode[];
};

// --- URL check ---

const ALLOWED_SCHEMES = new Set(['http', 'https', 'mailto']);

// Element properties (hast names) that browsers load or navigate to.
const URL_PROPERTIES = ['href', 'src', 'cite', 'action', 'formAction', 'poster', 'xLinkHref'];

/**
 * Returns true if a URL is relative or uses an allowed scheme (http, https, mailto).
 * Fails closed: anything that could parse as another scheme is rejected.
 */
export const isSafeUrl = (url: string): boolean => {
	// Browsers drop tab/newline anywhere and C0 controls/space at either end
	// before parsing, so `java\tscript:` is still `javascript:`.
	// eslint-disable-next-line no-control-regex
	const normalized = url.replace(/[\t\n\r]/g, '').replace(/^[\u0000- ]+|[\u0000- ]+$/g, '');

	const colon = normalized.indexOf(':');
	if (colon === -1) return true;

	// A `/`, `?` or `#` before the first colon means it's a path, query or fragment.
	const firstDelimiter = normalized.search(/[/?#]/);
	if (firstDelimiter !== -1 && firstDelimiter < colon) return true;

	return ALLOWED_SCHEMES.has(normalized.slice(0, colon).toLowerCase());
};

// --- Plugin ---

const sanitizeNode = (node: HastNode): void => {
	const properties = node.properties;
	if (node.type === 'element' && properties) {
		for (const property of URL_PROPERTIES) {
			const value = properties[property];
			if (value === undefined || value === null) continue;
			if (typeof value !== 'string' || !isSafeUrl(value)) {
				delete properties[property];
			}
		}
	}
	node.children?.forEach(sanitizeNode);
};

/** Rehype plugin: strips URL properties whose scheme is not allowed (see `isSafeUrl`). */
export const rehypeSafeUrls = () => (tree: HastNode) => {
	sanitizeNode(tree);
};
