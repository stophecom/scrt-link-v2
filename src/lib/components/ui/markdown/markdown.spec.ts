// Server-side render tests for the Markdown component (Node, svelte/server).
// The component renders translated strings and organization-provided text
// (e.g. white-label descriptions), so raw HTML in its input must come out as
// escaped text, never as live elements.

import { render } from 'svelte/server';
import { describe, expect, test } from 'vitest';

import Markdown from './markdown.svelte';

const PAYLOADS = [
	'<script>alert(1)</script>',
	'<img src=x onerror="alert(1)">',
	'<iframe src="https://evil.example"></iframe>',
	'<a href="https://evil.example" onclick="alert(1)">click</a>',
	'<meta http-equiv="refresh" content="0;url=https://evil.example">'
];

// Strips Svelte's hydration markers (`<!--[-->` etc.) so assertions see plain HTML.
// Repeats until nothing changes, so a removal can't leave a new `<!--` behind.
const renderBody = (props: { markdown: string; format?: boolean; formatCode?: boolean }) => {
	let body = render(Markdown, { props }).body;
	let previous;
	do {
		previous = body;
		body = body.replace(/<!--[\s\S]*?-->/g, '');
	} while (body !== previous);
	return body;
};

describe('Markdown', () => {
	test('renders markdown as HTML', () => {
		const body = renderBody({ markdown: 'Some **bold** and [a link](https://scrt.link)' });

		expect(body).toContain('<strong>bold</strong>');
		expect(body).toContain('<a href="https://scrt.link">a link</a>');
	});

	test('renders GFM tables', () => {
		const body = renderBody({ markdown: '| a | b |\n| - | - |\n| 1 | 2 |' });

		expect(body).toContain('<table>');
		expect(body).toContain('<td>2</td>');
	});

	describe.each([
		{ name: 'plain', options: {} },
		{ name: 'format', options: { format: true } },
		{ name: 'formatCode', options: { format: true, formatCode: true } }
	])('raw HTML in input ($name)', ({ options }) => {
		test.each(PAYLOADS)('is escaped as text, block: %s', (payload) => {
			const body = renderBody({ markdown: payload, ...options });

			expect(body).not.toMatch(/<(script|img|iframe|meta)\b/i);
			expect(body).not.toMatch(/<a\b[^>]*\bonclick=/i);
			expect(body).toContain('&lt;');
		});

		test.each(PAYLOADS)('is escaped as text, inline: %s', (payload) => {
			const body = renderBody({ markdown: `Hello ${payload} world`, ...options });

			expect(body).not.toMatch(/<(script|img|iframe|meta)\b/i);
			expect(body).not.toMatch(/<a\b[^>]*\bonclick=/i);
			expect(body).toContain('&lt;');
		});
	});
});
