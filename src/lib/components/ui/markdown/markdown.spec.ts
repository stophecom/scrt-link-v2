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

	// Link and image destinations become live `href`/`src` attributes, so only
	// http, https, mailto and relative URLs may survive.
	const UNSAFE_URLS = [
		'javascript:alert(1)',
		'JavaScript:alert(1)',
		'javascript&#58;alert(1)',
		'java&#9;script:alert(1)',
		'&#x20;javascript:alert(1)',
		'vbscript:msgbox(1)',
		'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg=='
	];

	describe.each([
		{ name: 'plain', options: {} },
		{ name: 'format', options: { format: true } },
		{ name: 'formatCode', options: { format: true, formatCode: true } }
	])('unsafe URLs ($name)', ({ options }) => {
		test.each(UNSAFE_URLS)('are removed from links: %s', (url) => {
			const body = renderBody({ markdown: `[click](${url})`, ...options });

			expect(body).toContain('click');
			expect(body).not.toMatch(/\bhref=/i);
		});

		test.each(UNSAFE_URLS)('are removed from images: %s', (url) => {
			const body = renderBody({ markdown: `![pic](${url})`, ...options });

			expect(body).not.toMatch(/\bsrc=/i);
		});

		test('are removed from autolinks', () => {
			const body = renderBody({ markdown: '<javascript:alert(1)>', ...options });

			expect(body).not.toMatch(/\bhref=/i);
		});

		test('are removed from reference links', () => {
			const body = renderBody({ markdown: '[click][x]\n\n[x]: javascript:alert(1)', ...options });

			expect(body).not.toMatch(/\bhref=/i);
		});
	});

	test.each([
		['https://scrt.link/faq', 'https://scrt.link/faq'],
		['http://example.com', 'http://example.com'],
		['mailto:contact@scrt.link', 'mailto:contact@scrt.link'],
		['/pricing', '/pricing'],
		['#security', '#security'],
		['faq?q=a:b', 'faq?q=a:b']
	])('keeps safe URL %s', (url, expected) => {
		const body = renderBody({ markdown: `[link](${url})` });

		expect(body).toContain(`href="${expected}"`);
	});

	test('keeps safe image sources', () => {
		const body = renderBody({ markdown: '![logo](https://scrt.link/logo.png)' });

		expect(body).toContain('src="https://scrt.link/logo.png"');
	});
});
