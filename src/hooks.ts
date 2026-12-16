import type { Reroute, Transport } from '@sveltejs/kit/hooks';

import { isOriginalHostname } from '#lib/app-routing.ts';
import { deLocalizeUrl } from '#lib/paraglide/runtime.js';
import { isStripeDecimal } from '#lib/stripe-decimal.ts';

// Pages pass Stripe objects (prices, subscriptions, invoices) from `load` to the
// browser, and their `*_decimal` fields are Decimal instances, which SvelteKit
// can't serialize. They reach the browser as their string form, as the Stripe
// API sends them, though the SDK's types still say Decimal: don't call Decimal
// methods on them in components (nothing in the browser reads them today).
export const transport: Transport = {
	StripeDecimal: {
		encode: (value) => isStripeDecimal(value) && value.toString(),
		decode: (value: string) => value
	}
};

// Routes every host serves as they are: the API, and the OAuth endpoints and discovery
// documents of the hosted MCP server (/api/mcp), which a client finds from the host it
// connected to.
const SHARED_ROUTE = /^\/(api|oauth)(\/|$)|^\/\.well-known\/oauth-/;
const isSharedRoute = (pathname: string) => SHARED_ROUTE.test(pathname);

// We use reroute (rewrite) for
// 1. Localization: A request to '/de/foo' will use route '/foo'
// 2. For handling custom-domain, which we use for white-label sites.
// E.g. If a domain br3f.com is registered with the vercel project, we use route '/white-label/br3f.com'
export const reroute: Reroute = (request) => {
	const { url } = request;

	const originalUrl = url;
	const hostname = originalUrl.hostname;

	if (!hostname) {
		return deLocalizeUrl(request.url).pathname;
	}

	if (isOriginalHostname(hostname) || isSharedRoute(originalUrl.pathname)) {
		return deLocalizeUrl(request.url).pathname;
	}

	// For custom domains (white-label case), we reroute to /white-label/[domain]
	// Note that we have to deLocalize the original path

	originalUrl.pathname = `/white-label/${hostname}${deLocalizeUrl(originalUrl).pathname}`;

	return originalUrl.pathname;
};
