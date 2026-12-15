import { describe, expect, test } from 'vitest';

import { errorMessage } from './admin-monitoring';

describe('errorMessage', () => {
	test('redacts credentials that providers echo back', () => {
		expect(errorMessage(new Error('Invalid API Key provided: sk_test_*ummy'))).toBe(
			'Invalid API Key provided: [redacted]'
		);
		expect(errorMessage('Key xkeysib-abc123 is not valid')).toBe('Key [redacted] is not valid');
		expect(errorMessage(new Error('got Bearer abc.def for whsec_live_123'))).toBe(
			'got [redacted] for [redacted]'
		);
	});

	test('keeps other messages, cut to 160 characters', () => {
		expect(errorMessage(new Error('connect ECONNREFUSED'))).toBe('connect ECONNREFUSED');
		expect(errorMessage('x'.repeat(300))).toHaveLength(160);
	});
});
