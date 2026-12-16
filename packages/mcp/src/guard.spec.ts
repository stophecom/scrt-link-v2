import { describe, expect, test } from 'vitest';

import { assertNoLeak, LeakError, sanitizeExternalText } from './guard';

describe('assertNoLeak', () => {
	test('passes results without tainted values', () => {
		expect(() => assertNoLeak({ status: 'stored' }, ['correct-horse-battery'])).not.toThrow();
	});

	test('catches a tainted value anywhere in the result', () => {
		expect(() =>
			assertNoLeak({ nested: { list: ['x', 'key=correct-horse-battery'] } }, [
				'correct-horse-battery'
			])
		).toThrow(LeakError);
	});

	test('catches values that JSON escapes (quotes, newlines)', () => {
		const secret = 'line one\nline "two"';
		expect(() => assertNoLeak({ text: secret }, [secret])).toThrow(LeakError);
	});

	test('ignores very short values that would match ordinary words', () => {
		expect(() => assertNoLeak({ path: '.env' }, ['env'])).not.toThrow();
	});
});

describe('sanitizeExternalText', () => {
	test('removes control and bidi characters and caps the length', () => {
		expect(sanitizeExternalText('ok\u0007‮evil\nnext')).toBe('ok evil next');
		expect(sanitizeExternalText('x'.repeat(500))).toHaveLength(200);
	});
});
