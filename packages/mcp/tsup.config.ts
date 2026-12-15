import { defineConfig } from 'tsup';

export default defineConfig({
	entry: ['src/index.ts'],
	format: ['esm'],
	target: 'node22',
	dts: false,
	bundle: true,
	noExternal: [/@scrt-link\/.*/],
	banner: { js: '#!/usr/bin/env node' }
});
