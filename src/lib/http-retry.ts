// Retry for axios requests. Replaces `axios-retry` (unmaintained), keeping the
// rules it applied with `{ retries: 5, retryDelay: exponentialDelay }`:
// - Network errors (no response) are retried for every method.
// - 429 and 5xx responses are retried only for idempotent methods, so a POST
//   that reached the server is never sent twice.
// - Cancelled and timed-out requests are never retried.
// - Delay before retry n is 2^n × 100 ms plus 0–20% jitter, or the response's
//   Retry-After if that is longer.
//
// Runs wherever axios runs (browser and Node); the upload path that uses it
// runs in the browser.

import { AxiosError, isAxiosError } from 'axios';

// --- Retry conditions ---

// Codes that mean "don't bother": cancelled or timed out on purpose, a host that
// doesn't resolve or can't be reached, or a TLS certificate the client rejected
// (the list `is-retry-allowed` gave axios-retry). Only Node's http adapter
// reports the DNS and TLS codes; in the browser a network error is `ERR_NETWORK`.
const NON_RETRYABLE_CODES = new Set([
	AxiosError.ERR_CANCELED,
	AxiosError.ECONNABORTED,
	'ENOTFOUND',
	'ENETUNREACH',
	'UNABLE_TO_GET_ISSUER_CERT',
	'UNABLE_TO_GET_CRL',
	'UNABLE_TO_DECRYPT_CERT_SIGNATURE',
	'UNABLE_TO_DECRYPT_CRL_SIGNATURE',
	'UNABLE_TO_DECODE_ISSUER_PUBLIC_KEY',
	'CERT_SIGNATURE_FAILURE',
	'CRL_SIGNATURE_FAILURE',
	'CERT_NOT_YET_VALID',
	'CERT_HAS_EXPIRED',
	'CRL_NOT_YET_VALID',
	'CRL_HAS_EXPIRED',
	'ERROR_IN_CERT_NOT_BEFORE_FIELD',
	'ERROR_IN_CERT_NOT_AFTER_FIELD',
	'ERROR_IN_CRL_LAST_UPDATE_FIELD',
	'ERROR_IN_CRL_NEXT_UPDATE_FIELD',
	'OUT_OF_MEM',
	'DEPTH_ZERO_SELF_SIGNED_CERT',
	'SELF_SIGNED_CERT_IN_CHAIN',
	'UNABLE_TO_GET_ISSUER_CERT_LOCALLY',
	'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
	'CERT_CHAIN_TOO_LONG',
	'CERT_REVOKED',
	'INVALID_CA',
	'PATH_LENGTH_EXCEEDED',
	'INVALID_PURPOSE',
	'CERT_UNTRUSTED',
	'CERT_REJECTED',
	'HOSTNAME_MISMATCH'
]);

const IDEMPOTENT_METHODS = new Set(['get', 'head', 'options', 'put', 'delete']);

/** True for a request that failed without any response (connection reset, offline, CORS). */
export const isNetworkError = (error: unknown): boolean =>
	isAxiosError(error) &&
	!error.response &&
	Boolean(error.code) &&
	!NON_RETRYABLE_CODES.has(error.code!);

/**
 * True for a 429, a 5xx or no response at all (DNS failures included, as in
 * axios-retry) on a method that is safe to send twice.
 */
export const isIdempotentRequestError = (error: unknown): boolean => {
	// axios-retry let a cancelled idempotent request through here; retrying
	// something the caller cancelled is never wanted, so it is excluded.
	if (
		!isAxiosError(error) ||
		error.code === AxiosError.ECONNABORTED ||
		error.code === AxiosError.ERR_CANCELED
	) {
		return false;
	}
	const method = error.config?.method?.toLowerCase();
	if (!method || !IDEMPOTENT_METHODS.has(method)) {
		return false;
	}
	const status = error.response?.status;
	return status === undefined || status === 429 || (status >= 500 && status <= 599);
};

/** The default retry condition: network errors on any method, server errors on idempotent ones. */
export const isNetworkOrIdempotentRequestError = (error: unknown): boolean =>
	isNetworkError(error) || isIdempotentRequestError(error);

// --- Delay ---

/**
 * Milliseconds the response's `Retry-After` header asks to wait (seconds or an
 * HTTP date), or 0 when there is none.
 */
export const retryAfterMs = (error: unknown, now = Date.now()): number => {
	const header: unknown = isAxiosError(error)
		? error.response?.headers?.['retry-after']
		: undefined;
	if (typeof header !== 'string' && typeof header !== 'number') {
		return 0;
	}
	const seconds = Number(header);
	if (Number.isFinite(seconds) && seconds > 0) {
		return seconds * 1000;
	}
	const date = new Date(header).valueOf();
	return Number.isNaN(date) ? 0 : Math.max(0, date - now);
};

/**
 * Delay before retry `retryNumber` (1-based): 2^n × `delayFactor` ms, or
 * Retry-After if longer, plus 0–20% jitter so parallel chunk uploads don't
 * retry in lockstep.
 */
export const exponentialDelay = (
	retryNumber: number,
	error?: unknown,
	delayFactor = 100,
	random = Math.random
): number => {
	const delay = Math.max(2 ** retryNumber * delayFactor, retryAfterMs(error));
	return delay + delay * 0.2 * random();
};

// --- Retry loop ---

export type RetryOptions = {
	/** Retries after the first attempt (so up to `retries + 1` requests). */
	retries: number;
	retryCondition?: (error: unknown) => boolean;
	/** Milliseconds to wait before retry `retryNumber` (1-based). */
	retryDelay?: (retryNumber: number, error: unknown) => number;
	/** Aborting stops any pending retry; the request itself should use the same signal. */
	signal?: AbortSignal;
};

const wait = (ms: number, signal?: AbortSignal) =>
	new Promise<void>((resolve, reject) => {
		if (signal?.aborted) {
			reject(signal.reason);
			return;
		}
		const onAbort = () => {
			clearTimeout(timer);
			reject(signal!.reason);
		};
		const timer = setTimeout(() => {
			signal?.removeEventListener('abort', onAbort);
			resolve();
		}, ms);
		signal?.addEventListener('abort', onAbort, { once: true });
	});

/**
 * Call `request` until it resolves, the error doesn't match `retryCondition`,
 * or `retries` retries are used up. Rejects with the last request's error, or
 * with the signal's reason when aborted while waiting.
 */
export const withRetry = async <T>(
	request: () => Promise<T>,
	{
		retries,
		retryCondition = isNetworkOrIdempotentRequestError,
		retryDelay = exponentialDelay,
		signal
	}: RetryOptions
): Promise<T> => {
	for (let retryNumber = 1; ; retryNumber++) {
		try {
			return await request();
		} catch (error) {
			if (retryNumber > retries || signal?.aborted || !retryCondition(error)) {
				throw error;
			}
			await wait(retryDelay(retryNumber, error), signal);
		}
	}
};
