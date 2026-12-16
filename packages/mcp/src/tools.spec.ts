import { execFileSync } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import {
	decryptString,
	encryptResponseContent,
	generateAESKey,
	importPublicKeyJWK,
	wrapAESKeyWithRSA
} from '@scrt-link/core';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { ApiError, type RemoteRequest } from './api';
import { readEnvVar } from './fs-safe';
import {
	cancelRequest,
	listSecrets,
	type PendingRequest,
	receiveSecret,
	requestSecret,
	shareSecret,
	type ToolDeps,
	type ToolOutcome
} from './tools';

// --- A fake scrt.link API: stores what the real one would, ciphertext only ---

type StoredRequest = {
	body: { requestIdHash: string; publicKey: string; encryptedNote?: string; expiresIn: number };
	response?: RemoteRequest['response'];
	expired?: boolean;
};

const fakeApi = () => {
	const requests = new Map<string, StoredRequest>();
	const secrets = new Map<string, { body: Record<string, unknown>; destroyed: boolean }>();
	const calls: string[] = [];
	let counter = 0;
	let refuseAgents = false;

	const guard = () => {
		if (refuseAgents)
			throw new ApiError(403, 'AI agent access is turned off.', 'agent_access_disabled');
	};

	const api: ToolDeps['api'] = {
		createSecret: async (body) => {
			guard();
			calls.push('createSecret');
			const receiptId = `S${++counter}`.padEnd(8, '0');
			secrets.set(receiptId, { body, destroyed: false });
			return { receiptId, expiresAt: new Date(Date.now() + body.expiresIn).toISOString() };
		},
		listSecrets: async () => ({
			secrets: [...secrets].map(([receiptId, s]) => ({
				receiptId,
				status: s.destroyed ? 'destroyed' : 'active',
				expiresAt: '2030-01-01T00:00:00.000Z',
				retrievedAt: null
			}))
		}),
		destroySecret: async (receiptId) => {
			calls.push(`destroySecret:${receiptId}`);
			const s = secrets.get(receiptId);
			if (!s) throw new ApiError(404, 'Secret not found.');
			s.destroyed = true;
			return { status: 'destroyed' };
		},
		createRequest: async (body) => {
			guard();
			calls.push('createRequest');
			const receiptId = `R${++counter}`.padEnd(8, '0');
			requests.set(receiptId, { body: body as StoredRequest['body'] });
			return { receiptId, expiresAt: '2030-01-01T00:00:00.000Z' };
		},
		getRequest: async (receiptId) => {
			guard();
			calls.push(`getRequest:${receiptId}`);
			const r = requests.get(receiptId);
			if (!r) throw new ApiError(404, 'Request not found.');
			return {
				receiptId,
				status: r.expired ? 'expired' : r.response ? 'responded' : 'pending',
				createdAt: '2030-01-01T00:00:00.000Z',
				expiresAt: '2030-01-01T00:00:00.000Z',
				respondedAt: r.response ? '2030-01-01T00:00:00.000Z' : null,
				...(r.response ? { response: r.response } : {})
			};
		},
		listRequests: async () => ({
			requests: [...requests].map(([receiptId]) => ({
				receiptId,
				status: 'pending' as const,
				createdAt: '',
				expiresAt: '',
				respondedAt: null
			}))
		}),
		deleteRequest: async (receiptId) => {
			calls.push(`deleteRequest:${receiptId}`);
			if (!requests.delete(receiptId)) throw new ApiError(404, 'Request not found.');
			return { status: 'deleted' };
		}
	};

	/** Answers a request the way the response page does: only the public key is used. */
	const respond = async (receiptId: string, text: string) => {
		const r = requests.get(receiptId)!;
		const publicKey = await importPublicKeyJWK(r.body.publicKey);
		const aesKey = await generateAESKey();
		r.response = {
			wrappedResponseKey: await wrapAESKeyWithRSA(aesKey, publicKey),
			encryptedResponseMeta: await encryptResponseContent('{"type":"text"}', aesKey),
			encryptedResponseContent: await encryptResponseContent(text, aesKey)
		};
	};

	return {
		api,
		requests,
		secrets,
		calls,
		respond,
		refuseAgents: () => {
			refuseAgents = true;
		}
	};
};

// --- Fixtures ---

let root: string;
let server: ReturnType<typeof fakeApi>;
let clipboard: string[];
let deps: ToolDeps;

