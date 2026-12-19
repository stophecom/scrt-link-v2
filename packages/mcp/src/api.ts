// HTTP client for the scrt.link API, as used by the MCP server (Node 22+). Sends the
// agent headers (X-Scrt-Client, X-Scrt-Agent) so the server can label audit events and
// apply the agent policy. Only ciphertext and metadata travel through here.

import { sha256Hash } from '@scrt-link/core';

import { linkOrigin, type SealedSecret } from './crypto';
import { sanitizeExternalText } from './guard';

export const MCP_VERSION = '0.1.2';

export class ApiError extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly code?: string
	) {
		super(message);
	}
}

export type RequestStatus = 'pending' | 'responded' | 'viewed' | 'expired';

export type RemoteRequest = {
	receiptId: string;
	status: RequestStatus;
	createdAt: string;
	expiresAt: string;
	respondedAt: string | null;
	response?: {
		wrappedResponseKey: string;
		encryptedResponseMeta: string | null;
		encryptedResponseContent: string;
	};
};

export type RemoteSecret = {
	receiptId: string;
	status: 'active' | 'viewed' | 'destroyed' | 'expired';
	expiresAt: string;
	retrievedAt: string | null;
};

type ApiOptions = {
	host: string;
	apiKey: string;
	/** The MCP host's name (e.g. "claude-code"), read per call: it's known only after connect. */
	agentName?: () => string | undefined;
	fetch?: typeof fetch;
};

export const createApi = ({ host, apiKey, agentName, fetch: fetchImpl = fetch }: ApiOptions) => {
	const base = `${linkOrigin(host)}/api/v1`;

	const call = async <T>(method: string, path: string, body?: unknown, extra = {}) => {
		const payload = body === undefined ? undefined : JSON.stringify(body);
		// Header values must be Latin-1 without line breaks; keep a plain label.
		const name = agentName?.()
			?.replace(/\s+/g, ' ')
			.replace(/[^A-Za-z0-9 ._-]/g, '')
			.replace(/ +/g, ' ')
			.trim()
			.slice(0, 40);
		const response = await fetchImpl(`${base}${path}`, {
			method,
			headers: {
				Authorization: `Bearer ${apiKey}`,
				'X-Scrt-Client': `mcp/${MCP_VERSION}`,
				...(name ? { 'X-Scrt-Agent': name } : {}),
				...(payload ? { 'Content-Type': 'application/json' } : {}),
				...extra
			},
			body: payload,
			// The API never redirects; following one could send the key elsewhere.
			redirect: 'error'
		});

		let data: Record<string, unknown> = {};
		try {
			data = (await response.json()) as Record<string, unknown>;
		} catch {
			// Non-JSON error pages are reported by status alone.
		}

		if (!response.ok) {
			const message =
				typeof data.error === 'string' ? sanitizeExternalText(data.error) : response.statusText;
			throw new ApiError(
				response.status,
				message || `HTTP ${response.status}`,
				typeof data.code === 'string' ? data.code : undefined
			);
		}
		return data as T;
	};

	return {
		createSecret: async (body: SealedSecret['body']) => {
			const checksum = await sha256Hash(JSON.stringify(body));
			return call<{ receiptId: string; expiresAt: string }>('POST', '/secrets', body, {
				'X-Checksum': checksum
			});
		},
		listSecrets: () => call<{ secrets: RemoteSecret[] }>('GET', '/secrets'),
		destroySecret: (receiptId: string) =>
			call<{ status: string }>('DELETE', `/secrets/${encodeURIComponent(receiptId)}`),

		createRequest: (body: unknown) =>
			call<{ receiptId: string; expiresAt: string }>('POST', '/secret-requests', body),
		getRequest: (receiptId: string) =>
			call<RemoteRequest>('GET', `/secret-requests/${encodeURIComponent(receiptId)}`),
		listRequests: () => call<{ requests: RemoteRequest[] }>('GET', '/secret-requests'),
		deleteRequest: (receiptId: string) =>
			call<{ status: string }>('DELETE', `/secret-requests/${encodeURIComponent(receiptId)}`)
	};
};

export type Api = ReturnType<typeof createApi>;
