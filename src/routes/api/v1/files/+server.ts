import { createPresignedPost } from '@aws-sdk/s3-presigned-post';
import type { Conditions } from '@aws-sdk/s3-presigned-post/dist-types/types';
import { error, json } from '@sveltejs/kit';

import { s3Client } from '#lib/s3.ts';
import { buildPublicImageKey } from '#lib/server/public-files.ts';
import { PUBLIC_S3_CDN_BUCKET } from '$app/env/public';

import type { RequestEvent } from './$types';

// This endpoint is for storing public files.
// Endpoint for secret files: /secrets/files
export const POST = async ({ url, locals }: RequestEvent) => {
	if (!locals.user) {
		error(405, 'Not allowed. You need to be signed in.');
	}

	const Bucket = PUBLIC_S3_CDN_BUCKET;

	// The server picks the key; any `name` the client sends is ignored. Keys are
	// public (tenant pages reference them), so a caller-chosen key would let any
	// signed-in user overwrite another tenant's logo or icon.
	const type: string | null = url.searchParams.get('type');

	if (!type) {
		return error(400, 'File parameter missing.');
	}

	const key = buildPublicImageKey(locals.user.id, type);

	if (!key) {
		return error(400, 'Unsupported file type.');
	}

	const Conditions: Conditions[] = [
		['starts-with', '$Content-Type', 'image/'],
		{ acl: 'public-read' },
		// Simple SVG logos can be a few hundred bytes, so only empty files are refused.
		['content-length-range', 1, 10 * 1024 * 1024] // max 10MB
	];

	try {
		const post = await createPresignedPost(s3Client, {
			Bucket,
			Fields: {
				acl: 'public-read',
				key,
				'Content-Type': type
			},
			Key: key,
			Expires: 60 * 5, // seconds -> 5minutes
			Conditions
		});

		return json(post);
	} catch (err) {
		console.error(err);
		error(400, 'No able to get a presigned post URL.');
	}
};
