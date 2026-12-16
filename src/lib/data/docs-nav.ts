// Navigation of the developer docs (/docs): the sidebar, the previous/next links under each
// page, and the order of /llms.txt. Shared by server and browser. English only, like the
// docs themselves. A guide's title and description come from its frontmatter
// (src/lib/docs/guides/<slug>.svx); keep `title` here in step with it. The API reference
// entries mirror the OpenAPI spec (#lib/server/openapi, server only, so not imported
// here): api-reference.spec.ts fails when they differ.

// --- Types ---

export type HttpMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export type DocsNavItem = {
	title: string;
	/** Absolute path without locale, e.g. `/docs/quickstart` or `/docs/api/secrets#createSecret`. */
	href: string;
	/** Shown as a small badge before the title (API reference operations). */
	method?: HttpMethod;
	/** Nested entries, listed under the item while its page is open. */
	items?: DocsNavItem[];
};

export type DocsNavSection = {
	title: string;
	items: DocsNavItem[];
};

// --- Navigation ---

export const docsNav: DocsNavSection[] = [
	{
		title: 'Get started',
		items: [
			{ title: 'Overview', href: '/docs' },
			{ title: 'Quickstart', href: '/docs/quickstart' },
			{ title: 'Authentication', href: '/docs/authentication' },
			{ title: 'Errors', href: '/docs/errors' },
			{ title: 'Limits', href: '/docs/limits' }
		]
	},
	{
		title: 'Concepts',
		items: [
			{ title: 'End-to-end encryption', href: '/docs/encryption' },
			{ title: 'Secret types', href: '/docs/secret-types' },
			{ title: 'White-label hosts', href: '/docs/white-label' }
		]
	},
	{
		title: 'Guides',
		items: [
			{ title: 'Send a secret', href: '/docs/send-a-secret' },
			{ title: 'Request a secret', href: '/docs/request-a-secret' },
			{ title: 'Audit log', href: '/docs/audit-log' }
		]
	},
	{
		title: 'Tools',
		items: [
			{ title: 'Client SDK', href: '/docs/client' },
			{ title: 'CLI', href: '/docs/cli' },
			{ title: 'MCP and AI assistants', href: '/docs/mcp' }
		]
	},
	{
		title: 'API reference',
		items: [
			{ title: 'Overview', href: '/docs/api' },
			{
				title: 'Secrets',
				href: '/docs/api/secrets',
				items: [
					{ title: 'Create a secret', href: '/docs/api/secrets#createSecret', method: 'POST' },
					{ title: 'List secrets', href: '/docs/api/secrets#listSecrets', method: 'GET' },
					{ title: 'Destroy a secret', href: '/docs/api/secrets#destroySecret', method: 'DELETE' }
				]
			},
			{
				title: 'Secret requests',
				href: '/docs/api/secret-requests',
				items: [
					{
						title: 'Create a secret request',
						href: '/docs/api/secret-requests#createSecretRequest',
						method: 'POST'
					},
					{
						title: 'List secret requests',
						href: '/docs/api/secret-requests#listSecretRequests',
						method: 'GET'
					},
					{
						title: 'Retrieve a secret request',
						href: '/docs/api/secret-requests#getSecretRequest',
						method: 'GET'
					},
					{
						title: 'Delete a secret request',
						href: '/docs/api/secret-requests#deleteSecretRequest',
						method: 'DELETE'
					}
				]
			},
			{
				title: 'Events',
				href: '/docs/api/events',
				items: [{ title: 'List events', href: '/docs/api/events#listEvents', method: 'GET' }]
			}
		]
	}
];

// --- Lookups ---

const pathOf = (href: string) => href.split('#')[0].replace(/\/$/, '') || '/';

/** Every item in sidebar order, nested items after their parent. */
export const flattenDocsNav = (nav: DocsNavSection[] = docsNav): DocsNavItem[] =>
	nav.flatMap((section) => section.items.flatMap((item) => [item, ...(item.items ?? [])]));

/** Whether `href` is the page at `pathname` (locale already removed; hashes ignored). */
export const isActiveDocsHref = (pathname: string, href: string) =>
	pathOf(pathname) === pathOf(href);

/** The section and item of the page at `pathname`, if it is in the navigation. */
export const findDocsNavItem = (pathname: string) => {
	for (const section of docsNav) {
		for (const item of section.items) {
			if (isActiveDocsHref(pathname, item.href)) return { section, item };
		}
	}
	return null;
};

/** The pages before and after `pathname` in sidebar order (one entry per page). */
export const getAdjacentDocs = (pathname: string) => {
	const pages = docsNav.flatMap((section) => section.items);
	const index = pages.findIndex((item) => isActiveDocsHref(pathname, item.href));
	return {
		previous: index > 0 ? pages[index - 1] : null,
		next: index >= 0 && index < pages.length - 1 ? pages[index + 1] : null
	};
};
