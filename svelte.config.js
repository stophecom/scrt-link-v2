import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { mdsvex } from 'mdsvex';

/** @type {import('mdsvex').MdsvexOptions} */
const mdsvexOptions = {
	extensions: ['.md']
};

/** @type {import('@sveltejs/kit').Config} */
const config = {
	// Consult https://svelte.dev/docs/kit/integrations
	// for more information about preprocessors
	preprocess: [vitePreprocess(), mdsvex(mdsvexOptions)],

	kit: {
		alias: {
			// Shared test helpers (factories, request-event builder): `$test/...`
			$test: 'src/test'
		},
		// adapter-auto only supports some environments, see https://svelte.dev/docs/kit/adapter-auto for a list.
		// If your environment is not supported, or you settled on a specific environment, switch out the adapter.
		// See https://svelte.dev/docs/kit/adapters for more information about adapters.
		adapter:
			process.env.ADAPTER === 'node'
				? (await import('@sveltejs/adapter-node')).default()
				: (await import('@sveltejs/adapter-vercel')).default({
						// Previews use the staging database, which sits near Frankfurt. Served from
						// iad1, every query crosses the Atlantic and requests hit the 15 s function
						// timeout (504s in the e2e runs); fra1 answers in ~20 ms. Production keeps
						// the project's regions.
						regions: process.env.VERCEL_ENV === 'preview' ? ['fra1'] : undefined,
						// The nightly cron (/api/v1/cron) needs up to 300 s. Set it here, not with a
						// route-level `export const config`: any per-route config splits the app into
						// several Vercel functions, routed by the raw path. Localized paths (/de/...)
						// are only resolved by the `reroute` hook, so they would land in the catch-all
						// function, which doesn't serve them, and 404.
						maxDuration: 300
					}),

		csrf: { checkOrigin: process.env.CSRF_CHECK_ORIGIN === 'false' ? false : true }, // For debug purposes only

		csp: {
			mode: 'auto',
			directives: {
				'default-src': ['none'],
				'script-src': [
					'self',
					// Hash of mode-watcher's inline anti-FOUC `setInitialMode` script in <head>.
					// SvelteKit doesn't nonce library-injected head scripts, so it must be
					// allowlisted by hash. Re-check this if mode-watcher is upgraded or its
					// <ModeWatcher> props change (the inline script content would change).
					'sha256-cIZByCqcmZEwY5l704mu2OYBzfdBwMjhGZvxBc2yUeE=',
					'https://js.stripe.com',
					'https://vercel.live',
					'https://www.google.com',
					'https://www.gstatic.com'
				],
				'style-src': ['self', 'unsafe-inline'],
				'img-src': [
					'self',
					'data:',
					'blob:',
					'https://*.os.zrh1.flow.swiss',
					'https://scrt-link.imgix.net',
					'https://lh3.googleusercontent.com'
				],
				'media-src': ['self'],
				'connect-src': ['self', 'data:', 'https://*.os.zrh1.flow.swiss', 'https://plausible.io'],
				'frame-src': [
					'self',
					'https://js.stripe.com',
					'https://vercel.live',
					'https://www.google.com'
				],
				'worker-src': ['self'],
				'object-src': ['none'],
				'base-uri': ['self'],
				'frame-ancestors': ['none'],
				'form-action': ['self'],
				'manifest-src': ['self']
			}
		}
	},

	extensions: ['.svelte', '.svx', '.md']
};

export default config;
