import { getApiOverviewPage } from '#lib/server/docs/api-reference.ts';

import type { PageServerLoad } from './$types';

// Built from the OpenAPI spec on the server, so the Markdown renderer and highlight.js
// never reach the browser. Not prerendered: the app layout's load needs a request.
export const load: PageServerLoad = () => ({ reference: getApiOverviewPage() });
