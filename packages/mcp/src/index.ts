// Entry point of the scrt.link MCP server (stdio, Node 22+). Configuration comes from
// the environment the MCP client launches it with, never from tool arguments:
//
//   SCRT_LINK_API_KEY                   required, a personal API key (Account → API)
//   SCRT_LINK_HOST                      default scrt.link
//   SCRT_LINK_MCP_ROOT                  workspace the tools may read and write; default cwd,
//                                       refused if that is / or the home folder
//   SCRT_LINK_MCP_REQUIRE_CONFIRMATION  "false": allow share_secret in clients that can't ask
//                                       the user (default: refuse there)
//
// A missing API key or an unusable workspace doesn't stop the server: it still lists its
// tools (MCP directories start it with no environment to read them) and every tool call
// returns the problem instead.
//
// stdout carries MCP messages only; diagnostics go to stderr and never include values.

import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';

import { serveStdio } from '@modelcontextprotocol/server/stdio';

import { createApi } from './api';
import { copyToClipboard } from './clipboard';
import { assertSafeRoot } from './fs-safe';
import { createServer } from './server';
import type { PendingRequest } from './tools';

const fail = (message: string): never => {
	console.error(`[scrt-link-mcp] ${message}`);
	process.exit(1);
};

const problems: string[] = [];

const apiKey = process.env.SCRT_LINK_API_KEY?.trim() ?? '';
if (!apiKey) {
	problems.push('SCRT_LINK_API_KEY is not set (create one under Account → API Keys).');
}
const host = (process.env.SCRT_LINK_HOST?.trim() || 'scrt.link').toLowerCase();
if (!/^[a-z0-9.-]+(:\d+)?$/.test(host)) fail('SCRT_LINK_HOST must be a host name, e.g. scrt.link.');

const root = await realpath(process.env.SCRT_LINK_MCP_ROOT || process.cwd()).catch(() => {
	problems.push('SCRT_LINK_MCP_ROOT does not exist.');
	return '';
});
if (root) {
	try {
		assertSafeRoot(root, homedir());
	} catch (e) {
		problems.push((e as Error).message);
	}
}
const requireConfirmation = !['0', 'false', 'no'].includes(
	(process.env.SCRT_LINK_MCP_REQUIRE_CONFIRMATION ?? '').toLowerCase()
);

// Shared by every server instance in this process: a request's private key must outlive
// the single call that created it.
const pending = new Map<string, PendingRequest>();

serveStdio(() =>
	createServer({
		createApi: (agentName) => createApi({ host, apiKey, agentName }),
		root,
		host,
		clipboard: copyToClipboard,
		pending,
		requireConfirmation,
		configError: problems.length ? problems.join(' ') : undefined
	})
);

if (problems.length) {
	console.error(`[scrt-link-mcp] not configured, tools will refuse to run: ${problems.join(' ')}`);
} else {
	console.error(`[scrt-link-mcp] ready (host ${host}, workspace ${root})`);
}
