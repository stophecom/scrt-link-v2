# CLAUDE.md - scrt-link-v2

## Project Overview

**scrt.link** is a secure secret-sharing platform. Users create encrypted secrets (text, files) that can be shared via one-time links. The platform supports end-to-end encryption, team workspaces, white-label deployments, Stripe subscriptions, and a public API.

## Tech Stack

- **Framework**: SvelteKit 2 (Svelte 5) with TypeScript strict mode
- **Styling**: Tailwind CSS 4 + shadcn-svelte (bits-ui)
- **Database**: PostgreSQL via Drizzle ORM
- **Forms**: sveltekit-superforms + Zod 4 + formsnap
- **Auth**: Custom session-based (Lucia pattern) + Google OAuth (hand-written PKCE flow, `#lib/server/google-oauth.ts`)
- **i18n**: Paraglide.js (7 locales: en, de, fr, es, pt, ru, zh-CN)
- **Email**: Brevo (@getbrevo/brevo) + vanilla inline-CSS templates
- **Payments**: Stripe subscriptions
- **Storage**: AWS S3 + Imgix CDN
- **Testing**: Vitest (unit/browser) + Playwright (e2e)
- **Package manager**: pnpm (monorepo)
- **Deployment**: Vercel (primary) or Docker

## Monorepo Structure

```
packages/core/     # Shared crypto & key management utilities (@scrt-link/core)
packages/client/   # Public npm client module for API
src/               # Main SvelteKit application
```

## Key Commands

```bash
pnpm run dev            # Dev server (port 5173)
pnpm run db:start       # Start Postgres in Docker (port 5433)
pnpm run db:generate    # Generate a SQL migration from schema.ts changes (commit ./drizzle)
pnpm run db:migrate     # Apply pending migrations (also runs on every Vercel build)
pnpm run db:push        # Sync schema without a migration (throwaway local experiments only)
pnpm run db:studio      # Drizzle Studio (port 4983)
pnpm test:unit          # Vitest unit (Node) + browser (Chromium) tests
pnpm run db:test:start  # Start throwaway test Postgres (port 5434)
pnpm test:integration   # Vitest integration tests (needs db:test:start)
pnpm test:e2e           # Playwright e2e tests
pnpm test:visual        # Visual regression tests (Docker)
pnpm test:visual:update # Rewrite the visual baselines (Docker)
pnpm check              # Svelte type checking
pnpm build              # Production build
```

## Architecture

### Directory Layout

- `src/lib/server/db/schema.ts` - Database schema (Drizzle)
- `src/lib/server/auth.ts` - Session validation & auth logic
- `src/lib/server/form/actions.ts` - All server form action handlers
- `src/lib/validators/formSchemas.ts` - Zod schemas for all forms
- `src/lib/components/ui/` - shadcn-svelte UI components
- `src/lib/components/forms/` - Form components (signin, password, etc.)
- `src/lib/client/key-manager.ts` - In-memory master key store (browser)
- `packages/core/src/key-management.ts` - Crypto functions (PBKDF2, AES-GCM, wrap/unwrap)

### Route Groups

- `(app)/(default)/` - Main app pages with full navbar/layout
- `(app)/(minimal)/` - Auth pages (login, signup, set-password) with minimal layout
- `api/v1/` - REST API endpoints
- `white-label/` - Custom domain routes

### Form Handling Pattern

1. Define Zod schema in `formSchemas.ts` (functions for i18n)
2. Server action in `actions.ts`: validate with `superValidate()`, operate, return `{ form }` or `message()`
3. Client uses `superForm()` with `zod4Client()` validators
4. For async crypto before submit: use `dataType: 'json'` + `onSubmit` with `jsonData()`
5. Set `applyAction: false` when using `dataType: 'json'` (superforms bug with message updates)

### Authentication

- Session tokens (30-day, SHA-256 hashed) stored in `auth-session` cookie
- `event.locals.user` and `event.locals.session` set in `hooks.server.ts`
- Route protection via `-guard.*` files (svelte-guard)
- Email verification with OTP codes

### Zero-Knowledge Encryption

