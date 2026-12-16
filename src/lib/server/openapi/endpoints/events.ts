// OpenAPI description of the Events resource (server only): an organization's audit
// log, for SIEM and other security tools to pull. Handler:
// src/routes/api/v1/events/+server.ts; filters: parseAuditFilters and the event shape
// auditEventToJson in #lib/server/audit-log.ts.

import { z } from 'zod';

import { ApiKeyScope } from '#lib/data/api-keys.ts';
import { auditActions, auditCategories } from '#lib/data/audit.ts';
import { auditActorKinds, auditSites } from '#lib/server/audit-log.ts';

import {
	agentHeaderParameters,
	authErrorResponses,
	bearerSecurity,
	curlSample,
	timestamp,
	toJsonSchema
} from '../shared';
import type { Parameter, Resource } from '../types';

// Platform admin actions are never in an organization's log.
const orgAuditActions = auditActions.filter((action) => !action.startsWith('admin.'));

// --- Schemas ---

const eventSchema = z.object({
	id: z.uuid(),
	occurredAt: timestamp(),
	action: z
		.enum(orgAuditActions as [string, ...string[]])
		.describe('What happened: `<category>.<verb>`. New actions may be added; ignore unknown ones.'),
	actor: z.object({
		type: z
			.enum(['user', 'api_key', 'anonymous', 'system'])
			.describe(
				'`user`: a signed-in member. `api_key`: a request with an API key. `anonymous`: someone without an account (e.g. a recipient viewing a secret). `system`: scrt.link itself (expiry, billing).'
			),
		email: z
			.string()
			.nullable()
			.describe("The actor's email at the time of the event, if they have one."),
		apiKeyId: z.uuid().nullable().describe('The API key used, for `api_key` actors.')
	}),
	target: z
		.object({
			type: z.string().describe('E.g. `secret`, `secret_request`, `member`, `api_key`.'),
			id: z.string().nullable().describe('E.g. the receipt id of a secret.'),
			label: z.string().nullable().describe('A readable name, e.g. an email or key name.')
		})
		.nullable()
		.describe('What the action was done to, if anything.'),
	whiteLabelSiteId: z
		.uuid()
		.nullable()
		.describe("The organization's white-label site, or null for the main site (app, API, jobs)."),
	country: z
		.string()
		.nullable()
		.describe('ISO 3166-1 alpha-2 country of the request, from the hosting platform.'),
	client: z
		.string()
		.nullable()
		.describe('Browser and OS family, or `API`, `MCP`, `MCP (<agent>)`. Never the raw user agent.'),
	ipAddress: z
		.string()
		.nullable()
		.describe('Only recorded while the organization has IP logging turned on.'),
	userAgent: z
		.string()
		.nullable()
		.describe('Only recorded while the organization has IP logging turned on.'),
	metadata: z
		.record(z.string(), z.unknown())
		.nullable()
		.describe('Action-specific details, e.g. `{ "from": "…", "to": "…" }` for a plan change.')
});

const listEventsResponseSchema = z.object({
	events: z.array(eventSchema).describe('Newest first.'),
	nextCursor: z
		.string()
		.nullable()
		.describe('Pass as `cursor` to get the next (older) page; null on the last page.')
});

// --- Parameters ---

// The handler ignores invalid filter values instead of refusing them.
const queryParameters: Parameter[] = [
	{
		name: 'since',
		in: 'query',
		description:
			'Only events at or after this time (ISO 8601). Defaults to, and is clamped to, the start of your plan’s retention window.',
		schema: { type: 'string', format: 'date-time' },
		example: '2026-12-01T00:00:00Z'
	},
	{
		name: 'until',
		in: 'query',
		description: 'Only events at or before this time (ISO 8601).',
		schema: { type: 'string', format: 'date-time' }
	},
	{
		name: 'category',
		in: 'query',
		description: 'Only actions of this category (the part before the dot). Ignored with `action`.',
		schema: { type: 'string', enum: [...auditCategories] },
		example: 'secret'
	},
	{
		name: 'action',
		in: 'query',
		description: 'Only this action.',
		schema: { type: 'string', enum: orgAuditActions },
		example: 'secret.viewed'
	},
	{
		name: 'q',
		in: 'query',
		description:
			"Case-insensitive search in the actor's email and the target label (first 100 characters).",
		schema: { type: 'string', maxLength: 100 }
	},
	{
		name: 'actor',
		in: 'query',
		description: `Only events by this actor: an email address, or one of ${auditActorKinds.map((kind) => `\`${kind}\``).join(', ')} for actors without one.`,
		schema: { type: 'string', maxLength: 320 },
		example: 'ada@example.com'
	},
	{
		name: 'site',
		in: 'query',
		description:
			"`main` (the scrt.link app, the API and scheduled jobs) or `white_label` (the organization's white-label site).",
		schema: { type: 'string', enum: [...auditSites] }
	},
	{
		name: 'limit',
		in: 'query',
		description: 'Events per page, 1 to 500.',
		schema: { type: 'integer', minimum: 1, maximum: 500, default: 100 },
		example: 100
	},
	{
		name: 'cursor',
		in: 'query',
		description: 'The `nextCursor` of the previous page. Keep the other parameters the same.',
		schema: { type: 'string' }
	}
];

// --- Resource ---

const TAG = 'Events';

export const events: Resource = {
	slug: 'events',
	tag: {
		name: TAG,
		description: `Events are the entries of an organization's activity (audit) log: who created, viewed or deleted secrets, answered requests, joined, changed settings or used an API key, and when. Pull them into a SIEM or other security tool.

