#!/usr/bin/env bash
# Builds the app (adapter-node, inert .env.test values) and runs the visual
# regression tests against it. Runs inside the Playwright Docker image only: the
# `visual` job of .github/workflows/ci.yml calls it directly, and
# bin/visual-docker.sh calls it in a throwaway copy of the repository.
# Arguments go to `playwright test`, e.g. --update-snapshots.
set -euo pipefail

# It overwrites .env, which on a developer machine holds real keys.
if [ ! -f /.dockerenv ]; then
	echo "bin/visual-run.sh runs inside the Playwright Docker image; use \`pnpm test:visual\`." >&2
	exit 1
fi

cd "$(dirname "$0")/.."

# The image's Node (26+) no longer ships corepack, so install the pnpm version that
# package.json pins in `packageManager`. CI installs pnpm before calling this.
if ! command -v pnpm >/dev/null; then
	npm install --global --no-fund --no-audit "$(node -p "require('./package.json').packageManager.split('+')[0]")"
fi
pnpm install --frozen-lockfile ${PNPM_STORE_DIR:+--store-dir "$PNPM_STORE_DIR"}

# `$env/static/*` is inlined at build time.
cp .env.test .env
# Node sizes its default heap from the machine's memory, which in Docker Desktop's
# VM is too little for this build.
NODE_OPTIONS=--max-old-space-size=4096 ADAPTER=node pnpm build

PLAYWRIGHT_VISUAL_CONTAINER=1 pnpm exec playwright test -c playwright.visual.config.ts "$@"
