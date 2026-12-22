import { describe, expect, test } from 'vitest';

import { invoke } from '#test/integration/event.ts';
import { createUser, sessionUser } from '#test/integration/factories.ts';

import { POST } from './+server';

describe('POST /api/v1/files', () => {
	test('accepts images under 1 KB, such as a simple SVG logo', async () => {
		const user = await createUser();
		const response = await invoke(POST, {
			url: 'http://localhost/api/v1/files?type=image%2Fsvg%2Bxml',
			locals: { user: sessionUser(user) }
		});
		const { fields } = await response.json();

		// S3 enforces the limits in the signed policy, so that is what we check.
		const policy = JSON.parse(Buffer.from(fields.Policy, 'base64').toString());
		expect(policy.conditions).toContainEqual(['content-length-range', 1, 10 * 1024 * 1024]);
	});
});
