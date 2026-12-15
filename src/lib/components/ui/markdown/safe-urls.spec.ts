import { describe, expect, test } from 'vitest';

import { isSafeUrl, rehypeSafeUrls } from './safe-urls';

describe('isSafeUrl', () => {
	test.each([
		'https://scrt.link',
		'HTTPS://scrt.link',
		'http://example.com',
		'mailto:contact@scrt.link',
		'/relative/path',
		'relative/path:with-colon',
		'#fragment',
		'?q=a:b',
		'./file',
		''
	])('allows %j', (url) => {
		expect(isSafeUrl(url)).toBe(true);
	});

	test.each([
		'javascript:alert(1)',
		'JAVASCRIPT:alert(1)',
		' javascript:alert(1)',
		'\u0000javascript:alert(1)',
		'java\tscript:alert(1)',
		'java\nscript:alert(1)',
		'vbscript:msgbox(1)',
		'data:text/html,<script>alert(1)</script>',
		'file:///etc/passwd',
		'tel:+41000000'
	])('rejects %j', (url) => {
		expect(isSafeUrl(url)).toBe(false);
	});
});

describe('rehypeSafeUrls', () => {
	test('removes unsafe URL properties and keeps safe ones, at any depth', () => {
		const tree = {
			type: 'root',
			children: [
				{
					type: 'element',
					properties: {},
					children: [
						{ type: 'element', properties: { href: 'javascript:alert(1)', title: 't' } },
						{ type: 'element', properties: { href: 'https://scrt.link' } },
						{ type: 'element', properties: { src: 'data:image/svg+xml,<svg/>' } },
						{ type: 'text' }
					]
				}
			]
		};

		rehypeSafeUrls()(tree);

		const [unsafeLink, safeLink, image] = tree.children[0].children;
		expect(unsafeLink.properties).toEqual({ title: 't' });
		expect(safeLink.properties).toEqual({ href: 'https://scrt.link' });
		expect(image.properties).toEqual({});
	});
});
