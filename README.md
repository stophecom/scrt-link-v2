[![CI](https://github.com/stophecom/scrt-link-v2/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/stophecom/scrt-link-v2/actions/workflows/ci.yml?query=branch%3Amain)
[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/stophecom/scrt-link-v2/badge)](https://scorecard.dev/viewer/?uri=github.com/stophecom/scrt-link-v2)
[![License: MIT](https://img.shields.io/github/license/stophecom/scrt-link-v2)](LICENSE)
[![GitGem](https://gitgem.org/api/badge/github/stophecom/scrt-link-v2.svg)](https://gitgem.org/github/stophecom/scrt-link-v2)

# scrt-link-v2

[scrt.link](https://scrt.link) is a secure secret-sharing platform. Secrets are encrypted on the client before being sent to the server — the server never sees the plaintext. Once a secret has been viewed (or expires), it is permanently deleted.

Version 2 — built with [SvelteKit](https://svelte.dev) and [TypeScript](https://www.typescriptlang.org/).

Live: [scrt.link](https://scrt.link)

## MCP server

[![stophecom/scrt-link-v2 MCP server](https://glama.ai/mcp/servers/stophecom/scrt-link-v2/badges/score.svg)](https://glama.ai/mcp/servers/stophecom/scrt-link-v2)
[![npm](https://img.shields.io/npm/v/@scrt-link/mcp)](https://www.npmjs.com/package/@scrt-link/mcp)

[`@scrt-link/mcp`](packages/mcp) lets AI agents (Claude Code, Cursor, VS Code, Windsurf, …) request and share secrets without the values ever entering the model's context. A person enters the secret in the browser; it is decrypted locally and written to a git-ignored `.env` entry or secret file, and the agent only learns where it was stored.

Tools: `request_secret`, `receive_secret`, `share_secret`, `list_secrets`, `delete_secret`, `cancel_secret_request`.

Requires Node.js 22+ and an API key ([Account → API Keys](https://scrt.link/account/api)). Claude Code:

```bash
claude mcp add scrt-link --env SCRT_LINK_API_KEY=ak_your_key -- npx -y @scrt-link/mcp
```

Other clients:

```json
{
	"mcpServers": {
		"scrt-link": {
			"command": "npx",
			"args": ["-y", "@scrt-link/mcp"],
			"env": { "SCRT_LINK_API_KEY": "ak_your_key" }
		}
	}
}
```

Chat clients like Claude and ChatGPT can use the hosted server at `https://scrt.link/api/mcp` (Streamable HTTP, OAuth sign-in) to create one-time secret links.

Docs and security model: [scrt.link/mcp](https://scrt.link/mcp) · Package README: [packages/mcp](packages/mcp/README.md) · [Glama listing](https://glama.ai/mcp/servers/stophecom/scrt-link-v2) (browse the tools, try it in the MCP Inspector)

## Developing

```bash

# 1. Install dependencies
pnpm install

# 2. Start DB (via Docker)
pnpm run db:start

# 3. Start sveltekit
pnpm run dev

# Run tests (unit and e2e)
pnpm test
```

## Database

Using Drizzle with Postgres.
Runs in Docker locally.

```bash
# You will need to set POSTGRES_URL in your production environment
# Reminder to myself: Using 5433 as port to not have conflict with local Postgres: https://stackoverflow.com/a/76448218

pnpm run db:start  # Start the docker container
pnpm run db:push # Update your database schema

# Local DB with Docker
docker compose up

```

## Building

To create a production version of your app:

```bash
pnpm run build

```

## Cron

We use Vercel Cron to cleanup secrets and files.
See `src/routes/api/v1/cron/+server.ts` for more info.

You can trigger the cron job locally with:

```bash
curl --request POST \
     --url 'http://localhost:5173/api/v1/cron' \
     --header 'Authorization: Bearer CRON_SECRET'

```

## UI / Components

https://www.shadcn-svelte.com/

```bash
# Install component (e.g. form)
pnpm dlx shadcn-svelte@latest add form
```

## Translations / i18n

Translations are done with [Paraglide.js by Inlang](https://inlang.com/m/gerre34r/library-inlang-paraglideJs)

```bash
# See project.inlang/settings.json for configurations
# Edit your messages in messages/en.json
# Consider installing the Sherlock IDE Extension
pnpm machine-translate # Machine translate missing keys

```

### Usage

```ts
import { m } from '#lib/paraglide/messages.js';

// Sherlock IDE Extensions helps managing strings
const someString = m.elegant_muddy_wren_value();
```

## Authentication

Implementation based on [Lucia](https://v2.lucia-auth.com/database-adapters/postgres/)

The following login methods are available:

- Email & Password (with email verification & password reset)
- OAuth with Google

### Google OAuth Client

Redirect URI: `/login/google/callback`

## Subscriptions

We use Stripe as payment provider.

- [Server (Node.js)](https://www.npmjs.com/package/stripe). The browser needs no Stripe.js: it is sent to the Checkout Session's `url`.

```bash
# Stripe CLI
# Test webhooks
stripe login
stripe listen --forward-to https://localhost:5173/api/v1/webhooks

# Trigger event
stripe trigger payment_intent.succeeded

```

## Transactional Emails

- Delivered via [Brevo](https://www.brevo.com/)
- Email templates with [svelte-email-tailwind](https://github.com/steveninety/svelte-email-tailwind)
- Structure:

```bash
📦 Project
├── 📂 src
│ └── 📂 lib
│   └── 📂 emails # Email templates
│
├── 📂 routes
│ └── 📂 admin
│   └── 📂 email-previews # Preview emails (Only works on localhost )
│
└── 📜 vite.config.ts # Tailwind setup
```

## Workflows / E2E Testing

In order to ship with confidence we run a set of tests during and after the deployment.
See `playwright-tests-published.yml` for more info.

### Bypass Vercel Environment Protection

By default Vercel preview builds are protected and therefore can't be accessed by e2e-tests.
Solution:

- https://community.vercel.com/t/github-vercel-playwright-e2e-using-automation-bypass-secret/1093/2
- [Vercel Docs](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation)

## API

The public documentation lives at [scrt.link/docs](https://scrt.link/docs): authentication, the encryption format, guides, the client SDK, CLI and MCP server.

Since all secrets need to be encrypted on the client, the API relies on proper client-side handling. Therefore, API validation is not very strict.

### Developer docs (`/docs`)

- Guides are plain Markdown in `src/lib/docs/guides/<slug>.svx` (frontmatter: `title`, `description`), served at `/docs/<slug>` (`index` is `/docs`). A second mdsvex instance in `vite.config.ts` compiles them with `src/lib/server/docs/remark-docs.ts`: highlighted code blocks (consecutive fences with `tab="Label"` become one tabbed block, `title="Label"` names a single one), `> [!NOTE]`/`[!TIP]`/`[!WARNING]`/`[!DANGER]` callouts and heading anchors.
- The sidebar is `src/lib/data/docs-nav.ts`. Add new guides there and to the sitemap.
- Every guide has a Markdown twin (`/docs/<slug>.md`, behind "Copy as Markdown"); `/llms.txt` and `/llms-full.txt` are generated by `src/lib/server/docs/llms.ts`.
- Docs are English only.

### Authentication

You can get an API key (bearer token) on the account page. (With proper access rights - see plans.)

### Endpoints

> /api/v1/secrets

Used to create secrets programmatically. To interact with the API, use the client-module. (See below)

```bash
# example.http
# IMPORTANT. The following is just for documentation purposes. Use the client-module to interact with the API.

# Post Secret
POST http://scrt.link/api/v1/secrets HTTP/1.1
Content-Type: application/json
Authorization: Bearer {{apiAccessToken}}

{
  "secretIdHash": "480bda04dbf90e580fe1124ff050ad1481509478521dc12242173294d9fec4be",
  "publicKey": "-----BEGIN PUBLIC KEY-----\nMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAEbR5G6VDGfn8kPSE7y8MHY9PaWdgej1zz8nv6mN202pgOzuOzh221LoSFRprLhPqn9ykO+ZmvEMYVZa6+Wfk5GhEZpHl4QtJOGxH8rLhKqbLTJiBsLyXK0xm1u2N/UO1X\n-----END PUBLIC KEY-----",
  "meta": "XYZ", # Encrypted
  "content": "XYZ", # Encrypted
  "publicNote": "Lorem ipsum", # This is saved as plain text.
  "password": "my-secret-password", # Optional. Can be omitted.
  "expiresIn": 3600000 # Time in ms.
}

```

### Client Module

[![npm](https://img.shields.io/npm/v/@scrt-link/client)](https://www.npmjs.com/package/@scrt-link/client)

Usage in Node.js / Browser:

```html
<script type="module">
	import { scrtLink } from 'https://scrt.link/api/v1/client-module';

	// Instantiate client with API key.
	const client = scrtLink('ak_NcOWw69xw7XDjMK6QSYrw4LDlMOKYMK2F8Oqw4hoeMKiwrk5FcOLY1pqwqscdcOQ');

	// Basic usage
	client.createSecret('Some confidential information…').then(console.log);

	// With options
	client
		.createSecret('https://example.com', {
			secretType: 'redirect' // text | redirect | neogram
			password: 'foobar123'
			expiresIn: 86400000,
			publicNote: 'Bitcoin wallet address',
			host: 'br3f.com', // For white-label / business
		})
		.then(console.log);
</script>
```

Example response:

```json
{
	"secretLink": "https://scrt.link/s#gOOei~kEkcYAAX-YJQnGooSXdSJg8MXkzk~2",
	"receiptId": "D0waygL3",
	"expiresIn": 86400000,
	"expiresAt": "2025-04-24T16:15:52.172Z"
}
```

#### Build npm client module

More info in packages/client.

```bash
# Build package
pnpm --filter @scrt-link/client build

# Publish package
cd packages/client
npm login
npm version patch
npm publish --access public
```

### CLI

[![npm](https://img.shields.io/npm/v/@scrt-link/cli)](https://www.npmjs.com/package/@scrt-link/cli)

Install and use the `scrtlink` CLI to create encrypted secrets from the command line.

```bash
# Install globally
npm install -g @scrt-link/cli
```

#### Usage

```bash
# Set your API key once (or pass --api-key per command)
export SCRT_LINK_API_KEY=ak_...

# Basic — prints the secret link to stdout
scrtlink "super-secret-password"

# With options
scrtlink "https://example.com" \
  --type redirect \
  --expires 1h \
  --views 5 \
  --password "unlock123"

# White-label instance
scrtlink "my secret" --host br3f.com
```

Options:

| Flag         | Description                       | Default     |
| ------------ | --------------------------------- | ----------- |
| `--type`     | `text` \| `redirect` \| `neogram` | `text`      |
| `--expires`  | `1h` \| `1d` \| `1w` \| `1m`      | `1w`        |
| `--views`    | View limit 1–1000                 | `1`         |
| `--note`     | Public note shown before reveal   | —           |
| `--password` | Password-protect the secret       | —           |
| `--host`     | Override API host (white-label)   | `scrt.link` |
| `--api-key`  | API key (overrides env var)       | —           |

The command prints the secret link to stdout, making it pipeable:

```bash
scrtlink "my secret" | pbcopy
echo "my secret" | xargs scrtlink
```

#### Build & publish

```bash
# Build
pnpm --filter @scrt-link/cli build

# Publish
cd packages/cli
npm login
npm version patch
npm publish --access public
```

#### Build API provided client module

```bash
# The esm module is built during deployment as part of postbuild and saved in the /static folder.
# If you need to make adjustments, see $lib/client/client-module.ts
# Build the module locally with:
esbuild src/lib/client/client-module.ts --bundle --format=esm --minify --outfile=static/client-module.js

# For vercel:
esbuild src/lib/client/client-module.ts --bundle --format=esm --minify --outfile=.vercel/output/static/client-module.js

# Shortcut
pnpm build-client-module

```

## User image handling

We store images (logo, app icons) for white-label sites on S3 and serve optimized images via [imagx](https://dashboard.imgix.com/).

```bash
# Imgix image CDN
PUBLIC_IMGIX_CDN_URL="scrt-link.imgix.net"
```

## White-label with HTTPS (local)

To test the white-label multi-tenant setup locally you need HTTPS with a custom domain.

1. Install [mkcert](https://github.com/FiloSottile/mkcert) and set up a local CA:

```bash
brew install mkcert
mkcert -install
```

2. Generate certificates for your white-label domain and localhost:

```bash
mkcert wl.scrt.link localhost 127.0.0.1 ::1
```

This creates `wl.scrt.link.pem` and `wl.scrt.link-key.pem` in the current directory.

3. Add the domain to `/etc/hosts`:

```
127.0.0.1 wl.scrt.link
```

4. The `vite.config.ts` automatically picks up the certificates if they exist. No config changes needed — HTTPS is enabled conditionally when `.pem` files are present.

> **Note:** The `.pem` files are gitignored and must be generated per machine.

## Error Handling

We use SvelteKit recommendation: https://svelte.dev/docs/kit/errors
Expected errors are returned with `error(404, 'Some message')` and might be shown to users. For internal errors (mostly unexpected) we use `throw new Error()`.

## Stack

- SvelteKit
- Tailwind CSS
- PostgreSQL (Database)
- Drizzle (ORM)
- Inlang/Paraglide (i18n)
- Brevo (Email)

## Infrastructure

- Website and Postgres on [Vercel](https://vercel.com)
- S3 Object Storage with [flow.swiss](https://flow.swiss)
- Emails with [Brevo](https://www.brevo.com)

## License

Security issues: see [SECURITY.md](SECURITY.md).

[MIT](https://opensource.org/license/mit/) (Code)

[CC BY-NC-ND](https://creativecommons.org/licenses/by-nc-nd/4.0/) (Creatives)
