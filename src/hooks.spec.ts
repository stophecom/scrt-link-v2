import { createRequire } from 'node:module';

import type { Reroute } from '@sveltejs/kit/hooks';
import Stripe from 'stripe';
import { describe, expect, it } from 'vitest';

import { reroute, transport } from './hooks';

// SvelteKit serializes `load` data with devalue, passing the `transport` hook's
// encoders as reducers. Use the copy SvelteKit itself depends on.
const fromKit = createRequire(createRequire(import.meta.url).resolve('@sveltejs/kit/package.json'));
// Not a direct dependency, so typed here: just the two functions used below.
const devalue: {
	stringify: (value: unknown, reducers?: Record<string, (value: unknown) => unknown>) => string;
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	parse: (serialized: string, revivers?: Record<string, (value: any) => unknown>) => any;
} = await import(fromKit.resolve('devalue'));

const reducers = Object.fromEntries(
	Object.entries(transport).map(([key, { encode }]) => [key, encode])
);
const revivers = Object.fromEntries(
	Object.entries(transport).map(([key, { decode }]) => [key, decode])
);

// A Stripe Price as the SDK returns it since v21: `*_decimal` fields are Decimals.
const price = {
	id: 'price_1',
	unit_amount: 150,
	unit_amount_decimal: Stripe.Decimal.from('150'),
	currency_options: { eur: { unit_amount: 150, unit_amount_decimal: Stripe.Decimal.from('150') } }
};

describe('transport', () => {
	it("can't serialize Stripe objects without it", () => {
		expect(() => devalue.stringify({ price })).toThrow(/non-POJO/);
	});

	it('sends Stripe Decimals to the browser as strings', () => {
		const data = devalue.parse(devalue.stringify({ price }, reducers), revivers);
		expect(data.price.unit_amount_decimal).toBe('150');
		expect(data.price.currency_options.eur.unit_amount_decimal).toBe('150');
		expect(data.price.unit_amount).toBe(150);
	});
});

describe('reroute', () => {
	const rerouted = (url: string) => reroute({ url: new URL(url), fetch } as Parameters<Reroute>[0]);

	it('serves white-label domains from /white-label/<domain>', () => {
		expect(rerouted('https://secrets.acme.test/de/login')).toBe(
			'/white-label/secrets.acme.test/login'
		);
	});

	it.each([
		'/api/mcp',
		'/oauth/authorize',
		'/oauth/token',
		'/oauth/register',
		'/.well-known/oauth-authorization-server',
		'/.well-known/oauth-protected-resource/api/mcp'
	])('keeps %s, which the hosted MCP discovery needs, on white-label domains', (path) => {
		expect(rerouted(`https://secrets.acme.test${path}`)).toBe(path);
	});
});
