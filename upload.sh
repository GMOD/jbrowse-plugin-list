#!/bin/bash
# Publishes dist/ and the store manifest. ADR 0011 says why each cache lifetime.
# `rclone copy`, never `sync`: S3 holds versions dist/ does not (ADR 0005).
# Arguments go to every rclone call, e.g. `./upload.sh --dry-run`.
# PLUGIN_S3_DEST and PLUGIN_STORE_ORIGIN rehearse against somewhere else.
set -euo pipefail
cd "$(dirname "$0")"

# dep.sh boots the bundles and pushes before it gets here. An upload that skips
# those can ship a bundle nobody booted, or undo someone else's rollback.
if [[ -z "${PLUGIN_DEP:-}${PLUGIN_S3_DEST:-}" && " $* " != *' --dry-run '* ]]; then
  echo 'publish with `pnpm dep`; `pnpm upload --dry-run` shows what would go up' >&2
  exit 1
fi

DEST=${PLUGIN_S3_DEST:-s3:jbrowse.org}
IMMUTABLE='Cache-Control: public, max-age=31536000, immutable'
# The entry point the pangenome configs name. The page and every RPC worker
# import it, so `no-cache` costs each of them a round trip.
GRAPH_ENTRY='/jbrowse-plugin-graphgenomeviewer/latest/dist/jbrowse-plugin-graphgenomeviewer.esm.js'
# esbuild's `[name]-[hash]`: a changed chunk is a new name.
CHUNKS='**/latest/dist/chunks/**'
EXTRA=("$@")

# No --fast-list: it lists every object ever published, ~35 s a pass, where the
# default lists only the directories dist/ has.
copy() {
  local header=$1
  shift
  rclone --config rclone.conf copy dist "$DEST/plugins" --checksum --header-upload "$header" "$@" "${EXTRA[@]}"
}

node check-upload.ts staged

copy "$IMMUTABLE" --exclude '**/latest/**'
# Chunks before the entry points that import them
copy "$IMMUTABLE" --include "$CHUNKS"
copy 'Cache-Control: public, max-age=600' --include "$GRAPH_ENTRY"
copy 'Cache-Control: no-cache, must-revalidate' --filter "- $CHUNKS" --filter "- $GRAPH_ENTRY" --filter '+ **/latest/**' --filter '- *'

# A dry run copied nothing, so a new version is not there to find
if [[ " $* " != *' --dry-run '* ]]; then
  node check-upload.ts served
fi

rclone --config rclone.conf copyto v2_plugins.json "$DEST/plugin-store/v2/plugins.json" --checksum --header-upload 'Cache-Control: public, max-age=0, must-revalidate, s-maxage=86400' "${EXTRA[@]}"
