import { defineConfig } from 'tsup';

import pkg from './package.json' with { type: 'json' };

export default defineConfig({
	entry: ['src/index.ts'],
	format: ['esm'],
	dts: false,
	bundle: true,
	noExternal: [/@scrt-link\/.*/],
	banner: { js: '#!/usr/bin/env node' },
	// Inline the package version so `scrtlink --version` matches what was published.
	define: { __CLI_VERSION__: JSON.stringify(pkg.version) }
});