- Password -> PBKDF2 (600k iterations) -> PDK (never stored)
- PDK wraps Master Key (AES-GCM) -> stored encrypted on server
- Recovery Key (32 bytes, Crockford base32) also wraps Master Key
- Master key held in memory only (`key-manager.ts`), cleared on tab close
- Password changes re-wrap MK with new PDK (MK never changes)

### i18n

- Import messages: `import { m } from '#lib/paraglide/messages.js'`
- Usage: `m.message_key()` or `m.message_key({ param: value })`
- Redirects: use `redirectLocalized()` from `#lib/i18n.ts`

### Rate Limiting

- Use `isRateLimited(event)` helper from `#lib/server/rate-limit.ts`
- Automatically skipped in development mode
- Returns `message(form, { status: 'error', ... })` on limit

## Database

Key tables: `user`, `user_encryption_key`, `session`, `organization`, `membership`, `secret`, `api_key`, `white_label_site`

### Migrations

Schema changes ship as SQL migrations in `./drizzle` (drizzle-kit), never via `db:push` against a shared database.

1. Edit `schema.ts`, then `pnpm run db:generate --name <what_changed>`. Renames prompt interactively (rename vs. drop + create): run it in a real terminal. Review the SQL.
2. `pnpm run db:migrate` locally; commit `schema.ts` and `./drizzle` together. CI fails if they disagree.
3. Vercel runs `pnpm build && pnpm db:migrate` (`vercel.json`). It migrates only the `dev` custom environment (push to `dev`, dev.scrt.link) and Production (push to `main`, Neon via the unpooled URL). Feature-branch previews share one Preview database and are skipped: a preview that needs a new column won't fully work until merged to `dev`. A failed migration fails the deployment; all pending migrations run in one transaction.

- The old deployment serves traffic against the new schema until the new one is promoted (and after an instant rollback). Keep migrations backward compatible: add columns nullable or with defaults; for drops/renames of columns the code reads, use expand/contract (add + backfill, ship code, then drop in a later deploy).
- Never edit or delete a migration that has been deployed. Add a new one.
- drizzle applies only migrations newer than the last applied one. If `dev` gained a migration while your branch had one, delete yours and regenerate it on top. `db-migrate` fails if it detects a skipped migration.
- `bin/db-migrate.js` records `0000_baseline` as applied on databases created by `db:push` before migrations existed.

## Testing

Vitest projects are defined in `vite.config.ts` (`test.projects`); tests live next to the code they test, and the file suffix picks the project:

| Suffix               | Project       | Runs                                                                                 |
| -------------------- | ------------- | ------------------------------------------------------------------------------------ |
| `*.spec.ts`          | `unit`        | Node, with the SvelteKit plugin (`$app/*`, `#lib` resolve). Also `packages/*/src/**` |
| `*.browser.spec.ts`  | `browser`     | Chromium via Vitest browser mode (framework-free code, e.g. crypto)                  |
| `*.int.spec.ts`      | `integration` | Node against a real Postgres                                                         |
| `e2e/*.test.ts`      | Playwright    | Real browser against a running/deployed app                                          |
| `e2e/visual.test.ts` | Playwright    | Screenshots of the core app screens (own config, `playwright.visual.config.ts`)      |

### Integration tests

- Call the real handler (form action, `load`, `+server.ts` export) against a real database. Use real Postgres, not mocks or pglite: concurrency guarantees (atomic view claims, attempt limits) live in SQL.
- Database: the `db-test` compose service (port 5434, tmpfs, `pnpm run db:test:start`); a CI service container in GitHub Actions. Every table is truncated before each test, and setup refuses any database whose name lacks "test", so tests can never touch the dev DB (5433).
- `.env.test` (committed) is loaded in Vitest's `test` mode and replaces every external-service key with an inert dummy.
- Helpers in `src/test/integration/` (subpath import `#test/*`, e.g. `#test/integration/event.ts`):
  - `invoke(handler, { form | json, params, locals, cookies })` builds a fake `RequestEvent` typed from the handler. No casts needed.
  - `orHttpError(promise)` resolves to the `HttpError` thrown by `error()`, so status can be asserted.
  - Factories: `createUser`, `createOrganization`, `createInvite`, `createSecret` (`password` stores its hash), `createWhiteLabelSite`.
  - `sessionUser(row)` gives the `locals.user` shape a signed-in request has.
