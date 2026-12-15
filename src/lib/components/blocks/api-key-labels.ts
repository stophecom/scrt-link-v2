// Display labels for API key scopes (browser and server: used by the API keys page).

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { m } from '#lib/paraglide/messages.js';

/** A short, translated description of what a scope allows. */
export const apiKeyScopeLabel = (scope: ApiKeyScope) => {
	switch (scope) {
		case ApiKeyScope.SECRETS_READ:
			return m.api_key_scope_secrets_read();
		case ApiKeyScope.SECRETS_WRITE:
			return m.api_key_scope_secrets_write();
		case ApiKeyScope.REQUESTS_READ:
			return m.api_key_scope_requests_read();
		case ApiKeyScope.REQUESTS_WRITE:
			return m.api_key_scope_requests_write();
		case ApiKeyScope.AUDIT_READ:
			return m.api_key_scope_audit_read();
	}
};
