// The MCP server's tools, independent of the MCP SDK so they can be tested directly
// (Node 22+). The rule every handler follows: plaintext secrets, secret links and link
// keys never appear in a result. Requests' private keys live in this process's memory
// only, so an answer can be received only by the server process that asked.

import { relative } from 'node:path';

import { type Api, ApiError, type RemoteRequest } from './api';
import { generatePassword, openResponse, prepareRequest, sealSecret } from './crypto';
import {
	assertDestinationName,
	assertFileDestinationName,
	assertGitSafe,
	readEnvVar,
	readSourceFile,
	resolveInRoot,
	upsertEnvVar,
	writeSecretFile
} from './fs-safe';
import { assertNoLeak, sanitizeExternalText } from './guard';

// --- Types ---

const MIN = 60 * 1000;
export const EXPIRY = {
	'10m': 10 * MIN,
	'1h': 60 * MIN,
	'1d': 24 * 60 * MIN,
	'7d': 7 * 24 * 60 * MIN
};
export type Expiry = keyof typeof EXPIRY;

/** Where a received or generated secret is written. Paths are relative to the workspace root. */
export type Destination =
	{ type: 'env'; path: string; key: string } | { type: 'file'; path: string; overwrite?: boolean };

/** What a shared secret is read from. The model names a location, never the value. */
export type Source =
	| { type: 'env'; path: string; key: string }
	| { type: 'file'; path: string }
	| { type: 'generate'; length?: number; saveTo?: Destination };

export type PendingRequest = {
	privateKey: CryptoKey;
	saveTo: Destination;
	expiresAt: number;
};

export type ToolDeps = {
	api: Api;
	/** Real path of the workspace root. */
	root: string;
	host: string;
	clipboard: (text: string) => Promise<void>;
	/** Private keys of requests this process made, by receipt id. */
	pending: Map<string, PendingRequest>;
	sleep?: (ms: number) => Promise<void>;
	now?: () => number;
};

/** Whether the client can show a confirmation, and the user's answer if one was given. */
export type Confirmation = { supported: boolean; answer?: boolean; required?: boolean };

export type ToolOutcome =
	{ kind: 'result'; data: Record<string, unknown> } | { kind: 'confirm'; message: string };

const result = (
	data: Record<string, unknown>,
	tainted: (string | undefined | null)[] = []
): ToolOutcome => {
	assertNoLeak(data, tainted);
	return { kind: 'result', data };
};

/** A user-facing failure: its message is safe to show the model. */
export class ToolError extends Error {}

const describeDestination = (d: Destination) =>
	d.type === 'env' ? `${d.key} in ${d.path}` : d.path;

const prepareDestination = async (root: string, destination: Destination) => {
	assertDestinationName(destination.path);
	if (destination.type === 'file') assertFileDestinationName(destination.path);
	const path = await resolveInRoot(root, destination.path);
	await assertGitSafe(path);
	return path;
};

const writeDestination = async (root: string, destination: Destination, value: string) => {
	const path = await prepareDestination(root, destination);
	if (destination.type === 'env') {
		// People paste with a trailing newline; a variable never wants it.
		await upsertEnvVar(path, destination.key, value.trim());
	} else {
		await writeSecretFile(path, value, { overwrite: destination.overwrite ?? false });
	}
};

const explainApiError = (e: unknown): never => {
	if (e instanceof ApiError) {
		if (e.code === 'agent_access_disabled') {
			throw new ToolError(
				'scrt.link refused this: AI agent access is turned off for this account or its organization. An organization owner can change this in the organization settings.'
			);
		}
		throw new ToolError(`scrt.link answered ${e.status}: ${sanitizeExternalText(e.message)}`);
	}
	throw e;
};

// --- request_secret ---

