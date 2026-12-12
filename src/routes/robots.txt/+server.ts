import { getBaseUrl } from '#lib/constants.ts';

import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const baseUrl = getBaseUrl();
	const body = `User-agent: *
Allow: /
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
