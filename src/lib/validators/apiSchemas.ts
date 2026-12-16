// Zod schemas for public REST API requests that have no form counterpart
// (server only). Shared by the route handlers and the OpenAPI spec
// (#lib/server/openapi), so the documented schema is the one that is enforced.

import { z } from 'zod';

import { auditActions, auditCategories } from '#lib/data/audit.ts';
import { auditSites, isAuditCursor } from '#lib/server/audit-log.ts';

// --- Secret requests ---

/**
 * Body of `POST /api/v1/secret-requests`: a text-only request whose RSA private key
 * the client keeps. `expirationOptions` are the lifetimes (ms) the key owner's plan allows.
 */
export const agentSecretRequestSchema = (expirationOptions: number[]) =>
	z
		.object({
			requestIdHash: z.string().regex(/^[0-9a-f]{64}$/), // SHA-256 hex of the request id
			publicKey: z.string().min(100).max(600), // RSA-2048 public JWK
			encryptedNote: z.string().max(10_000).optional(),
			expiresIn: z
				.number()
				.int()
				.refine((value) => expirationOptions.includes(value), {
					message: `Valid options are: ${expirationOptions.join(', ')}`
				})
		})
		// Unknown fields are refused rather than dropped: a wrapped private key or an
		// attachment flag in the body means a client that misunderstands this flow.
		.strict();

// --- Audit events ---

/** Most events `GET /api/v1/events` returns per page; larger limits are lowered to it. */
export const AUDIT_EVENTS_MAX_LIMIT = 500;

/** Actions an organization's log can hold: platform admin actions never are. */
export const orgAuditActions = auditActions.filter((action) => !action.startsWith('admin.'));

const timestampParam = z.union([z.iso.datetime({ offset: true }), z.iso.date()]);

/**
 * Query of `GET /api/v1/events`. Invalid values are refused: ignoring a mistyped filter
 * would silently widen the result, and a bad cursor would restart paging from the top.
 * Parameters it doesn't know are ignored.
 */
export const auditEventsQuerySchema = z.object({
	since: timestampParam.optional(),
	until: timestampParam.optional(),
	category: z.enum(auditCategories).optional(),
	action: z.enum(orgAuditActions as [string, ...string[]]).optional(),
	q: z.string().max(100).optional(),
	actor: z.string().max(320).optional(),
	site: z.enum(auditSites).optional(),
	limit: z.coerce.number().int().min(1).optional(),
	cursor: z.string().refine(isAuditCursor, { message: 'Not a cursor from this API.' }).optional()
});

/** The query parameters as an object for `auditEventsQuerySchema`; empty values count as absent. */
export const queryParamsObject = (params: URLSearchParams) =>
	Object.fromEntries([...params].filter(([, value]) => value !== ''));
