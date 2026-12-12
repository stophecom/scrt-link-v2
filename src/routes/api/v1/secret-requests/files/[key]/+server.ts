import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { db } from '#lib/server/db/index.ts';
import { secretRequest } from '#lib/server/db/schema.ts';
import { getSignedChunkUrl } from '#lib/server/file-chunk-url.ts';

import type { RequestEvent } from './$types';

export const POST = async ({ params, request }: RequestEvent) => {
	// `bucket` and `keyHash` are still sent by clients but ignored: the object is
	// derived from the signed key (see getSignedChunkUrl).
	const { requestIdHash, signature } = await request.json();

	if (typeof requestIdHash !== 'string') {
		error(400, 'Request id missing.');
	}

	const [secretRequestRow] = await db
		.select({ responseFilePublicKey: secretRequest.responseFilePublicKey })
		.from(secretRequest)
		.where(eq(secretRequest.requestIdHash, requestIdHash));

	if (!secretRequestRow) {
		error(400, `No database entry for id ${requestIdHash}.`);
	}

	if (!secretRequestRow.responseFilePublicKey) {
		error(400, `No attachment for this request.`);
	}

	// Verify the chunk belongs to the responder via their signature.
	const url = await getSignedChunkUrl({
		key: params.key,
		signature,
		publicKeyPem: secretRequestRow.responseFilePublicKey
	});
	return json({ url });
};
