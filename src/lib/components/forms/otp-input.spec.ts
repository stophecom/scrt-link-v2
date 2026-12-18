// Server-side render tests for the OtpInput component (Node, svelte/server).
// The browser validates the code against the rendered `pattern`, so the HTML
// must carry the regex as written: a stray `{6}` in Svelte markup renders as `6`.

import { render } from 'svelte/server';
import { describe, expect, test } from 'vitest';

import OtpInput from './otp-input.svelte';

const patternOf = (html: string) => html.match(/pattern="([^"]*)"/)?.[1];

describe('OtpInput', () => {
	test('renders a pattern that accepts exactly six digits', () => {
		const { body } = render(OtpInput, { props: { name: 'code' } });
		const pattern = patternOf(body);

		expect(pattern).toBe('[0-9]{6}');
		// The browser anchors the pattern to the whole value.
		const re = new RegExp(`^(?:${pattern})$`);
		expect(re.test('340636')).toBe(true);
		expect(re.test('12345')).toBe(false);
		expect(re.test('1234567')).toBe(false);
		expect(re.test('12a456')).toBe(false);
	});

	test('sets the attributes for one-time codes and keeps caller props', () => {
		const { body } = render(OtpInput, {
			props: { id: 'mfa-code', name: 'code', class: 'w-32', 'data-testid': 'otp' }
		});

		expect(body).toContain('inputmode="numeric"');
		expect(body).toContain('autocomplete="one-time-code"');
		expect(body).toContain('maxlength="6"');
		expect(body).toContain('required');
		expect(body).toContain('id="mfa-code"');
		expect(body).toContain('data-testid="otp"');
		expect(body).toMatch(/class="[^"]*font-mono[^"]*w-32/);
	});
});
