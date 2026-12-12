import { AxiosError, AxiosHeaders, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
	exponentialDelay,
	isNetworkOrIdempotentRequestError,
	retryAfterMs,
	withRetry
} from './http-retry';

const config = (method: string): InternalAxiosRequestConfig => ({
	method,
	headers: new AxiosHeaders()
});

const networkError = (method = 'post', code: string = AxiosError.ERR_NETWORK) =>
	new AxiosError('Network Error', code, config(method));

const httpError = (method: string, status: number, headers: Record<string, string> = {}) =>
	new AxiosError(
		`Request failed with status code ${status}`,
		AxiosError.ERR_BAD_RESPONSE,
		config(method),
		null,
		{
			status,
			statusText: '',
			headers,
			config: config(method),
			data: null
		}
	);

describe('isNetworkOrIdempotentRequestError', () => {
	it('retries network errors for every method, POST included', () => {
		expect(isNetworkOrIdempotentRequestError(networkError('post'))).toBe(true);
		expect(isNetworkOrIdempotentRequestError(networkError('get'))).toBe(true);
	});

	it('never retries cancelled or timed-out requests', () => {
		expect(isNetworkOrIdempotentRequestError(networkError('get', AxiosError.ERR_CANCELED))).toBe(
			false
		);
		expect(isNetworkOrIdempotentRequestError(networkError('get', AxiosError.ECONNABORTED))).toBe(
			false
		);
	});

	it('never resends a POST after a DNS or certificate failure', () => {
		expect(isNetworkOrIdempotentRequestError(networkError('post', 'ENOTFOUND'))).toBe(false);
		expect(isNetworkOrIdempotentRequestError(networkError('post', 'CERT_HAS_EXPIRED'))).toBe(false);
	});

	it('retries an idempotent request that got no response, as axios-retry did', () => {
		expect(isNetworkOrIdempotentRequestError(networkError('get', 'ENOTFOUND'))).toBe(true);
	});

	it.each([429, 500, 502, 503, 599])('retries %i on idempotent methods', (status) => {
		for (const method of ['get', 'head', 'options', 'put', 'delete']) {
			expect(isNetworkOrIdempotentRequestError(httpError(method, status))).toBe(true);
		}
	});

	it.each([429, 500, 503])('does not resend a POST or PATCH that got %i', (status) => {
		expect(isNetworkOrIdempotentRequestError(httpError('post', status))).toBe(false);
		expect(isNetworkOrIdempotentRequestError(httpError('patch', status))).toBe(false);
	});

	it.each([400, 403, 404, 409])('does not retry client error %i', (status) => {
		expect(isNetworkOrIdempotentRequestError(httpError('get', status))).toBe(false);
	});

	it('ignores errors that are not from axios', () => {
		expect(isNetworkOrIdempotentRequestError(new Error('boom'))).toBe(false);
		expect(isNetworkOrIdempotentRequestError(new TypeError('Failed to fetch'))).toBe(false);
	});
});

describe('retryAfterMs', () => {
	it('reads seconds', () => {
		expect(retryAfterMs(httpError('get', 429, { 'retry-after': '3' }))).toBe(3000);
	});

	it('reads an HTTP date', () => {
		const now = Date.parse('2026-01-01T00:00:00Z');
		const header = new Date(now + 5000).toUTCString();
		expect(retryAfterMs(httpError('get', 503, { 'retry-after': header }), now)).toBe(5000);
	});

	it('is 0 without a header, for a past date or for garbage', () => {
		expect(retryAfterMs(httpError('get', 503))).toBe(0);
		expect(retryAfterMs(networkError())).toBe(0);
		expect(retryAfterMs(httpError('get', 503, { 'retry-after': 'soon' }))).toBe(0);
		expect(
			retryAfterMs(httpError('get', 503, { 'retry-after': 'Wed, 21 Oct 2015 07:28:00 GMT' }))
		).toBe(0);
	});
});

