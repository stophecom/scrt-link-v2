import { existsSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { routes } from './guide';
import { getComparison, getComparisons } from './index';

describe('comparisons', () => {
	it('uses each slug once', () => {
		const slugs = getComparisons().map(({ slug }) => slug);
		expect(new Set(slugs).size).toBe(slugs.length);
	});

	it('points every icon at a file in static/', () => {
		for (const { icon } of getComparisons()) {
			if (icon) expect(existsSync(`static${icon}`), icon).toBe(true);
		}
	});

	it('only recommends published comparisons in the guide', () => {
		for (const slug of routes.flatMap((route) => route.slugs)) {
			expect(getComparison(slug), slug).toBeDefined();
		}
	});
});
