import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { DAY, decryptString, SecretType } from '@scrt-link/core';
import { build } from 'esbuild';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import pkg from '../package.json' with { type: 'json' };

/**
 * Runs the real CLI in a child process. The bundle is built from source like
 * tsup builds it (`@scrt-link/*` inlined, from source rather than `dist`;
 * `commander` left as an import; `__CLI_VERSION__` defined), and a preloaded
 * module replaces `fetch` so no request leaves the machine: it records what the
 * CLI sends and answers with `STUB_STATUS` / `STUB_BODY`.
 */
const run = promisify(execFile);

let dir: string;
let cli: string;
let stub: string;

beforeAll(async () => {
	// Inside the package, so the bundle resolves `commander` from its node_modules.
	const cache = resolve(__dirname, '../node_modules/.cache');
	mkdirSync(cache, { recursive: true });
	dir = mkdtempSync(join(cache, 'cli-test-'));
	cli = join(dir, 'cli.mjs');
	stub = join(dir, 'fetch-stub.mjs');

	await build({
		entryPoints: [resolve(__dirname, 'index.ts')],
		bundle: true,
		platform: 'node',
		format: 'esm',
		outfile: cli,
		external: ['commander'],
		alias: { '@scrt-link/client': resolve(__dirname, '../../client/src/index.ts') },
		// Same as tsup.config.ts: the version is inlined at build time.
		define: { __CLI_VERSION__: JSON.stringify(pkg.version) },
		logLevel: 'silent'
	});

	writeFileSync(
		stub,
		`import { appendFileSync } from 'node:fs';
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init = {}) => {
	if (String(url).startsWith('data:')) return realFetch(url);
	appendFileSync(process.env.STUB_LOG, JSON.stringify({ url: String(url), headers: init.headers, body: JSON.parse(init.body) }) + '\\n');
	return new Response(process.env.STUB_BODY, {
		status: Number(process.env.STUB_STATUS),
		headers: { 'content-type': 'application/json' }
	});
};
`
	);
}, 30_000);

afterAll(() => {
	if (dir) rmSync(dir, { recursive: true, force: true });
});

type Sent = { url: string; headers: Record<string, string>; body: Record<string, unknown> };

const scrtlink = async (
	args: string[],
	{
		env = {},
		status = 200,
		response = { receiptId: 'r1', expiresIn: 7 * DAY, expiresAt: 'x', viewLimit: 1 }
	}: { env?: Record<string, string>; status?: number; response?: unknown } = {}
) => {
	const log = join(dir, `requests-${crypto.randomUUID()}.jsonl`);
	writeFileSync(log, '');
	// Inherit the environment (Windows needs e.g. SystemRoot), minus the API key
	// variable unless a test sets it.
	const inherited = { ...process.env };
	delete inherited.SCRT_LINK_API_KEY;
	// --import takes a URL; a bare Windows path (C:\…) is rejected.
	const result = await run(process.execPath, ['--import', pathToFileURL(stub).href, cli, ...args], {
		env: {
			...inherited,
			STUB_LOG: log,
			STUB_STATUS: String(status),
			STUB_BODY: JSON.stringify(response),
			...env
		}
	}).then(
		({ stdout, stderr }) => ({ code: 0, stdout, stderr }),
		(error: { code: number; stdout: string; stderr: string }) => ({
			code: error.code,
			stdout: error.stdout,
			stderr: error.stderr
		})
	);
	const requests: Sent[] = readFileSync(log, 'utf8')
		.split('\n')
		.filter(Boolean)
		.map((line) => JSON.parse(line));
	return { ...result, requests };
};

const masterKeyFrom = (stdout: string) => stdout.trim().split('#')[1];

describe('scrtlink CLI', () => {
	test('--version prints the package version', async () => {
		const { code, stdout } = await scrtlink(['--version']);

		expect(code).toBe(0);
		expect(stdout.trim()).toBe(pkg.version);
	});

	test('prints only the secret link on success', async () => {
		const { code, stdout, stderr, requests } = await scrtlink(['hello', '--api-key', 'k1']);

		expect(code).toBe(0);
		expect(stderr).toBe('');
		expect(stdout).toMatch(/^https:\/\/scrt\.link\/s#[A-Za-z0-9_-]+\n$/);
		expect(requests).toHaveLength(1);
		expect(requests[0].url).toBe('https://scrt.link/api/v1/secrets');
		expect(requests[0].headers.Authorization).toBe('Bearer k1');
		expect(await decryptString(requests[0].body.content as string, masterKeyFrom(stdout))).toBe(
			'hello'
		);
	});

	test('reads the API key from SCRT_LINK_API_KEY', async () => {
		const { code, requests } = await scrtlink(['hello'], {
			env: { SCRT_LINK_API_KEY: 'from-env' }
		});

		expect(code).toBe(0);
		expect(requests[0].headers.Authorization).toBe('Bearer from-env');
	});

	test('fails without an API key, before any request', async () => {
		const { code, stderr, requests } = await scrtlink(['hello']);

		expect(code).toBe(1);
		expect(stderr).toContain('API key required');
		expect(requests).toHaveLength(0);
	});

	test('maps options onto the request', async () => {
		const { code, stdout, requests } = await scrtlink([
			'https://example.com',
			'--api-key',
			'k',
			'--type',
			'redirect',
			'--expires',
			'1d',
			'--views',
			'5',
			'--note',
			'For Bob',
			'--host',
			'secrets.example.com'
		]);

		expect(code).toBe(0);
		expect(stdout.startsWith('https://secrets.example.com/s#')).toBe(true);
		const [{ url, body }] = requests;
		expect(url).toBe('https://secrets.example.com/api/v1/secrets');
		expect(body).toMatchObject({ expiresIn: DAY, viewLimit: 5, publicNote: 'For Bob' });
		expect(JSON.parse(await decryptString(body.meta as string, masterKeyFrom(stdout)))).toEqual({
			secretType: SecretType.REDIRECT
		});
	});

	test.each([
		['1h', 60 * 60 * 1000],
		['1w', 7 * DAY],
		['1m', 30 * DAY]
	])('--expires %s sends %i ms', async (flag, ms) => {
		const { requests } = await scrtlink(['hello', '--api-key', 'k', '--expires', flag]);

		expect(requests[0].body.expiresIn).toBe(ms);
	});

	test('password-protects the secret with --password', async () => {
		const { stdout, requests } = await scrtlink(['hello', '--api-key', 'k', '--password', 'pw']);

		const inner = await decryptString(requests[0].body.content as string, masterKeyFrom(stdout));
		expect(await decryptString(inner, 'pw')).toBe('hello');
	});

	test('rejects an unknown --expires value, before any request', async () => {
		const { code, stderr, requests } = await scrtlink([
			'hello',
			'--api-key',
			'k',
			'--expires',
			'2y'
		]);

		expect(code).toBe(1);
		expect(stderr).toContain('Invalid --expires value "2y"');
		expect(requests).toHaveLength(0);
	});

	test('prints the API error and exits non-zero', async () => {
		const { code, stdout, stderr } = await scrtlink(['hello', '--api-key', 'bad'], {
			status: 403,
			response: { error: 'Invalid API key.' }
		});

		expect(code).toBe(1);
		expect(stdout).toBe('');
		expect(stderr).toContain('Invalid API key.');
	});
});
