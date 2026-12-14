import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { decryptString, SecretType, sha256Hash } from '@scrt-link/core';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';

import { invoke, orHttpError } from '#test/integration/event.ts';

import { GET } from './+server';

afterEach(() => {
	vi.unstubAllGlobals();
});

const moduleSource = 'export const scrtLink = () => {};';

const stubStaticAsset = (response: Response) => {
	const fetchMock = vi.fn(async () => response);
	vi.stubGlobal('fetch', fetchMock);
	return fetchMock;
};

describe('GET /api/v1/client-module', () => {
	test('serves the pre-built module as cross-origin JavaScript', async () => {
		const fetchMock = stubStaticAsset(new Response(moduleSource));

		const response = await invoke(GET, { url: 'https://scrt.link/api/v1/client-module' });

		expect(fetchMock).toHaveBeenCalledWith('/client-module.js');
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toBe('application/javascript');
		expect(response.headers.get('access-control-allow-origin')).toBe('*');
		expect(await response.text()).toBe(moduleSource);
	});

	test.each([
		'scrt.link',
		'www.scrt.link',
		'dev.scrt.link',
		'localhost',
		'scrt-link-v2-abc123-stophe.vercel.app'
	])('is served on %s', async (host) => {
		stubStaticAsset(new Response(moduleSource));

		const response = await invoke(GET, { url: `https://${host}/api/v1/client-module` });

		expect(response.status).toBe(200);
	});

	test('is refused on white-label domains', async () => {
		const fetchMock = stubStaticAsset(new Response(moduleSource));

		const result = await orHttpError(
			invoke(GET, { url: 'https://secrets.example.com/api/v1/client-module' })
		);

		expect(result).toMatchObject({ status: 405 });
		expect(fetchMock).not.toHaveBeenCalled();
	});

	test('404s when the module was not built', async () => {
		stubStaticAsset(new Response('Not found', { status: 404 }));

		const result = await orHttpError(
			invoke(GET, { url: 'https://scrt.link/api/v1/client-module' })
		);

		expect(result).toMatchObject({ status: 404 });
	});
});

/**
 * Builds the module with the same command production uses (`build-client-module`,
 * run after `vite build`), then imports it the way users do:
 * `import { scrtLink } from 'https://scrt.link/api/v1/client-module'`.
 */
describe('hosted client module bundle', () => {
	let outDir: string;
	let bundle: string;
	let hosted: typeof import('../../../../../packages/client/src/index');

	beforeAll(async () => {
		// Resolved from this file, so the test works from any working directory.
		const root = fileURLToPath(new URL('../../../../../', import.meta.url));
		const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
		const command: string = scripts['build-client-module'];
		const [bin, ...args] = command.split(' ');
		expect(bin).toBe('esbuild');

		outDir = mkdtempSync(join(tmpdir(), 'client-module-'));
		const outfile = join(outDir, 'client-module.js');
		// esbuild's own JS launcher, run with node (node_modules/.bin is a shell
		// script, `.cmd` on Windows).
		execFileSync(
			process.execPath,
			[
				join(root, 'node_modules', 'esbuild', 'bin', 'esbuild'),
				...args.map((arg) => (arg.startsWith('--outfile=') ? `--outfile=${outfile}` : arg))
			],
			{ cwd: root, stdio: 'pipe' }
		);

		bundle = readFileSync(outfile, 'utf8');
		hosted = await import(/* @vite-ignore */ pathToFileURL(outfile).href);
	}, 30_000);

	afterAll(() => {
		if (outDir) rmSync(outDir, { recursive: true, force: true });
	});

	test('is a self-contained ES module (no imports to resolve)', () => {
		// Static or dynamic imports (not `crypto.subtle.importKey`).
		expect(bundle).not.toMatch(/(^|[^.\w])import\s*[({*"'\s]/);
		expect(bundle).not.toMatch(/\brequire\(/);
	});

	test('exports scrtLink (named and default) and SecretType', () => {
		expect(typeof hosted.scrtLink).toBe('function');
		expect(hosted.default).toBe(hosted.scrtLink);
		expect(hosted.SecretType).toMatchObject({ TEXT: SecretType.TEXT });
	});

	test('creates a secret end to end', async () => {
		const realFetch = globalThis.fetch;
		const sent: { url: string; init: RequestInit }[] = [];
		vi.stubGlobal(
			'fetch',
			vi.fn(async (url: string, init: RequestInit) => {
				if (String(url).startsWith('data:')) return realFetch(url);
				sent.push({ url, init });
				return Response.json({ receiptId: 'r1', expiresIn: 1, expiresAt: 'x', viewLimit: 1 });
			})
		);

		const result = await hosted.scrtLink('api-key').createSecret('from the CDN');

		expect(sent).toHaveLength(1);
		expect(sent[0].url).toBe('https://scrt.link/api/v1/secrets');
		const body = JSON.parse(sent[0].init.body as string);
		expect((sent[0].init.headers as Record<string, string>)['X-Checksum']).toBe(
			await sha256Hash(sent[0].init.body as string)
		);

		expect(result.receiptId).toBe('r1');
		const masterKey = result.secretLink.split('#')[1];
		expect(await decryptString(body.content, masterKey)).toBe('from the CDN');
	});
});
