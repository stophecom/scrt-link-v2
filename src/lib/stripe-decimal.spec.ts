import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';

import { isStripeDecimal } from './stripe-decimal';

describe('isStripeDecimal', () => {
	it("recognizes the SDK's Decimal", () => {
		const decimal = Stripe.Decimal.from('12.5');
		expect(isStripeDecimal(decimal)).toBe(true);
		expect(decimal.toString()).toBe('12.5');
	});

	it('leaves other values alone', () => {
		for (const value of ['12.5', 12.5, null, undefined, {}, new Date(), [1]]) {
			expect(isStripeDecimal(value)).toBe(false);
		}
	});
});