Reading the log through the API needs an **organization API key** with the \`audit:read\` scope, **created by an owner** of the organization, on a plan that includes API access to the log (Top Secret Service). The log never contains secret content: it records actions and their metadata.

### The event object

| Field | Description |
| --- | --- |
| \`id\` | Unique id (UUID). |
| \`occurredAt\` | When it happened (ISO 8601, UTC). |
| \`action\` | \`<category>.<verb>\`, e.g. \`secret.viewed\`, \`member.joined\`. |
| \`actor\` | Who did it: \`type\` (\`user\`, \`api_key\`, \`anonymous\`, \`system\`), \`email\`, \`apiKeyId\`. |
| \`target\` | What it was done to: \`type\`, \`id\`, \`label\`; or \`null\`. |
| \`whiteLabelSiteId\` | The white-label site it happened on, or \`null\` for the main site. |
| \`country\`, \`client\` | Where from and with what (browser family, \`API\`, \`MCP\`). |
| \`ipAddress\`, \`userAgent\` | Only while IP logging is turned on for the organization. |
| \`metadata\` | Action-specific details. |

### Retention

Events are kept for the retention period of the organization's plan (365 days on Top Secret Service) and deleted after that. Expiries of secrets and requests are recorded by a nightly job, so they appear up to a day late.`
	},
	paths: {
		'/events': {
			get: {
				operationId: 'listEvents',
				tags: [TAG],
				summary: 'List events',
				description: `Returns the organization's events, newest first, one page at a time. Without \`since\`, the whole retention window is returned (paged).

To follow the log, store the \`occurredAt\` of the newest event you have and pass it as \`since\` on the next poll (events at exactly that time come again: skip ids you have). Within one poll, follow \`nextCursor\` until it is null.

Responses are not cached (\`Cache-Control: no-store\`).`,
				security: bearerSecurity,
				'x-scope': ApiKeyScope.AUDIT_READ,
				'x-key-types': ['organization'],
				parameters: [...queryParameters, ...agentHeaderParameters],
				responses: {
					'200': {
						description: 'A page of events.',
						content: {
							'application/json': {
								schema: toJsonSchema(listEventsResponseSchema),
								example: {
									events: [
										{
											id: '5b0f6c3e-2f4a-4d1b-9a77-0c1e8d2f6a10',
											occurredAt: '2026-12-16T09:12:44.512Z',
											action: 'secret.viewed',
											actor: { type: 'anonymous', email: null, apiKeyId: null },
											target: { type: 'secret', id: 'D0waygL3', label: null },
											whiteLabelSiteId: 'a3d9e2b1-7c44-4f0e-8b12-6e5f9c0d1a22',
											country: 'CH',
											client: 'Firefox on macOS',
											ipAddress: null,
											userAgent: null,
											metadata: null
										},
										{
											id: '0d7a1f52-8e3b-4c69-b0d4-3f2a9e6c7b81',
											occurredAt: '2026-12-16T09:05:02.118Z',
											action: 'secret.created',
											actor: {
												type: 'api_key',
												email: 'ada@example.com',
												apiKeyId: '9c4e2a10-5b7d-4e3f-a1c8-2d6f0b9e4a57'
											},
											target: { type: 'secret', id: 'D0waygL3', label: null },
											whiteLabelSiteId: 'a3d9e2b1-7c44-4f0e-8b12-6e5f9c0d1a22',
											country: 'DE',
											client: 'API',
											ipAddress: null,
											userAgent: null,
											metadata: {
												secretType: 'text',
												viewLimit: 1,
												expiresAt: '2026-12-17T09:05:02.118Z',
												passwordProtected: false,
												source: 'api'
											}
										}
									],
									nextCursor: 'MjAyNi0xMi0xNlQwOTowNTowMi4xMTgwMDBafDBkN2ExZjUy'
								}
							}
						}
					},
					...authErrorResponses({
						scope: ApiKeyScope.AUDIT_READ,
						extra403: [
							'`An organization API key is required.`: personal keys have no activity log.',
							'`Only API keys created by an organization owner can read the activity log.`: the key was created by an admin, or its creator is no longer an owner.',
							"`Your plan does not include API access to the activity log.`: the organization's plan has no audit log."
						]
					})
				},
				'x-codeSamples': [
					{
						lang: 'curl',
						label: 'curl',
						source: curlSample(
							'GET',
							'/events?since=2026-12-01T00:00:00Z&category=secret&limit=100'
						)
					}
				]
			}
		}
	}
};
