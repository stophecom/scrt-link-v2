// Authentication for the public REST API (server only): resolves a bearer API key to
// its owner, plan and scopes, recognizes requests made by AI agents (the scrt.link MCP server)
// and applies the agent policy (organization setting and platform kill switch).

import { and, eq, isNull, or, sql } from 'drizzle-orm';

import {
	type ApiKeyScope,
	apiKeyStatus,
	effectiveApiKeyScopes,
	scopesForKeyOwner
} from '#lib/data/api-keys.ts';
import { TierOptions } from '#lib/data/enums.ts';
import { getUserPlanLimits } from '#lib/data/plans.ts';

import { isAgentAccessDisabledGlobally } from './agent-kill-switch';
import { apiKeyHint, hashApiKey } from './api-keys';
import { db } from './db';
import { apiKey, membership, organization, user } from './db/schema';
import { isMfaRequiredButMissing } from './mfa';
import { getEffectiveTierForUser, getOrganizationById } from './organization';
import { PostgresRateLimiterStore } from './rate-limit-store';

// --- Agent identification ---

/** An API client that identified itself as an AI agent. */
export type AgentClient = {
	/** Version of the scrt.link MCP server, e.g. "0.1.0". */
	version: string;
	/** The MCP host that runs it, as it reports itself (e.g. "claude-code"), if any. */
	name: string | null;
};

const AGENT_CLIENT_HEADER = 'x-scrt-client';
const AGENT_NAME_HEADER = 'x-scrt-agent';

/**
 * Reads the agent headers the MCP server sends (`X-Scrt-Client: mcp/<version>`,
 * `X-Scrt-Agent: <host name>`). Self-declared, so it labels and gates well-behaved
 * clients; it is not authentication. The host name is reduced to a short, plain
 * label because it ends up in audit logs that people read.
 */
export const parseAgentClient = (headers: Headers): AgentClient | null => {
	const client = headers.get(AGENT_CLIENT_HEADER)?.trim() ?? '';
	const match = /^mcp\/([0-9A-Za-z.+-]{1,32})$/i.exec(client);
	if (!match) return null;

	const name = (headers.get(AGENT_NAME_HEADER) ?? '')
		.replace(/[^A-Za-z0-9 ._-]/g, '')
		.trim()
		.slice(0, 40);
	return { version: match[1], name: name || null };
};

/** The `client` an audit event records: "MCP (claude-code)", "MCP" or "API". */
export const describeApiClient = (agent: AgentClient | null) =>
	agent ? (agent.name ? `MCP (${agent.name})` : 'MCP') : 'API';

// --- Agent policy ---

export const AGENT_ACCESS_DISABLED_CODE = 'agent_access_disabled';

/**
 * Whether agents may act for this key. Refused when the operator switched agents off,
 * when an organization key's organization disallows them, or when the key's owner
 * belongs to any organization that disallows them (the strictest membership wins, so
 * a member can't route around a policy with a personal key).
 */
export const isAgentAllowed = async ({
	userId,
	organizationId
}: {
	userId: string | null;
	organizationId: string | null;
}) => {
	if (isAgentAccessDisabledGlobally()) return false;

	if (organizationId) {
		const [org] = await db
			.select({ allowAgentAccess: organization.allowAgentAccess })
			.from(organization)
			.where(eq(organization.id, organizationId));
		if (org && !org.allowAgentAccess) return false;
	}

	if (userId) {
		const [blocking] = await db
			.select({ id: organization.id })
			.from(membership)
			.innerJoin(organization, eq(organization.id, membership.organizationId))
			.where(and(eq(membership.userId, userId), eq(organization.allowAgentAccess, false)))
			.limit(1);
		if (blocking) return false;
	}

	return true;
};

// --- Authentication ---

export type ApiAuth = {
	apiKeyId: string;
	/** Set for organization keys. */
	organizationId: string | null;
	user: { id: string; email: string; subscriptionTier: TierOptions | null } | null;
	scopes: ApiKeyScope[];
	effectiveTier: TierOptions | undefined;
	planLimits: ReturnType<typeof getUserPlanLimits>;
	agent: AgentClient | null;
};

export type ApiAuthResult =
	| { ok: true; auth: ApiAuth }
	| { ok: false; status: number; body: { error: string; code?: string } };

type AuthenticateOptions = {
	/** The scope the endpoint needs. Every endpoint names one. */
	scope: ApiKeyScope;
	/** Status for a missing bearer token. Older endpoints answer 403, newer ones 401. */
	missingTokenStatus?: number;
	/** Let agents through even when the agent policy refuses them (cleanup of what they made). */
	allowBlockedAgent?: boolean;
};

export const API_KEY_EXPIRED_CODE = 'api_key_expired';
export const INSUFFICIENT_SCOPE_CODE = 'insufficient_scope';

// last_used_at is for people deciding which keys to revoke: hourly is precise enough and
// spares a write on every request.
const LAST_USED_RESOLUTION_MS = 60 * 60 * 1000;

/**
 * Resolves the request's bearer API key. Checks, in order: a token is present, the key
 * exists and isn't revoked or expired, it holds the endpoint's scope, its owner meets
 * their organizations' two-factor rule, the plan includes API access, and, for agents,
 * the agent policy.
 */
