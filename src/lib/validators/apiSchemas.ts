// Zod schemas for public REST API request bodies that have no form counterpart
// (server only). Shared by the route handlers and the OpenAPI spec
// (#lib/server/openapi), so the documented schema is the one that is enforced.

import { z } from 'zod';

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
