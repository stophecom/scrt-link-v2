#!/usr/bin/env bash
# Runs the visual regression tests on a developer machine, in the same Docker
# image (and CPU architecture) as CI, so screenshots match the committed
# baselines pixel for pixel. Needs Docker; on Apple silicon the x86-64 image
# runs under emulation, which is slower but renders like the CI runner.
#
#   pnpm test:visual          compare with the baselines
#   pnpm test:visual:update   rewrite the baselines (then review and commit them)
#
# Arguments go to `playwright test`. The repository is copied into the container
# without node_modules, .env files and build output, so neither macOS binaries
# nor local keys reach the build. Baselines (e2e/__screenshots__), the HTML
# report (playwright-report) and test-results are copied back.
set -euo pipefail

cd "$(dirname "$0")/.."

# The image must match the installed @playwright/test, or its browsers are missing.
version=$(node -p "require('@playwright/test/package.json').version")
image="mcr.microsoft.com/playwright:v${version}-noble"

docker run --rm --init --ipc=host --platform linux/amd64 \
	-v "$PWD:/src" \
	-v scrt-link-visual-pnpm-store:/pnpm-store \
	-e PNPM_STORE_DIR=/pnpm-store \
	-e HOST_UID="$(id -u)" -e HOST_GID="$(id -g)" \
	"$image" bash -c '
		set -euo pipefail
		mkdir -p /work && cd /work
		tar -C /src -cf - \
			--exclude=node_modules --exclude=".env*" --exclude=.git \
			--exclude=./.svelte-kit --exclude=./build --exclude=./.vercel \
			--exclude=./test-results --exclude=./playwright-report \
			--exclude=./.lighthouseci --exclude=./lhci-reports . | tar -xf -
		cp /src/.env.test .

		status=0
		bin/visual-run.sh "$@" || status=$?

		for dir in e2e/__screenshots__ playwright-report test-results; do
			rm -rf "/src/$dir"
			if [ -d "$dir" ]; then
				cp -r "$dir" "/src/$dir"
				chown -R "$HOST_UID:$HOST_GID" "/src/$dir"
			fi
		done
		exit $status
	' bash "$@"
