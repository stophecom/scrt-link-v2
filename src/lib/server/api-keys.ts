// API key issuing and listing (server only). A key is `ak_` + 32 random bytes (URL-safe
// base64); only its SHA-256 hash and a short hint are stored, so the full key is shown
// once, when it is created. Authentication of incoming keys lives in ./api-auth.

import { sha256Hash } from '@scrt-link/core';
import { and, desc, eq, gt, isNull, or, sql } from 'drizzle-orm';

import { generateBase64Token } from '#lib/crypto.ts';
import { type ApiKeyScope, effectiveApiKeyScopes } from '#lib/data/api-keys.ts';

import { db } from './db';
import { apiKey, user } from './db/schema';

// --- Key material ---

const API_KEY_PREFIX = 'ak_';

/** SHA-256 hex of a full API key, as stored in `api_key.key_hash`. */
export const hashApiKey = (token: string) => sha256Hash(token);

/** `ak_…wxyz`: enough to recognize a key, useless to an attacker. */
export const apiKeyHint = (token: string) =>
	`${token.slice(0, API_KEY_PREFIX.length)}…${token.slice(-4)}`;

/** A new random key with its hash and hint. The token itself must never be stored. */
export const generateApiKey = async () => {
	const token = `${API_KEY_PREFIX}${generateBase64Token()}`;
	return { token, keyHash: await hashApiKey(token), keyHint: apiKeyHint(token) };
};

// --- Queries ---

/**
 * Keys that can authenticate, and that count against the per-user and per-organization
 * limits and in stats: not revoked and not expired.
 */
export const isUsableApiKey = () =>
	and(
		sql`${apiKey.revoked} IS NOT TRUE`,
		or(isNull(apiKey.expiresAt), gt(apiKey.expiresAt, sql`now()`))
	);

/** Never the key or its hash: these rows go to the browser. */
const listColumns = {
	id: apiKey.id,
	description: apiKey.description,
	keyHint: apiKey.keyHint,
	scopes: apiKey.scopes,
	organizationId: apiKey.organizationId,
	createdAt: apiKey.createdAt,
	expiresAt: apiKey.expiresAt,
	lastUsedAt: apiKey.lastUsedAt,
	creatorEmail: user.email,
	creatorName: user.name
};

const toListItem = (row: {
	id: string;
	description: string | null;
	keyHint: string | null;
	scopes: string[] | null;
	organizationId: string | null;
	createdAt: Date;
	expiresAt: Date | null;
	lastUsedAt: Date | null;
	creatorEmail: string | null;
	creatorName: string | null;
}) => ({ ...row, scopes: effectiveApiKeyScopes(row) });

export type ApiKeyListItem = ReturnType<typeof toListItem>;

/** A user's personal keys that aren't revoked (expired ones included, to show them). */
export const listPersonalApiKeys = async (userId: string) =>
	(
		await db
			.select(listColumns)
			.from(apiKey)
			.leftJoin(user, eq(user.id, apiKey.userId))
			.where(
				and(
					eq(apiKey.userId, userId),
					isNull(apiKey.organizationId),
					sql`${apiKey.revoked} IS NOT TRUE`
				)
			)
			.orderBy(desc(apiKey.createdAt))
	).map(toListItem);

/** An organization's keys that aren't revoked, whoever created them. */
export const listOrganizationApiKeys = async (organizationId: string) =>
	(
		await db
			.select(listColumns)
			.from(apiKey)
			.leftJoin(user, eq(user.id, apiKey.userId))
			.where(and(eq(apiKey.organizationId, organizationId), sql`${apiKey.revoked} IS NOT TRUE`))
			.orderBy(desc(apiKey.createdAt))
	).map(toListItem);

/** Number of usable personal keys, for MAX_API_KEYS_PER_USER. */
export const countUsablePersonalApiKeys = async (userId: string) => {
	const [row] = await db
		.select({ total: sql<number>`count(*)::int` })
		.from(apiKey)
		.where(and(eq(apiKey.userId, userId), isNull(apiKey.organizationId), isUsableApiKey()));
	return row?.total ?? 0;
};

/** Number of usable organization keys, for MAX_API_KEYS_PER_ORGANIZATION. */
export const countUsableOrganizationApiKeys = async (organizationId: string) => {
	const [row] = await db
		.select({ total: sql<number>`count(*)::int` })
		.from(apiKey)
		.where(and(eq(apiKey.organizationId, organizationId), isUsableApiKey()));
	return row?.total ?? 0;
};

/** Stores a new key and returns it, with the one-time plaintext token. */
export const createApiKey = async ({
	userId,
	organizationId,
	description,
	scopes,
	expiresInDays
}: {
	userId: string;
	organizationId: string | null;
	description: string;
	scopes: ApiKeyScope[];
	/** 0: never expires. */
	expiresInDays: number;
}) => {
	const { token, keyHash, keyHint } = await generateApiKey();
	const expiresAt = expiresInDays > 0 ? new Date(Date.now() + expiresInDays * 86_400_000) : null;

	const [created] = await db
		.insert(apiKey)
		.values({ userId, organizationId, description, keyHash, keyHint, scopes, expiresAt })
		.returning({ id: apiKey.id, description: apiKey.description, expiresAt: apiKey.expiresAt });

	return { ...created, token, keyHint, scopes };
};