- Mock only at service boundaries (`#lib/server/stripe.ts`, S3 presigner, email), with `vi.mock` before a dynamic `await import('./+server')`.
- Handlers are called directly, so `hooks.server.ts` and `-guard.ts` route guards do not run: set `locals` as they would.
- For a bug fix, write the failing test first, then fix it.

### CI

- `.github/workflows/ci.yml` (on PRs): lint, `svelte-check` (non-blocking until existing errors are fixed), unit + browser, integration, visual regression (informational: a diff warns, never fails).
- `playwright-tests-published.yml`: e2e against each Vercel deployment.
- `lighthouse.yml`: Lighthouse CI against each preview deployment (config: `lighthouserc.cjs`). Accessibility, best practices and SEO floors and a per-page JavaScript budget fail the check; performance only warns. A deliberate increase in a page's JS means raising its budget in `lighthouserc.cjs` in the same PR. Reports: the `lighthouse-reports` artifact, linked from the job summary.

### Visual regression

`e2e/visual.test.ts` screenshots the core app screens on load (`/`, `/text`, `/file`, `/request`, `/login`, `/signup`; desktop and mobile, light and dark) and compares them with the baselines committed in `e2e/__screenshots__/`. Marketing pages are deliberately left out: their copy changes too often for baselines to keep up. The CI job only warns on a diff (annotation, job summary, artifact); it doesn't block merges.

- Fonts render differently per OS, so screenshots are only taken in the official Playwright Docker image (`mcr.microsoft.com/playwright:v<@playwright/test version>-noble`, x86-64): locally via `pnpm test:visual`, in CI as the `visual` job. The config refuses to run outside it.
- It runs against a local production build (adapter-node, `.env.test`), not a preview deployment: no network, no staging data, no Vercel toolbar.
- Animations are frozen by `reducedMotion: 'reduce'` (the demos render a poster frame) and `animations: 'disabled'`. `IntersectionObserver` is stubbed to report everything on screen, so scroll-triggered reveals always end visible, whenever the page hydrates. A new animated or time-dependent element must respect `prefers-reduced-motion` or be masked (`mask` option) in the test.
- **Updating baselines** after an intended change to one of these screens: `pnpm test:visual:update` (needs Docker; slow on Apple silicon, which emulates x86-64), review the changed PNGs in `git diff`, commit them. When the CI job warns, its `visual-regression-report` artifact has expected/actual/diff images.
- Bumping `@playwright/test` needs the same tag in the `visual` job's `container.image` (Renovate groups them) and usually new baselines.

## Code Comments

Follow `packages/core/src/key-management.ts` and `rsa.ts`:

- **File header**: a `//` block saying what the module does and where it runs (browser, service worker, server, Node version).
- **Sections**: group related functions under `// --- Section name ---`.
- **Exported functions**: a `/** */` JSDoc with a one-line summary. For crypto, state input/output encoding and byte layout (e.g. "Returns base64-encoded IV || ciphertext"), and any compatibility constraint (formats or parameters that existing data depends on).
- **Inline `//`**: explain _why_ (security reasoning, browser quirks, compatibility), not what the next line does.
- Remove stale comments and commented-out code instead of leaving them.

## Rules

- **Never modify translation files** (`messages/*.json`) unless explicitly adding new keys to `messages/en.json`. Prettier converts Unicode escapes (`\u00e9`) to UTF-8 characters which creates noisy diffs. Only touch `en.json` for new keys.
- **Always translate new keys**: After adding keys to `messages/en.json`, invoke `/translate-keys` to translate them into the other locales. Run `pnpm cleanup-translation-keys` to remove keys no longer referenced in `src/`.

## Environment

Key env vars (declared in `src/env.ts`, imported from `$app/env/private|public`, all documented in `.env.example`): `POSTGRES_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `BREVO_API`, `BREVO_MQL_LIST_ID`, `BREVO_NEWSLETTER_LIST_ID`, `PUBLIC_STRIPE_PUBLISHABLE_KEY`, `STRIPE_SECRET_KEY`, `PUBLIC_S3_ENDPOINT`, `S3_ACCESS_KEY`

Adapters: Vercel (default) or Node (`ADAPTER=node` for Docker)
