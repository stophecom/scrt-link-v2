import { compile } from 'mdsvex';
import { describe, expect, it } from 'vitest';

import { remarkDocs } from './remark-docs';

const render = async (markdown: string) => {
	const result = await compile(`---\ntitle: Test\n---\n\n${markdown}`, {
		extensions: ['.svx'],
		smartypants: false,
		remarkPlugins: [remarkDocs],
		highlight: { highlighter: (code: string) => code }
	});
	return result?.code ?? '';
};

describe('remarkDocs', () => {
	it('groups consecutive tabbed fences into one block', async () => {
		const code = await render(
			'```bash tab="cURL"\ncurl https://scrt.link\n```\n\n```js tab="Node.js"\nconst a = { b: 1 };\n```\n'
		);
		expect(code.match(/class="docs-code"/g)).toHaveLength(1);
		expect(code).toContain('role="radiogroup"');
		expect(code).toContain('<span>cURL</span>');
		expect(code).toContain('<span>Node.js</span>');
		// Braces must not reach the Svelte template as expressions.
		expect(code).toContain('&#123;');
		expect(code).not.toMatch(/\{ b: 1 \}/);
	});

	it('titles a single fence by its language', async () => {
		const code = await render('```json\n{"a": 1}\n```\n');
		expect(code).toContain('<span class="docs-code-title">JSON</span>');
	});

	it('turns GitHub-style alerts into callouts', async () => {
		const code = await render('> [!WARNING]\n> Keep the key out of logs.\n');
		expect(code).toContain('class="docs-callout"');
		expect(code).toContain('data-variant="warning"');
		expect(code).toContain('Keep the key out of logs.');
		expect(code).not.toContain('[!WARNING]');
		expect(code).not.toContain('!WARNING');
	});

	it('anchors h2 and h3 and lists them in the metadata', async () => {
		const code = await render('## Create a `secret`\n\n### Step two\n\n## Create a `secret`\n');
		expect(code).toContain('id="create-a-secret"');
		expect(code).toContain('id="create-a-secret-2"');
		expect(code).toContain(
			'"headings":[{"depth":2,"text":"Create a secret","id":"create-a-secret"}'
		);
	});

	it('escapes braces in prose', async () => {
		const code = await render('Call `/secrets/{receiptId}` or {receiptId}.\n');
		expect(code).not.toMatch(/[^#]\{receiptId\}/);
	});
});