export const authenticateApiKey = async (
	request: Request,
	{ scope, missingTokenStatus = 401, allowBlockedAgent = false }: AuthenticateOptions
): Promise<ApiAuthResult> => {
	const authorization = request.headers.get('authorization');
	if (!authorization?.startsWith('Bearer ')) {
		return {
			ok: false,
			status: missingTokenStatus,
			body: { error: 'No API bearer token provided.' }
		};
	}

	const token = authorization.slice('Bearer '.length).trim();
	const keyHash = await hashApiKey(token);
	const [row] = await db
		.select({
			apiKeyId: apiKey.id,
			keyHash: apiKey.keyHash,
			organizationId: apiKey.organizationId,
			scopes: apiKey.scopes,
			expiresAt: apiKey.expiresAt,
			lastUsedAt: apiKey.lastUsedAt,
			creatorId: user.id,
			email: user.email,
			subscriptionTier: user.subscriptionTier,
			creatorMembership: membership.userId
		})
		.from(apiKey)
		.leftJoin(user, eq(user.id, apiKey.userId))
		.leftJoin(
			membership,
			and(
				eq(membership.userId, apiKey.userId),
				eq(membership.organizationId, apiKey.organizationId)
			)
		)
		.where(
			and(
				// The plaintext match covers keys a deployment from before hashing created
				// during a rollout; they get their hash below, on first use.
				or(eq(apiKey.keyHash, keyHash), and(isNull(apiKey.keyHash), eq(apiKey.key, token))),
				sql`${apiKey.revoked} IS NOT TRUE`
			)
		)
		.limit(1);

	if (!row) {
		return { ok: false, status: 403, body: { error: 'Invalid API key.' } };
	}

	// An organization key acts for its creator only while they are still a member: once
	// they leave (or are removed), their two-factor and agent rules no longer apply and
	// new secrets aren't attributed to them. The key itself belongs to the organization.
	const userId = row.organizationId && !row.creatorMembership ? null : row.creatorId;

	// A personal key needs its owner. Account deletion removes them; this refuses any left
	// behind. An organization key outlives its creator (`api_key.user_id` is then null).
	if (!userId && !row.organizationId) {
		return { ok: false, status: 403, body: { error: 'Invalid API key.' } };
	}

	if (apiKeyStatus(row.expiresAt) === 'expired') {
		return {
			ok: false,
			status: 403,
			body: { error: 'This API key has expired.', code: API_KEY_EXPIRED_CODE }
		};
	}

	// A scope that keys of this kind can't hold at all (an organization key on a personal
	// endpoint) is left to the endpoint, which refuses the key kind with its own message.
	const scopes = effectiveApiKeyScopes(row);
	if (scopesForKeyOwner(!!row.organizationId).includes(scope) && !scopes.includes(scope)) {
		return {
			ok: false,
			status: 403,
			body: { error: `This API key lacks the "${scope}" scope.`, code: INSUFFICIENT_SCOPE_CODE }
		};
	}

	// A key stops working while its creator is in an organization that requires two-factor
	// authentication and hasn't turned it on (the account itself is locked to setup then).
	if (userId && (await isMfaRequiredButMissing(userId))) {
		return {
			ok: false,
			status: 403,
			body: { error: 'The owner of this API key must turn on two-factor authentication.' }
		};
	}

	// Organization keys derive their limits from the organization's own plan, so the key keeps
	// working as configured even if the member who created it changes plan or leaves the org.
	let effectiveTier: TierOptions | undefined;
	if (row.organizationId) {
		const org = await getOrganizationById({ organizationId: row.organizationId });
		effectiveTier = org?.subscriptionTier ?? undefined;
	} else {
		effectiveTier = userId
			? await getEffectiveTierForUser(userId, row.subscriptionTier ?? TierOptions.CONFIDENTIAL)
			: (row.subscriptionTier ?? undefined);
	}

	const planLimits = getUserPlanLimits(effectiveTier);
	if (!planLimits.apiAccess) {
		return { ok: false, status: 403, body: { error: 'API access requires a premium plan.' } };
	}

	const agent = parseAgentClient(request.headers);
	if (
		agent &&
		!allowBlockedAgent &&
		!(await isAgentAllowed({ userId, organizationId: row.organizationId }))
	) {
		return {
			ok: false,
			status: 403,
			body: {
				error: 'AI agent access is turned off for this account or organization.',
				code: AGENT_ACCESS_DISABLED_CODE
			}
		};
	}

	// Recorded only for requests the key is let through on, so a refused key doesn't look in use.
	const now = Date.now();
	if (!row.keyHash || !row.lastUsedAt || now - row.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
		await db
			.update(apiKey)
			.set({
				lastUsedAt: new Date(now),
				...(row.keyHash ? {} : { keyHash, keyHint: apiKeyHint(token) })
			})
			.where(eq(apiKey.id, row.apiKeyId));
	}

	return {
		ok: true,
		auth: {
			apiKeyId: row.apiKeyId,
			organizationId: row.organizationId,
			user: userId
				? { id: userId, email: row.email ?? '', subscriptionTier: row.subscriptionTier }
				: null,
			scopes,
			effectiveTier,
			planLimits,
			agent
		}
	};
};

// --- Rate limiting per key ---

const store = new PostgresRateLimiterStore();

/**
 * Fixed-window limit per API key and bucket, shared across instances. Keyed on the key
 * rather than the IP, so an agent polling for an answer doesn't exhaust its IP's budget
 * for the website, and a leaked key can't be used for unbounded calls.
 */
export const isApiKeyRateLimited = async (
	apiKeyId: string,
	bucket: string,
	[limit, windowMs]: [number, number]
) => (await store.add(`api:${bucket}:${apiKeyId}`, windowMs)) > limit;
