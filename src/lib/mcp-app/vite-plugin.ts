// Vite plugin that builds the MCP App views. Build time and dev server only (Node).
// `import html from 'virtual:mcp-app/<name>'` gives the view as one self-contained HTML
// string (script inlined), which the MCP server returns as a `ui://` resource. MCP hosts
// render it in a sandboxed iframe that may not load anything else. The id has no `.html`
// extension on purpose: Vite would process it as a page.

import { readFile } from 'node:fs/promises';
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
		const bundle = await build({
			entryPoints: [entry],
			bundle: true,
			write: false,
			format: 'esm',
			platform: 'browser',
			target: 'es2022',
			minify: true,
			metafile: true,
			legalComments: 'none'
		});

		// Rebuild in dev when the view or anything it imports changes.
		this.addWatchFile(template);
		for (const input of Object.keys(bundle.metafile.inputs)) this.addWatchFile(resolve(input));

		const html = renderView(await readFile(template, 'utf8'), bundle.outputFiles[0].text);
		return `export default ${JSON.stringify(html)};`;
	}
});
