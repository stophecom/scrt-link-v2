import { render } from 'svelte/server';
import { describe, expect, test, vi } from 'vitest';

const INJECTED = '<meta http-equiv="refresh" content="0;url=https://evil.example">';

vi.mock('$app/state', () => ({
	page: {
		status: 404,
		error: { message: `Could not find ${INJECTED}` },
		url: new URL('http://localhost/')
	}
}));

const { default: ErrorPage } = await import('./+error.svelte');

describe('error page', () => {
	test('renders the error message as text, not HTML', () => {
		const { body } = render(ErrorPage);

		expect(body).not.toContain(INJECTED);
		expect(body).toContain('&lt;meta');
	});
});
