import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';

import { db } from '#lib/server/db/index.ts';
import { secret as secretSchema } from '#lib/server/db/schema.ts';
import { getSignedChunkUrl } from '#lib/server/file-chunk-url.ts';

import type { RequestEvent } from './$types';

export const POST = async ({ params, request }: RequestEvent) => {
	// `bucket` and `keyHash` are still sent by clients but ignored: the object is
	// derived from the signed key (see getSignedChunkUrl).
	const { secretIdHash, signature } = await request.json();

	if (typeof secretIdHash !== 'string') {
		error(400, 'Secret id missing.');
	}

	const [secret] = await db
		.select({ publicKey: secretSchema.publicKey })
		.from(secretSchema)
		.where(eq(secretSchema.secretIdHash, secretIdHash));

	if (!secret) {
		error(400, `No database entry for id ${secretIdHash}.`);
	}

	const url = await getSignedChunkUrl({
		key: params.key,
		signature,
		publicKeyPem: secret.publicKey
	});
	return json({ url });
};
