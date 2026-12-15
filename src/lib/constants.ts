import { VERCEL_URL } from '$app/env/private';
import { PUBLIC_ENV, PUBLIC_PRODUCTION_URL } from '$app/env/public';

export const getBaseUrl = () => {
	switch (PUBLIC_ENV) {
		case 'preview': {
			return `https://${VERCEL_URL}`;
		}
		case 'staging': {
			return `https://dev.scrt.link`;
		}
		case 'production': {
			return `https://${PUBLIC_PRODUCTION_URL}`;
		}
		default: {
			return `https://localhost:5173`;
		}
	}
};

export const FILE_RETENTION_PERIOD_IN_DAYS = 30;
export const MAX_API_KEYS_PER_USER = 5;
export const MAX_API_KEYS_PER_ORGANIZATION = 5;
// Expired API keys stay listed (as expired) this long before the cleanup job deletes them.
export const API_KEY_EXPIRED_RETENTION_IN_DAYS = 30;
export const MAX_ORGANIZATIONS_PER_USER = 1;
