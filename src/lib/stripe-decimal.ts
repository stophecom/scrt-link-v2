// Recognizes the Stripe SDK's Decimal values without importing the SDK, so the
// check can run in universal code (src/hooks.ts) and the browser bundle stays
// free of `stripe`.

/** The part of a Stripe `Decimal` the app relies on. */
type StripeDecimalLike = { toString(): string };

/**
 * Whether a value is a Decimal from the Stripe SDK. Since stripe-node v21,
 * `*_decimal` fields (e.g. `Price.unit_amount_decimal`) are Decimal instances,
 * not strings. The class is not exported, so this duck-types it the way the SDK
 * does internally (`toFixed` and `isZero`).
 */
export const isStripeDecimal = (value: unknown): value is StripeDecimalLike =>
	typeof value === 'object' &&
	value !== null &&
	typeof (value as { toFixed?: unknown }).toFixed === 'function' &&
	typeof (value as { isZero?: unknown }).isZero === 'function';