export const requestSecret = async (
	deps: ToolDeps,
	args: { note?: string; saveTo: Destination; expiresIn?: Expiry }
): Promise<ToolOutcome> => {
	const now = deps.now ?? Date.now;
	// Fail before anything is created if the answer couldn't be stored where asked.
	await prepareDestination(deps.root, args.saveTo);

	const expiresIn = EXPIRY[args.expiresIn ?? '1h'];
	const prepared = await prepareRequest({ host: deps.host, note: args.note, expiresIn });
	const created = await deps.api.createRequest(prepared.body).catch(explainApiError);

	// A request's key is useless once the request expired: drop those rather than keep
	// private keys in memory for the life of the process.
	for (const [receiptId, request] of deps.pending) {
		if (request.expiresAt <= now()) deps.pending.delete(receiptId);
	}
	deps.pending.set(created.receiptId, {
		privateKey: prepared.privateKey,
		saveTo: args.saveTo,
		expiresAt: now() + expiresIn
	});

	return result({
		receiptId: created.receiptId,
		requestLink: prepared.requestLink,
		expiresAt: created.expiresAt,
		saveTo: describeDestination(args.saveTo),
		next: `Give requestLink to the person who has the secret and ask them to open it and enter the value there, not in this chat. Tell the user the answer will be saved to ${describeDestination(args.saveTo)} (git-ignored, readable only by their user account) and that you won't see it. Then call receive_secret with this receiptId.`
	});
};

// --- receive_secret ---

const POLL_INTERVAL_MS = 3000;
export const MAX_WAIT_SECONDS = 120;

export const receiveSecret = async (
	deps: ToolDeps,
	args: { receiptId: string; waitSeconds?: number }
): Promise<ToolOutcome> => {
	const sleep = deps.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
	const now = deps.now ?? Date.now;
	const pending = deps.pending.get(args.receiptId);
	if (!pending) {
		throw new ToolError(
			'This server has no key for that request. Only the session that created a request can receive its answer; create a new one with request_secret.'
		);
	}

	const deadline = now() + Math.min(Math.max(args.waitSeconds ?? 0, 0), MAX_WAIT_SECONDS) * 1000;
	let remote: RemoteRequest;
	for (;;) {
		remote = await deps.api.getRequest(args.receiptId).catch(explainApiError);
		if (remote.response || remote.status === 'expired' || now() >= deadline) break;
		await sleep(POLL_INTERVAL_MS);
	}

	if (!remote.response) {
		if (remote.status === 'expired') {
			deps.pending.delete(args.receiptId);
			return result({ receiptId: args.receiptId, status: 'expired' });
		}
		return result({
			receiptId: args.receiptId,
			status: 'pending',
			next: 'Not answered yet. Call receive_secret again (optionally with waitSeconds) once the person says they have submitted it.'
		});
	}

	let plaintext: string;
	try {
		plaintext = await openResponse(pending.privateKey, remote.response);
	} catch {
		throw new ToolError('The answer could not be decrypted. Ask for the secret again.');
	}

	try {
		await writeDestination(deps.root, pending.saveTo, plaintext);
	} catch (e) {
		// The key stays in memory, so the user can fix the destination and call again.
		throw new ToolError(
			`The answer arrived but could not be written: ${e instanceof Error ? e.message : 'unknown error'}`
		);
	}

	// Stored: the server copy of the ciphertext and our key are no longer needed.
	deps.pending.delete(args.receiptId);
	await deps.api.deleteRequest(args.receiptId).catch(() => undefined);

	return result(
		{
			receiptId: args.receiptId,
			status: 'stored',
			savedTo: describeDestination(pending.saveTo),
			note: `Tell the user the secret was saved to ${describeDestination(pending.saveTo)} without being shown to you. Do not read it back into the conversation; reference it from code or config instead.`
		},
		[plaintext, plaintext.trim()]
	);
};

// --- share_secret ---

// The confirmation names the file really read: `public/../.env` must read ".env".
const shownPath = (root: string, path: string) => relative(root, path);

const readSource = async (root: string, source: Source) => {
	switch (source.type) {
		case 'env': {
			const path = await resolveInRoot(root, source.path);
			const value = await readEnvVar(path, source.key);
			if (value === null || value === '') {
				throw new ToolError(`${source.key} is not set in ${source.path}.`);
			}
			return { value, label: `${source.key} from ${shownPath(root, path)}` };
		}
		case 'file': {
			const path = await resolveInRoot(root, source.path);
			const value = await readSourceFile(path);
			if (!value) throw new ToolError(`${source.path} is empty.`);
			return { value, label: shownPath(root, path) };
		}
		case 'generate': {
			const length = source.length ?? 32;
			if (!Number.isInteger(length) || length < 12 || length > 128) {
				throw new ToolError('Generated secrets are 12 to 128 characters long.');
			}
			return { value: generatePassword(length), label: `a new ${length}-character password` };
		}
	}
};

