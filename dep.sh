#!/bin/bash
# Stages, verifies, records and publishes the store.
#
# The push comes before the upload because it is the lock: a clone missing
# someone else's rollback pin is refused here, before it can publish over it.
# Upload and invalidate always run, so a rerun repairs a publish that died.
set -euo pipefail
cd "$(dirname "$0")"

RECORD=(plugins.json v2_plugins.json tarball-integrity.json)

if [ "$(git branch --show-current)" != main ]; then
  echo 'publish from main' >&2
  exit 1
fi
git fetch --quiet origin main
if ! git merge-base --is-ancestor origin/main HEAD; then
  echo 'origin/main has commits this clone lacks; pull first' >&2
  exit 1
fi

pnpm update-plugins
pnpm verify
git add "${RECORD[@]}"
if ! git diff --cached --quiet -- "${RECORD[@]}"; then
  git commit -m 'Updates' -- "${RECORD[@]}"
fi
git push origin main
PLUGIN_DEP=1 pnpm upload
pnpm invalidate
