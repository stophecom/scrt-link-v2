// Lighthouse CI configuration (@lhci/cli), run by .github/workflows/lighthouse.yml
// against each Vercel preview deployment. Runs in Node (CommonJS: lhci loads
// its rc file with require()).
//
// LHCI_BASE_URL: the deployment to audit (default: a local `pnpm preview`).
// VERCEL_AUTOMATION_BYPASS_SECRET: sent as `x-vercel-protection-bypass`, since
// preview deployments sit behind Vercel login without it. Lighthouse copies
// extraHeaders into every report, so the workflow redacts it before uploading.

const baseUrl = (process.env.LHCI_BASE_URL || 'http://localhost:4173').replace(/\/$/, '');
const bypassSecret = process.env.VERCEL_AUTOMATION_BYPASS_SECRET;

const KB = 1024;

// The public pages, each with its bundle-size budget: transferred (compressed)
// JavaScript, about 12% over what the page loaded when this was set up. A
// deliberate increase means raising the number here, in the same PR.
const pages = {
	'/': 770 * KB, // 681 KB
	'/text': 710 * KB, // 631 KB
	'/file': 710 * KB, // 631 KB
	'/request': 650 * KB, // 580 KB
	'/pricing': 580 * KB, // ~515 KB estimated: 820 KB minus Stripe.js (~305 KB), no longer loaded
	'/business': 480 * KB, // 425 KB
	'/security': 470 * KB, // 415 KB
	'/faq': 490 * KB, // 435 KB
	'/login': 440 * KB, // 388 KB
	'/signup': 440 * KB, // 389 KB
	'/docs': 210 * KB, // 188 KB (measured uncompressed on a local build)
	'/docs/quickstart': 210 * KB, // 188 KB (measured uncompressed on a local build)
	// The largest API reference page; loads the same JavaScript as /docs (its HTML and
	// highlighting are rendered on the server).
	'/docs/api/secrets': 210 * KB
};

// Category floors sit just under the lowest page's score when this was set up,
// so a regression fails the check but run-to-run noise doesn't. Raise them as
// pages improve; don't lower one to get a PR through without knowing why the
// score dropped.
const floors = {
	accessibility: 0.9, // lowest: 0.94 (/text, /file, /request)
	// Lowest on previews: 0.89 (/text, /file: 11px text in the cipher background).
	// Every preview also logs one console error production doesn't: Chrome fetches
	// site.webmanifest without cookies, so preview protection redirects it.
	'best-practices': 0.85 // /pricing overridden below
};

// SEO audits, asserted one by one: is-crawlable is skipped (see `skipAudits`),
// which leaves Lighthouse without an SEO category score. robots-txt is a
// site-wide file, not a page property. All of these pass on every page today.
const seoAudits = [
	'document-title',
	'meta-description',
	'http-status-code',
	'link-text',
	'crawlable-anchors',
	'hreflang',
	'canonical'
];

// A path's URL, with or without a trailing slash or query string.
const urlPattern = (path) =>
	`^https?://[^/]+${path === '/' ? '' : path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?(\\?.*)?$`;

const assertionsFor = (path) => ({
	// Preview-deployment timings are noisy: performance only ever warns.
	'categories:performance': ['warn', { minScore: 0.7 }],
	'categories:accessibility': ['error', { minScore: floors.accessibility }],
	'categories:best-practices': [
		'error',
		// Stripe.js sets third-party cookies and logs browser issues: 0.79.
		{ minScore: path === '/pricing' ? 0.75 : floors['best-practices'] }
	],
	...Object.fromEntries(seoAudits.map((id) => [id, ['error', { minScore: 1 }]])),
	'resource-summary:script:size': ['error', { maxNumericValue: pages[path] }],
	// Everything a page transfers (fonts, images, CSS, JS). Only a warning:
	// images legitimately change with content. Heaviest page: 875 KB.
	'total-byte-weight': ['warn', { maxNumericValue: 1000 * KB }]
});

module.exports = {
	ci: {
		collect: {
			url: Object.keys(pages).map((path) => `${baseUrl}${path}`),
			// One run per page: the hard checks (categories other than performance,
			// bytes) are deterministic; only performance is noisy, and it only warns.
			numberOfRuns: 1,
			settings: {
				...(bypassSecret
					? {
							extraHeaders: {
								'x-vercel-protection-bypass': bypassSecret,
								// Chrome fetches service-worker.js without extraHeaders; the
								// cookie Vercel sets in return lets it through, instead of a
								// redirect to Vercel login and a console error.
								'x-vercel-set-bypass-cookie': 'true'
							}
						}
					: {}),
				// Vercel injects its toolbar into preview deployments only. Blocked, a
				// preview loads what production loads, so the budgets apply to both.
				blockedUrlPatterns: ['*vercel.live*'],
				// Every non-production deployment is `noindex` (meta tag and Vercel's
				// X-Robots-Tag), and so are /login and /signup in production.
				skipAudits: ['is-crawlable'],
				chromeFlags: '--no-sandbox --headless=new'
			}
		},
		assert: {
			assertMatrix: Object.keys(pages).map((path) => ({
				matchingUrlPattern: urlPattern(path),
				assertions: assertionsFor(path)
			}))
		},
		upload: {
			// Not temporary-public-storage: reports carry the bypass secret (see
			// above), and the workflow redacts it from these files before upload.
			target: 'filesystem',
			outputDir: './lhci-reports'
		}
	}
};
