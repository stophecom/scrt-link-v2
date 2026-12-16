import {
	DAY,
	decryptString,
	MASTER_PASSWORD_LENGTH,
	pemFooter,
	pemHeader,
	SECRET_ID_LENGTH,
	sha256Hash
} from '@scrt-link/core';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import scrtLinkDefault, { scrtLink, SecretType } from './index';

const globalFetch = globalThis.fetch;

type SentRequest = { url: string; init: RequestInit; body: Record<string, unknown> };

const apiResponse = { receiptId: 'receipt-123', expiresIn: 7 * DAY, expiresAt: '2026-01-01' };

let requests: SentRequest[];
let respondWith: () => Response;

beforeEach(() => {
	requests = [];
	respondWith = () => Response.json(apiResponse);
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string | URL, init: RequestInit = {}) => {
			// decryptString reads data: URLs through fetch; let those through.
			if (String(url).startsWith('data:')) return globalFetch(url);
			requests.push({ url: String(url), init, body: JSON.parse(init.body as string) });
			return respondWith();
		})
	);
});

afterEach(() => {
	vi.unstubAllGlobals();
});

const masterKeyFrom = (secretLink: string) => secretLink.split('#')[1];

describe('scrtLink()', () => {
	test('requires an API key', () => {
		expect(() => scrtLink('')).toThrow('API key is required');
	});

	test('default export is the same factory', () => {
		expect(scrtLinkDefault).toBe(scrtLink);
	});
});

describe('createSecret', () => {
	test('posts to the scrt.link API with the bearer token and host', async () => {
		await scrtLink('my-api-key').createSecret('hello');

		expect(requests).toHaveLength(1);
		const [{ url, init }] = requests;
		expect(url).toBe('https://scrt.link/api/v1/secrets');
		expect(init.method).toBe('POST');
		expect(init.headers).toMatchObject({
			'Content-Type': 'application/json',
			Authorization: 'Bearer my-api-key',
			'X-Host': 'scrt.link'
		});
	});

	test('sends a checksum the server can recompute from the parsed body', async () => {
		await scrtLink('key').createSecret('hello', { publicNote: 'note' });

		const [{ init, body }] = requests;
		// The server hashes JSON.stringify(await request.json()), so the checksum
		// must survive a parse/stringify round trip.
		expect((init.headers as Record<string, string>)['X-Checksum']).toBe(
			await sha256Hash(JSON.stringify(body))
		);
		expect(init.body).toBe(JSON.stringify(body));
	});

	test('returns a link whose fragment holds the master key, merged with the API response', async () => {
		const result = await scrtLink('key').createSecret('hello');

		expect(result).toMatchObject(apiResponse);
		expect(result.secretLink).toMatch(/^https:\/\/scrt\.link\/s#[A-Za-z0-9_-]+$/);
		expect(masterKeyFrom(result.secretLink)).toHaveLength(MASTER_PASSWORD_LENGTH);
	});

	test('derives secretIdHash from the master key the way the reader page does', async () => {
		const { secretLink } = await scrtLink('key').createSecret('hello');
		const masterKey = masterKeyFrom(secretLink);

		expect(requests[0].body.secretIdHash).toBe(
			await sha256Hash(masterKey.substring(SECRET_ID_LENGTH))
		);
	});

	test('encrypts content and meta with the master key; nothing in plaintext', async () => {
		const { secretLink } = await scrtLink('key').createSecret('top secret');
		const masterKey = masterKeyFrom(secretLink);
		const { body } = requests[0];

		expect(JSON.stringify(body)).not.toContain('top secret');
		expect(JSON.stringify(body)).not.toContain(masterKey);
		expect(await decryptString(body.content as string, masterKey)).toBe('top secret');
		expect(JSON.parse(await decryptString(body.meta as string, masterKey))).toEqual({
			secretType: SecretType.TEXT
		});
	});

	test('applies defaults: 7 days, one view, PEM public key', async () => {
		await scrtLink('key').createSecret('hello');
		const { body } = requests[0];

		// Declared in the clear too, so the server applies plan and white-label type checks.
		expect(body.secretType).toBe(SecretType.TEXT);
		expect(body.expiresIn).toBe(7 * DAY);
		expect(body.viewLimit).toBe(1);
		expect(body.publicKey).toMatch(new RegExp(`^${pemHeader}[\\s\\S]+${pemFooter}$`));
		// Matches secretFormSchema's publicKey length check.
		expect(body.publicKey).toHaveLength(212);
	});

	test('passes options through', async () => {
		await scrtLink('key').createSecret('https://example.com', {
			secretType: SecretType.REDIRECT,
			expiresIn: DAY,
			viewLimit: 5,
			publicNote: 'For Bob'
		});
		const { body } = requests[0];

		expect(body).toMatchObject({
			secretType: SecretType.REDIRECT,
			expiresIn: DAY,
			viewLimit: 5,
			publicNote: 'For Bob'
		});
	});

	test('stores the secret type in the encrypted meta', async () => {
		const { secretLink } = await scrtLink('key').createSecret('https://example.com', {
			secretType: SecretType.REDIRECT
		});

		expect(
			JSON.parse(await decryptString(requests[0].body.meta as string, masterKeyFrom(secretLink)))
		).toEqual({ secretType: SecretType.REDIRECT });
	});

	test('a password adds an inner encryption layer', async () => {
		const { secretLink } = await scrtLink('key').createSecret('hello', { password: 'pw' });
		const masterKey = masterKeyFrom(secretLink);
		const { body } = requests[0];

		const inner = await decryptString(body.content as string, masterKey);
		expect(inner).not.toBe('hello');
		expect(await decryptString(inner, 'pw')).toBe('hello');

		const innerMeta = await decryptString(body.meta as string, masterKey);
		expect(JSON.parse(await decryptString(innerMeta, 'pw'))).toEqual({
			secretType: SecretType.TEXT
		});
		// The server stores a hash of it to gate access.
		expect(body.password).toBe('pw');
	});

	test('uses a custom host for the request and the link', async () => {
		const { secretLink } = await scrtLink('key').createSecret('hello', {
			host: 'secrets.example.com'
		});

		expect(requests[0].url).toBe('https://secrets.example.com/api/v1/secrets');
		expect((requests[0].init.headers as Record<string, string>)['X-Host']).toBe(
			'secrets.example.com'
		);
		expect(secretLink.startsWith('https://secrets.example.com/s#')).toBe(true);
	});

	test('returns the API error body without a link when the request fails', async () => {
		respondWith = () => Response.json({ error: 'Invalid API key.' }, { status: 403 });

		const result = await scrtLink('bad-key').createSecret('hello');

		expect(result).toEqual({ error: 'Invalid API key.' });
	});

	test('generates a fresh master key per secret', async () => {
		const client = scrtLink('key');
		const a = await client.createSecret('one');
		const b = await client.createSecret('two');

		expect(masterKeyFrom(a.secretLink)).not.toBe(masterKeyFrom(b.secretLink));
		expect(requests[0].body.secretIdHash).not.toBe(requests[1].body.secretIdHash);
	});
});
