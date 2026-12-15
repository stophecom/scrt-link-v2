// Platform-wide kill switch for AI agents (server only). Set AGENT_ACCESS_DISABLED=true
// to refuse every API request that identifies as an agent (the scrt.link MCP server),
// for all accounts, without touching plain API use. Kept in its own module so tests
// can switch it without changing the environment.

import { AGENT_ACCESS_DISABLED } from '$app/env/private';

/** Whether agent access is switched off for everyone by the operator. */
export const isAgentAccessDisabledGlobally = () =>
	['1', 'true', 'yes'].includes(String(AGENT_ACCESS_DISABLED ?? '').toLowerCase());
