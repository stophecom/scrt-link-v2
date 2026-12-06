import { describe, expect, test } from 'vitest';

import { SecretType, TierOptions } from './enums';
import { combineTiers, getUserPlanLimits } from './plans';

const tiers = Object.values(TierOptions);

/** Every capability of `subset` is also granted by `superset`. */
const expectLimitsCover = (superset: TierOptions, subset: TierOptions) => {
	const big = getUserPlanLimits(superset);
	const small = getUserPlanLimits(subset);
	for (const [key, value] of Object.entries(small) as [keyof typeof small, unknown][]) {
		const granted = big[key];
		if (typeof value === 'boolean') {
			if (value) expect(granted, `${superset} lacks ${key} of ${subset}`).toBe(true);
		} else if (typeof value === 'number') {
			expect(granted as number, `${superset} ${key} < ${subset}`).toBeGreaterThanOrEqual(value);
		} else if (Array.isArray(value)) {
			expect(granted, `${superset} ${key} misses options of ${subset}`).toEqual(
				expect.arrayContaining(value)
			);
		}
	}
};

describe('combineTiers', () => {
	test.each(tiers.flatMap((a) => tiers.map((b) => [a, b] as const)))(
		'%s + %s keeps every capability of both',
		(a, b) => {
			const combined = combineTiers(a, b);
			expectLimitsCover(combined, a);
			expectLimitsCover(combined, b);
		}
	);

	test('a Top Secret user administering a Secret Service org keeps API access', () => {
		const combined = combineTiers(TierOptions.TOP_SECRET, TierOptions.SECRET_SERVICE);

		expect(combined).toBe(TierOptions.TOP_SECRET_SERVICE);
		expect(getUserPlanLimits(combined).apiAccess).toBe(true);
	});

	test('is the identity for the free tier', () => {
		for (const tier of tiers) expect(combineTiers(tier, TierOptions.CONFIDENTIAL)).toBe(tier);
	});
});

describe('getUserPlanLimits', () => {
	// Neogram is free: anonymous visitors (no tier) and every plan, the free one included.
	test.each([null, ...tiers])('%s allows Neogram', (tier) => {
		expect(getUserPlanLimits(tier)[SecretType.NEOGRAM]).toBe(true);
	});
});
