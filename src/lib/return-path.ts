// Same-origin return paths carried in a query parameter (e.g. /encryption?return=/request),
// so a flow can send the user back where they came from. Runs in browser and server.

// --- Validation ---

const PLACEHOLDER_ORIGIN = 'http://return-path.invalid';

/**
 * Returns `value` as a same-origin path (pathname + search + hash), or null if it could
 * point anywhere else. Rejects absolute URLs, protocol-relative `//host`, and backslash
 * variants (`/\host`), which browsers normalize to `//host`.
 */
export function getSafeReturnPath(value: string | null | undefined): string | null {
	if (!value || !value.startsWith('/') || value.startsWith('//')) return null;
	// Backslashes and control characters are stripped or rewritten by URL parsers,
	// which could turn an innocent-looking path into another host.
	if (value.includes('\\') || [...value].some((c) => c < ' ' || c === '\u007f')) return null;

	try {
		const url = new URL(value, PLACEHOLDER_ORIGIN);
		if (url.origin !== PLACEHOLDER_ORIGIN) return null;
		return `${url.pathname}${url.search}${url.hash}`;
	} catch {
		return null;
	}
}

// --- Links ---

/** Builds `path?return=<returnPath>`, for a page that should send the user back afterwards. */
export function withReturnPath(path: string, returnPath: string): string {
	return `${path}?return=${encodeURIComponent(returnPath)}`;
}
