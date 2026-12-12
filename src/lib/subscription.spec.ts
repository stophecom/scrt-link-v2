import type Stripe from 'stripe';
import { describe, expect, it } from 'vitest';

import { getNextRenewal } from './subscription';

const withItemPeriodEnds = (...ends: number[]) =>
	({
		items: { data: ends.map((current_period_end) => ({ current_period_end })) }
	}) as unknown as Pick<Stripe.Subscription, 'items'>;

describe('getNextRenewal', () => {
	it("takes the item's period end", () => {
		expect(getNextRenewal(withItemPeriodEnds(1_800_000_000))).toBe(1_800_000_000);
	});

	it('takes the earliest period end when items renew on different dates', () => {
		expect(getNextRenewal(withItemPeriodEnds(1_900_000_000, 1_800_000_000))).toBe(1_800_000_000);
	});

	it('is null for a subscription without items', () => {
		expect(getNextRenewal(withItemPeriodEnds())).toBeNull();
	});
});
