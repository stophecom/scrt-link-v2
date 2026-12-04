// Creates the e2e test account in a non-production database.
//
// The account is created as a legacy (auth version 1) user with a verified email:
// its password hash is the same scrypt format the app uses. On the first sign-in
// the app migrates it to the zero-knowledge scheme itself and then asks for the
// encryption setup, so sign in once by hand before CI uses it.
//
// Usage (reads POSTGRES_URL, E2E_USER_EMAIL and E2E_USER_PASSWORD from the
// environment, falling back to .env):
//   node scripts/create-e2e-user.mjs
//
// Refuses any database whose name does not contain "test", so it can never
// write to production.

import crypto from 'node:crypto';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';

const postgres = createRequire(import.meta.url)('postgres');

if (existsSync('.env')) process.loadEnvFile('.env');

const { POSTGRES_URL, E2E_USER_EMAIL, E2E_USER_PASSWORD } = process.env;
if (!POSTGRES_URL || !E2E_USER_EMAIL || !E2E_USER_PASSWORD) {
	console.error('POSTGRES_URL, E2E_USER_EMAIL and E2E_USER_PASSWORD must be set.');
	process.exit(1);
}

const database = new URL(POSTGRES_URL).pathname.slice(1);
if (!database.includes('test')) {
	console.error(`Refusing to write to database "${database}": its name must contain "test".`);
	process.exit(1);
}

// Same format as scryptHash() in src/lib/crypto.ts: salt:keylen:hash (hex).
const scryptHash = (password) =>
	new Promise((resolve, reject) => {
		const salt = crypto.randomBytes(16);
		const keyLength = 64;
		crypto.scrypt(password, salt, keyLength, (err, key) =>
			err ? reject(err) : resolve(`${salt.toString('hex')}:${keyLength}:${key.toString('hex')}`)
		);
	});

const sql = postgres(POSTGRES_URL, { max: 1 });

try {
	const [existing] = await sql`select id from "user" where email = ${E2E_USER_EMAIL}`;
	if (existing) {
		console.log(`${E2E_USER_EMAIL} already exists in "${database}"; nothing changed.`);
	} else {
		const passwordHash = await scryptHash(E2E_USER_PASSWORD);
		await sql.begin(async (tx) => {
			const [created] = await tx`
				insert into "user" (email, email_verified, password_hash, auth_version, preferences, updated_at)
				values (${E2E_USER_EMAIL}, true, ${passwordHash}, 1, ${tx.json({ showWelcomeWizard: false })}, now())
				returning id`;
			await tx`insert into user_settings (user_id, email) values (${created.id}, ${E2E_USER_EMAIL})`;
		});
		console.log(`Created ${E2E_USER_EMAIL} in "${database}".`);
		console.log('Next: sign in once in the browser and finish the encryption setup.');
	}
} finally {
	await sql.end();
}
