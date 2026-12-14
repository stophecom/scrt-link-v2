import { postSecretResponse } from '#lib/server/form/actions.ts';
import { secretResponseFormValidator } from '#lib/server/form/validators.ts';
import { loadSecretResponsePageData } from '#lib/server/secret-requests.ts';

import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => ({
	form: await secretResponseFormValidator(),
	...(await loadSecretResponsePageData(params.requestIdHash))
});

export const actions: Actions = {
	default: postSecretResponse
};
