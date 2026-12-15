// Vite plugin that builds the MCP App views. Build time and dev server only (Node).
// `import html from 'virtual:mcp-app/<name>'` gives the view as one self-contained HTML
// string (script inlined), which the MCP server returns as a `ui://` resource. MCP hosts
// render it in a sandboxed iframe that may not load anything else. The id has no `.html`
// extension on purpose: Vite would process it as a page.
//
// Views import their translations from `mcp-app:messages`: only the keys they use
// (MESSAGE_KEYS), for every locale, read from messages/*.json. Importing the paraglide
// messages instead would bundle every string of the site (megabytes).

import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

import { build } from 'esbuild';
import type { Plugin } from 'vite';

const PREFIX = 'virtual:mcp-app/';
const RESOLVED_PREFIX = `\0${PREFIX}`;

const VIEWS: Record<string, { template: string; entry: string }> = {
	'create-secret': {
		template: 'src/lib/mcp-app/create-secret-view.html',
		entry: 'src/lib/mcp-app/create-secret-view.ts'
	}
};

const MESSAGES_ID = 'mcp-app:messages';
const MESSAGES_DIR = 'messages';

/** Message keys the views use: every `mcp_app_*` key, plus shared labels. */
const isViewMessage = (key: string) =>
	key.startsWith('mcp_app_') ||
	[
		'sleek_away_gull_gaze',
		'close_pink_ant_radiate',
		'secret_expiration_one_day',
		'secret_expiration_one_week',
		'secret_expiration_one_month'
	].includes(key);

/** `{ [locale]: { [key]: message } }` for the view messages, from messages/<locale>.json. */
const loadViewMessages = async () => {
	const files = (await readdir(resolve(MESSAGES_DIR))).filter((file) => file.endsWith('.json'));
	const entries = await Promise.all(
		files.map(async (file) => {
			const all = JSON.parse(await readFile(resolve(MESSAGES_DIR, file), 'utf8'));
			const picked = Object.fromEntries(
				Object.entries(all).filter(
					([key, value]) => isViewMessage(key) && typeof value === 'string'
				)
			);
			return [file.replace(/\.json$/, ''), picked] as const;
		})
	);
	return {
		messages: Object.fromEntries(entries),
		files: files.map((f) => resolve(MESSAGES_DIR, f))
	};
};

/** Inlines a bundled script into the view template. */
const renderView = (template: string, script: string) =>
	// A literal "</script" in the bundle would end the inline script early.
	template.replace('/*__SCRIPT__*/', () => script.replaceAll('</script', '<\\/script'));

export const mcpAppViews = (): Plugin => ({
	name: 'scrt-link:mcp-app-views',
	resolveId(id) {
		return id.startsWith(PREFIX) ? `\0${id}` : undefined;
	},
	async load(id) {
		if (!id.startsWith(RESOLVED_PREFIX)) return;
		const view = VIEWS[id.slice(RESOLVED_PREFIX.length)];
		if (!view) throw new Error(`Unknown MCP App view: ${id.slice(1)}`);

		const entry = resolve(view.entry);
		const template = resolve(view.template);
		const { messages, files } = await loadViewMessages();
		const bundle = await build({
			entryPoints: [entry],
			bundle: true,
			write: false,
			format: 'esm',
			platform: 'browser',
			target: 'es2022',
			minify: true,
			metafile: true,
			legalComments: 'none',
			// Keep non-ASCII text readable (and smaller) instead of \u escapes.
			charset: 'utf8',
			plugins: [
				{
					name: 'mcp-app-messages',
					setup(esbuild) {
						esbuild.onResolve({ filter: /^mcp-app:messages$/ }, () => ({
							path: MESSAGES_ID,
							namespace: 'mcp-app'
						}));
						esbuild.onLoad({ filter: /.*/, namespace: 'mcp-app' }, () => ({
							contents: `export default ${JSON.stringify(messages)};`,
							loader: 'js'
						}));
					}
				}
			]
		});

		// Rebuild in dev when the view or anything it imports changes.
		this.addWatchFile(template);
		for (const file of files) this.addWatchFile(file);
		for (const input of Object.keys(bundle.metafile.inputs)) {
			if (!input.startsWith('mcp-app:')) this.addWatchFile(resolve(input));
		}

		const html = renderView(await readFile(template, 'utf8'), bundle.outputFiles[0].text);
		return `export default ${JSON.stringify(html)};`;
	}
});
