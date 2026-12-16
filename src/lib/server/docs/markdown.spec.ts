import { describe, expect, it } from 'vitest';

import { renderInlineMarkdown, renderMarkdown } from './markdown';

describe('renderInlineMarkdown', () => {
	it('renders code, emphasis and links, escaping HTML', () => {
		expect(renderInlineMarkdown('Use **`ak_…`** for <b> and *this* [guide](/docs/errors).')).toBe(
			'Use <strong><code>ak_…</code></strong> for &lt;b&gt; and <em>this</em> <a href="/docs/errors">guide</a>.'
		);
	});

	it('leaves the content of code spans alone', () => {
		expect(renderInlineMarkdown('`a *b* [c](/d)` and `mcp/<version>`')).toBe(
			'<code>a *b* [c](/d)</code> and <code>mcp/&lt;version&gt;</code>'
		);
	});

	it('marks external links and drops unsafe ones', () => {
		expect(renderInlineMarkdown('[npm](https://www.npmjs.com/a?b=1&c=2)')).toBe(
			'<a href="https://www.npmjs.com/a?b=1&amp;c=2" rel="noopener noreferrer">npm</a>'
		);
		expect(renderInlineMarkdown('[x](javascript:alert(1))')).not.toContain('href');
	});
});

describe('renderMarkdown', () => {
	it('renders paragraphs, headings, lists and tables', () => {
		const html = renderMarkdown(
			[
				'Intro line one',
				'line two.',
				'',
				'### The object',
				'',
				'| Field | Description |',
				'| --- | --- |',
				'| `id` | The id. |',
				'',
				'1. **Created**',
				'2. Viewed',
				'',
				'- `400`: bad',
				'  request'
			].join('\n'),
			{ headingOffset: -1, headingIdPrefix: 'x' }
		);
		expect(html).toBe(
			[
				'<p>Intro line one\nline two.</p>',
				'<h2 id="x-the-object">The object</h2>',
				'<table><thead><tr><th>Field</th><th>Description</th></tr></thead><tbody><tr><td><code>id</code></td><td>The id.</td></tr></tbody></table>',
				'<ol><li><strong>Created</strong></li><li>Viewed</li></ol>',
				'<ul><li><code>400</code>: bad\nrequest</li></ul>'
			].join('\n')
		);
	});

	it('treats a lone pipe line as a paragraph', () => {
		expect(renderMarkdown('| not a table')).toBe('<p>| not a table</p>');
	});

	it('highlights fenced code', () => {
		expect(renderMarkdown('```json\n{"a": 1}\n```')).toMatch(
			/^<pre data-lang="json"><code class="hljs">.*hljs-attr.*<\/code><\/pre>$/
		);
	});
});