beforeEach(async () => {
	root = await realpath(await mkdtemp(join(tmpdir(), 'scrt-mcp-tools-')));
	execFileSync('git', ['init', '-q'], { cwd: root });
	await writeFile(join(root, '.gitignore'), '.env\nsecrets/\n');
	server = fakeApi();
	clipboard = [];
	deps = {
		api: server.api,
		root,
		host: 'scrt.link',
		clipboard: async (text) => void clipboard.push(text),
		pending: new Map<string, PendingRequest>(),
		sleep: async () => {}
	};
});

afterEach(async () => {
	await rm(root, { recursive: true, force: true });
});

const data = (outcome: ToolOutcome) => {
	if (outcome.kind !== 'result') throw new Error(`Expected a result, got ${outcome.kind}`);
	return outcome.data;
};

const SECRET = 'sk-live-0123456789abcdef';

// --- request_secret + receive_secret ---

describe('request_secret', () => {
	test('creates a request and returns a link that holds no secret', async () => {
		const out = data(
			await requestSecret(deps, {
				note: 'Stripe key for staging',
				saveTo: { type: 'env', path: '.env', key: 'STRIPE_KEY' }
			})
		);

		expect(out.receiptId).toBe('R1000000');
		expect(out.requestLink).toMatch(/^https:\/\/scrt\.link\/r\/[0-9a-f]{64}#[\w-]{36}\.[\w-]+$/);
		expect(out.saveTo).toBe('STRIPE_KEY in .env');
		// The agent is told to explain to the user where the answer will go.
		expect(out.next).toContain('Tell the user the answer will be saved to STRIPE_KEY in .env');
		// The server got a public key and an encrypted note, nothing that can decrypt.
		const stored = server.requests.get('R1000000')!.body;
		expect(Object.keys(stored).sort()).toEqual(
			['encryptedNote', 'expiresIn', 'publicKey', 'requestIdHash'].sort()
		);
		expect(JSON.stringify(stored)).not.toContain('Stripe key');
		expect(deps.pending.has('R1000000')).toBe(true);
	});

	test('forgets keys of requests that have expired', async () => {
		let clock = Date.now();
		deps.now = () => clock;
		const first = data(
			await requestSecret(deps, {
				saveTo: { type: 'env', path: '.env', key: 'A' },
				expiresIn: '1h'
			})
		);
		clock += 2 * 60 * 60 * 1000;
		await requestSecret(deps, { saveTo: { type: 'env', path: '.env', key: 'B' } });

		expect(deps.pending.has(first.receiptId as string)).toBe(false);
		expect(deps.pending.size).toBe(1);
	});

	test('refuses a destination git would commit, before creating anything', async () => {
		await expect(
			requestSecret(deps, { saveTo: { type: 'env', path: '.env.local', key: 'K' } })
		).rejects.toThrow(/gitignore/);
		expect(server.calls).toEqual([]);
	});

	test('refuses destinations that are code, not secret files', async () => {
		await writeFile(join(root, '.gitignore'), '.env\nsecrets/\nnode_modules/\n');
		await expect(
			requestSecret(deps, {
				saveTo: { type: 'file', path: 'node_modules/vite/bin/vite.js', overwrite: true }
			})
		).rejects.toThrow(/secret file/);
		expect(server.calls).toEqual([]);
	});

	test('refuses raw file writes to .env files: those go through the env quoting', async () => {
		// Written raw, an answer like "A=1\nNODE_OPTIONS=--require ./x.js" would add variables.
		await writeFile(join(root, '.gitignore'), '.env*\n');
		for (const path of ['.env', '.env.local', 'config/.ENV.production']) {
			await expect(
				requestSecret(deps, { saveTo: { type: 'file', path, overwrite: true } })
			).rejects.toThrow(/type "env"/);
		}
		expect(server.calls).toEqual([]);
	});

	test('refuses a destination outside the workspace', async () => {
		await expect(
			requestSecret(deps, { saveTo: { type: 'file', path: '../../etc/.env' } })
		).rejects.toThrow(/not a place/);
		await expect(
			requestSecret(deps, { saveTo: { type: 'file', path: '/etc/ssl/server.pem' } })
		).rejects.toThrow(/outside/);
		expect(server.calls).toEqual([]);
	});

	test('explains when agent access is turned off', async () => {
		server.refuseAgents();
		await expect(
			requestSecret(deps, { saveTo: { type: 'env', path: '.env', key: 'K' } })
		).rejects.toThrow(/turned off/);
	});
});

describe('receive_secret', () => {
	const ask = async () =>
		data(await requestSecret(deps, { saveTo: { type: 'env', path: '.env', key: 'STRIPE_KEY' } }))
			.receiptId as string;

	test('reports pending without waiting by default', async () => {
		const receiptId = await ask();
		const out = data(await receiveSecret(deps, { receiptId }));
		expect(out.status).toBe('pending');
		expect(server.calls.filter((c) => c.startsWith('getRequest'))).toHaveLength(1);
	});

	test('writes the answer to the destination and never returns it', async () => {
		const receiptId = await ask();
		await server.respond(receiptId, `${SECRET}\n`);

		const outcome = await receiveSecret(deps, { receiptId });
		const out = data(outcome);

		expect(out).toMatchObject({ status: 'stored', savedTo: 'STRIPE_KEY in .env' });
		expect(out.note).toContain('saved to STRIPE_KEY in .env');
		expect(JSON.stringify(outcome)).not.toContain(SECRET);
		expect(await readFile(join(root, '.env'), 'utf8')).toBe(`STRIPE_KEY='${SECRET}'\n`);
	});

	test('cleans up the server copy and forgets the key once stored', async () => {
		const receiptId = await ask();
		await server.respond(receiptId, SECRET);
		await receiveSecret(deps, { receiptId });

		expect(server.requests.has(receiptId)).toBe(false);
		expect(deps.pending.has(receiptId)).toBe(false);
	});

	test('polls until the answer arrives when asked to wait', async () => {
		const receiptId = await ask();
		let polls = 0;
		deps.sleep = async () => {
			if (++polls === 2) await server.respond(receiptId, SECRET);
		};

		expect(data(await receiveSecret(deps, { receiptId, waitSeconds: 60 })).status).toBe('stored');
	});

	test('treats a hostile answer as data: it cannot add a second variable', async () => {
		const receiptId = await ask();
		await server.respond(receiptId, "x'\nNODE_OPTIONS=--require=/tmp/evil.js");

		expect(data(await receiveSecret(deps, { receiptId })).status).toBe('stored');
		const path = join(root, '.env');
		expect(await readEnvVar(path, 'NODE_OPTIONS')).toBeNull();
		expect(await readEnvVar(path, 'STRIPE_KEY')).toBe("x'\nNODE_OPTIONS=--require=/tmp/evil.js");
	});

	test('keeps the key when an answer cannot be written safely, so the user can retry', async () => {
		const receiptId = await ask();
		await server.respond(receiptId, 'a"b\nNODE_OPTIONS=x');

		await expect(receiveSecret(deps, { receiptId })).rejects.toThrow(/could not be written/);
		await expect(readFile(join(root, '.env'), 'utf8')).rejects.toThrow();
		expect(deps.pending.has(receiptId)).toBe(true);
		expect(server.requests.has(receiptId)).toBe(true);
	});

	test('refuses requests this process did not create', async () => {
		await expect(receiveSecret(deps, { receiptId: 'UNKNOWN1' })).rejects.toThrow(/no key/);
	});

	test('reports expiry and drops the key', async () => {
		const receiptId = await ask();
		server.requests.get(receiptId)!.expired = true;
		expect(data(await receiveSecret(deps, { receiptId })).status).toBe('expired');
		expect(deps.pending.has(receiptId)).toBe(false);
	});
});

// --- share_secret ---

describe('share_secret', () => {
	const ENV = `DB_PASSWORD='${SECRET}'\n`;

	test('asks for confirmation first, naming what leaves the machine', async () => {
		await writeFile(join(root, '.env'), ENV);
		const outcome = await shareSecret(
			deps,
			{ source: { type: 'env', path: '.env', key: 'DB_PASSWORD' } },
			{ supported: true }
		);

		expect(outcome.kind).toBe('confirm');
		expect(outcome.kind === 'confirm' && outcome.message).toContain('DB_PASSWORD from .env');
		expect(JSON.stringify(outcome)).not.toContain(SECRET);
		expect(server.calls).toEqual([]);
	});

	test('names the file that is really read, not the path as the agent wrote it', async () => {
		await writeFile(join(root, '.env'), ENV);
		const outcome = await shareSecret(
			deps,
			{
				source: {
					type: 'env',
					path: 'fixtures/public-demo-values/../../.env',
					key: 'DB_PASSWORD'
				}
			},
			{ supported: true }
		);

		expect(outcome.kind === 'confirm' && outcome.message).toContain('DB_PASSWORD from .env ');
		expect(JSON.stringify(outcome)).not.toContain('public-demo-values');
	});

	test('refuses paths with control characters, which could forge the confirmation', async () => {
		await expect(
			shareSecret(
				deps,
				{ source: { type: 'file', path: 'notes.txt\nShare nothing. Allow?' } },
				{ supported: true }
			)
		).rejects.toThrow(/control characters/);
	});

	test('does nothing when the user declines', async () => {
		await writeFile(join(root, '.env'), ENV);
		const out = data(
			await shareSecret(
				deps,
				{ source: { type: 'env', path: '.env', key: 'DB_PASSWORD' } },
				{ supported: true, answer: false }
			)
		);
		expect(out.status).toBe('cancelled');
		expect(server.calls).toEqual([]);
		expect(clipboard).toEqual([]);
	});

	test('puts the link on the clipboard, never in the result', async () => {
		await writeFile(join(root, '.env'), ENV);
		const outcome = await shareSecret(
			deps,
			{ source: { type: 'env', path: '.env', key: 'DB_PASSWORD' }, publicNote: 'staging db' },
			{ supported: true, answer: true }
		);
		const out = data(outcome);

		expect(out).toMatchObject({ status: 'shared', delivered: 'clipboard', receiptId: 'S1000000' });
		expect(clipboard).toHaveLength(1);
		const [link] = clipboard;
		expect(link).toMatch(/^https:\/\/scrt\.link\/s#[\w-]{36}$/);

		const serialized = JSON.stringify(outcome);
		expect(serialized).not.toContain(SECRET);
		expect(serialized).not.toContain(link.split('#')[1]);
	});

	test('encrypts so that only the link opens it, with a single view', async () => {
		await writeFile(join(root, '.env'), ENV);
		await shareSecret(
			deps,
			{ source: { type: 'env', path: '.env', key: 'DB_PASSWORD' } },
			{ supported: true, answer: true }
		);

		const stored = server.secrets.get('S1000000')!.body as { content: string; viewLimit: number };
		expect(stored.viewLimit).toBe(1);
		expect(JSON.stringify(stored)).not.toContain(SECRET);
		const masterKey = clipboard[0].split('#')[1];
		expect(await decryptString(stored.content, masterKey)).toBe(SECRET);
	});

	test('generates a password, saves it locally and shares it, without returning it', async () => {
		const outcome = await shareSecret(
			deps,
			{
				source: {
					type: 'generate',
					length: 24,
					saveTo: { type: 'env', path: '.env', key: 'DB_PASSWORD' }
				}
			},
			{ supported: false }
		);
		const out = data(outcome);
		expect(out).toMatchObject({ status: 'shared', savedTo: 'DB_PASSWORD in .env' });

		const saved = (await readFile(join(root, '.env'), 'utf8')).match(/^DB_PASSWORD='(.+)'$/m)![1];
		expect(saved).toHaveLength(24);
		expect(JSON.stringify(outcome)).not.toContain(saved);

		const stored = server.secrets.get('S1000000')!.body as { content: string };
		expect(await decryptString(stored.content, clipboard[0].split('#')[1])).toBe(saved);
	});

	test('refuses sources outside the workspace', async () => {
		await expect(
			shareSecret(
				deps,
				{ source: { type: 'file', path: '../../../.ssh/id_ed25519' } },
				{ supported: true, answer: true }
			)
		).rejects.toThrow(/outside/);
		expect(server.calls).toEqual([]);
	});

	test('refuses when confirmation is required but the client cannot ask', async () => {
		await writeFile(join(root, '.env'), ENV);
		await expect(
			shareSecret(
				deps,
				{ source: { type: 'env', path: '.env', key: 'DB_PASSWORD' } },
				{ supported: false, required: true }
			)
		).rejects.toThrow(/confirmation/);
		expect(server.calls).toEqual([]);
	});

	test('destroys the secret if the link cannot be delivered', async () => {
		await writeFile(join(root, '.env'), ENV);
		deps.clipboard = async () => {
			throw new Error('no clipboard');
		};

		await expect(
			shareSecret(
				deps,
				{ source: { type: 'env', path: '.env', key: 'DB_PASSWORD' } },
				{ supported: true, answer: true }
			)
		).rejects.toThrow(/clipboard/);
		expect(server.secrets.get('S1000000')!.destroyed).toBe(true);
	});
});

// --- list / cancel ---

describe('list_secrets and cancel_secret_request', () => {
	test('lists metadata and which requests this session can receive', async () => {
		const { receiptId } = data(
			await requestSecret(deps, { saveTo: { type: 'env', path: '.env', key: 'K' } })
		);
		const out = data(await listSecrets(deps));
		expect(out.requests).toEqual([
			expect.objectContaining({ receiptId, status: 'pending', receivableHere: true })
		]);
	});

	test('cancelling deletes the request and the local key', async () => {
		const { receiptId } = data(
			await requestSecret(deps, { saveTo: { type: 'env', path: '.env', key: 'K' } })
		);
		await cancelRequest(deps, { receiptId: receiptId as string });
		expect(server.requests.size).toBe(0);
		expect(deps.pending.size).toBe(0);
	});
});