describe('exponentialDelay', () => {
	it('doubles from 200 ms with no jitter', () => {
		const delays = [1, 2, 3, 4, 5].map((n) => exponentialDelay(n, undefined, 100, () => 0));
		expect(delays).toEqual([200, 400, 800, 1600, 3200]);
	});

	it('adds at most 20% jitter', () => {
		expect(exponentialDelay(1, undefined, 100, () => 0.999)).toBeCloseTo(239.96);
	});

	it('waits for Retry-After when it is longer', () => {
		const error = httpError('get', 429, { 'retry-after': '2' });
		expect(exponentialDelay(1, error, 100, () => 0)).toBe(2000);
	});
});

describe('withRetry', () => {
	beforeEach(() => {
		vi.useFakeTimers();
		vi.spyOn(Math, 'random').mockReturnValue(0);
	});

	afterEach(() => {
		vi.useRealTimers();
		vi.restoreAllMocks();
	});

	it('returns the first success without waiting', async () => {
		const request = vi.fn().mockResolvedValue('ok');
		await expect(withRetry(request, { retries: 5 })).resolves.toBe('ok');
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('retries network errors with exponential backoff', async () => {
		const request = vi
			.fn()
			.mockRejectedValueOnce(networkError())
			.mockRejectedValueOnce(networkError())
			.mockResolvedValue('ok');

		const result = withRetry(request, { retries: 5 });
		await vi.advanceTimersByTimeAsync(0);
		expect(request).toHaveBeenCalledTimes(1);

		await vi.advanceTimersByTimeAsync(199);
		expect(request).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(request).toHaveBeenCalledTimes(2);

		await vi.advanceTimersByTimeAsync(399);
		expect(request).toHaveBeenCalledTimes(2);
		await vi.advanceTimersByTimeAsync(1);
		expect(request).toHaveBeenCalledTimes(3);

		await expect(result).resolves.toBe('ok');
	});

	it('gives up after 5 retries (6 requests) with the last error', async () => {
		const errors = [...Array(6).keys()].map(() => networkError());
		const request = vi.fn();
		errors.forEach((error) => request.mockRejectedValueOnce(error));

		const result = withRetry(request, { retries: 5 });
		const settled = expect(result).rejects.toBe(errors[5]);
		// 200 + 400 + 800 + 1600 + 3200
		await vi.advanceTimersByTimeAsync(6200);
		await settled;
		expect(request).toHaveBeenCalledTimes(6);
	});

	it('does not resend a POST that got a 503', async () => {
		const error = httpError('post', 503);
		const request = vi.fn().mockRejectedValue(error);
		await expect(withRetry(request, { retries: 5 })).rejects.toBe(error);
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('honours Retry-After on an idempotent 429', async () => {
		const request = vi
			.fn()
			.mockRejectedValueOnce(httpError('get', 429, { 'retry-after': '1' }))
			.mockResolvedValue('ok');

		const result = withRetry(request, { retries: 5 });
		await vi.advanceTimersByTimeAsync(999);
		expect(request).toHaveBeenCalledTimes(1);
		await vi.advanceTimersByTimeAsync(1);
		await expect(result).resolves.toBe('ok');
		expect(request).toHaveBeenCalledTimes(2);
	});

	it('stops waiting and does not retry once aborted', async () => {
		const controller = new AbortController();
		const request = vi.fn().mockRejectedValue(networkError());

		const result = withRetry(request, { retries: 5, signal: controller.signal });
		const settled = expect(result).rejects.toMatchObject({ name: 'AbortError' });
		await vi.advanceTimersByTimeAsync(100);
		controller.abort();
		await settled;

		await vi.advanceTimersByTimeAsync(10_000);
		expect(request).toHaveBeenCalledTimes(1);
	});

	it('does not retry when the request failed because it was aborted', async () => {
		const controller = new AbortController();
		controller.abort();
		const error = networkError('post');
		const request = vi.fn().mockRejectedValue(error);

		await expect(withRetry(request, { retries: 5, signal: controller.signal })).rejects.toBe(error);
		expect(request).toHaveBeenCalledTimes(1);
	});
});