export const shareSecret = async (
	deps: ToolDeps,
	args: { source: Source; expiresIn?: Expiry; publicNote?: string },
	confirmation: Confirmation
): Promise<ToolOutcome> => {
	const expiry = args.expiresIn ?? '1d';
	const { value, label } = await readSource(deps.root, args.source);
	const saveTo = args.source.type === 'generate' ? args.source.saveTo : undefined;
	if (saveTo) await prepareDestination(deps.root, saveTo);

	// The exfiltration path an injected agent would use is "read a local secret, make a
	// link". So a person approves exactly what leaves the machine before anything does.
	if (confirmation.supported && confirmation.answer === undefined) {
		return {
			kind: 'confirm',
			message: `Share ${label} as a one-time scrt.link (expires in ${expiry})${saveTo ? `, and save it to ${describeDestination(saveTo)}` : ''}? The link is copied to your clipboard and is not returned to the AI agent.`
		};
	}
	if (confirmation.answer === false) {
		return result({ status: 'cancelled', reason: 'The user declined.' });
	}
	if (!confirmation.supported && confirmation.required) {
		throw new ToolError(
			'Sharing needs your confirmation, but this MCP client cannot ask for it (no elicitation support). Use the scrt.link website or CLI instead.'
		);
	}

	if (saveTo) await writeDestination(deps.root, saveTo, value);

	const sealed = await sealSecret(value, {
		host: deps.host,
		expiresIn: EXPIRY[expiry],
		publicNote: args.publicNote?.trim() || undefined
	});
	const created = await deps.api.createSecret(sealed.body).catch(explainApiError);

	try {
		await deps.clipboard(sealed.link);
	} catch {
		// Without a clipboard the link would be lost; destroy the secret rather than leave
		// an unreachable copy, and never fall back to returning the link.
		await deps.api.destroySecret(created.receiptId).catch(() => undefined);
		throw new ToolError(
			'No clipboard is available on this machine, so the link could not be delivered. Nothing was shared.'
		);
	}

	return result(
		{
			receiptId: created.receiptId,
			status: 'shared',
			expiresAt: created.expiresAt,
			shared: label,
			...(saveTo ? { savedTo: describeDestination(saveTo) } : {}),
			delivered: 'clipboard',
			next: 'Tell the user the one-time link is on their clipboard, ready to paste to the recipient. It works once. You cannot see the link; do not try to read the clipboard.'
		},
		[value, sealed.link, sealed.masterKey]
	);
};

// --- list / delete ---

export const listSecrets = async (deps: ToolDeps): Promise<ToolOutcome> => {
	const [secrets, requests] = await Promise.all([
		deps.api.listSecrets().catch(explainApiError),
		deps.api.listRequests().catch(explainApiError)
	]);
	return result({
		secrets: secrets.secrets.map(({ receiptId, status, expiresAt }) => ({
			receiptId,
			status,
			expiresAt
		})),
		requests: requests.requests.map(({ receiptId, status, expiresAt }) => ({
			receiptId,
			status,
			expiresAt,
			receivableHere: deps.pending.has(receiptId)
		}))
	});
};

export const deleteSecret = async (
	deps: ToolDeps,
	args: { receiptId: string }
): Promise<ToolOutcome> => {
	await deps.api.destroySecret(args.receiptId).catch(explainApiError);
	return result({ receiptId: args.receiptId, status: 'destroyed' });
};

export const cancelRequest = async (
	deps: ToolDeps,
	args: { receiptId: string }
): Promise<ToolOutcome> => {
	await deps.api.deleteRequest(args.receiptId).catch(explainApiError);
	deps.pending.delete(args.receiptId);
	return result({ receiptId: args.receiptId, status: 'deleted' });
};
