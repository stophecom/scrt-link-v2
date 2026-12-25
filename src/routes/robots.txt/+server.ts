import { getBaseUrl } from '#lib/constants.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const baseUrl = getBaseUrl();
	// The OpenAPI spec is public documentation, linked from /llms.txt. The longer rule wins
	// over `Disallow: /api/`.
	const body = `User-agent: *
Allow: /
Allow: /api/v1/openapi.json
Disallow: /s/
Disallow: /r/
Disallow: /account/
Disallow: /api/
Disallow: /white-label/

Sitemap: ${baseUrl}/sitemap.xml
`;

	return new Response(body, {
		headers: {
			'Content-Type': 'text/plain; charset=utf-8',
			'Cache-Control': 'public, max-age=3600'
		}
	});
};
