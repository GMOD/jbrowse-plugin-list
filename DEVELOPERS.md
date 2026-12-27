## Development guide

This repo uploads plugin code to our jbrowse.org s3 bucket

We used to use unpkg.org as a CDN but it was a bit unrelaible at times

Publish from an up-to-date `main`:

```bash
pnpm dep
```

It runs `update-plugins` and `verify`, commits and pushes the manifest, then
uploads and invalidates. Rerunning it is always safe, and repairs a publish that
died partway. `pnpm upload --dry-run` shows what would go up.

A GitHub Action (`.github/workflows/deploy.yml`) runs nightly. It stages and
boots whatever npm has that the store does not, and keeps one "Plugin updates
waiting to be published" issue listing it. It publishes nothing.

Git holds the hand-edited `plugins.json` and a record of what was published:
`v2_plugins.json`, and `tarball-integrity.json` with npm's hash of each tarball.
The bundles are only on S3, which keeps every version forever because the upload
is `rclone copy`, which never deletes. `dist/` is a gitignored staging folder.
To get an old version back:

```bash
node fetch-version.ts jbrowse-plugin-msaview 6.4.2
```

It refetches from npm and compares the bundle with what S3 serves. A version
from before a plugin went ESM-only needs its `umdPath` in `plugins.json` first.
See
[ADR 0012](agent-docs/architectural-decision-records/0012-bundles-live-on-s3-not-in-git.md).

The old v1 `plugin-store/plugins.json` is no longer generated or updated by this
repo; its objects stay frozen on S3 for legacy clients.

## Pipeline

`pnpm update-plugins` (`download-plugins-npm-api.ts`):

- empties `dist/`, then downloads each version `plugins.json` resolves to into
  `dist/<packageName>/<version>/`, checking the tarball against npm's published
  hash and against the hash recorded here if that version was published before
- copies each plugin's newest version to `dist/<packageName>/latest/`
- writes `v2_plugins.json` → `plugin-store/v2/plugins.json`, with a per-version
  `jbrowseRange`, `url` and
  [`integrity`](https://developer.mozilla.org/docs/Web/Security/Subresource_Integrity)
  so version-aware clients can pick the right build for their JBrowse version

It fails if a plugin would go missing from the listing, because
`v2_plugins.json` is the store:

- A plugin tracking npm latest that cannot be staged keeps its published
  version, and the run exits 0. The same goes for one whose npm `latest` is
  older than the published version; pin `versions` to roll back.
- A plugin that pins `versions` and cannot be staged stops the run, since
  keeping the live version would be a failed rollback. So does a new plugin.
- To retire a package gone from npm, remove it from `plugins.json`.

`upload.sh` refuses staged builds that do not match `v2_plugins.json`, and
before replacing the manifest checks that S3 serves every url in it.
`PLUGIN_S3_DEST` and `PLUGIN_STORE_ORIGIN` point the pipeline at a scratch
directory and an http server over it, to rehearse a publish.

## Verification

`check-plugins.ts` boots each rehosted bundle on a matrix of hosted JBrowse
releases plus unreleased `main` (`jbrowse.org/code/jb2/<version>/`) and asserts
it loads: no error page, UMD global defined (or, for an ES module, a default
export), `configure()` survived. It serves each plugin a synthetic config naming
only that plugin, so a failure names one bundle with no ambiguity, and
intercepts the whole `latest/` prefix so code-split plugins get their sidecar
chunks from the same build.

```bash
pnpm verify       # only the builds that differ from the live store (the pre-upload gate)
pnpm verify-all   # every plugin
pnpm canary       # every plugin, as S3 is serving it right now
```

Why it lives here rather than in the plugin repos: `pnpm dep` republishes every
plugin's `latest/` at once, no-cache, and the jb2hubs configs name those urls
from permanent locations. The moment of risk is _this repo promoting an npm
version_, and nothing else runs between npm publish and global rollout. Only two
of the plugins listed here test against any JBrowse version at all, both against
`[v3.7.0, nightly]` — the two ends, while the breaks land in the middle.

`main` is an **advisory** host: it is probed on every run, its failures print as
`ADVISORY` rows and a closing warning, and they leave the exit code alone. Only
a released host gates the upload, because a regression in someone else's
in-progress branch must not block the plugin fix that answers it.

Two workflows use it: `deploy.yml` runs `pnpm verify` nightly and records the
verdict in the pending-updates issue, and `plugin-canary.yml` runs `pnpm canary`
every 6h against production, opening a rolling issue.

A plugin that pins several `versions` has each build booted from its own
`dist/<packageName>/<version>/` dir, on the hosts that version's `jbrowseRange`
names. Hosts outside a build's range are skipped rather than failed — see ADR
0007 for why that matters, and its amendment for what a range can and cannot
switch off.

**Scope**: this proves a bundle loads. It does not prove a track renders; that
needs test data and belongs in the plugin's own repo.

## Background

Why the pipeline is shaped this way — the SRI constraint that forces pinning,
the two url shapes and their rollback levers, why bundles are booted rather than
trusted, and why bundles are kept out of git — is recorded in
[agent-docs/architectural-decision-records/](agent-docs/architectural-decision-records/).

## Why version-pinned + immutable

Artifacts live at `<packageName>/<version>/...` and are uploaded with a long
`immutable` cache lifetime; they are written once and never overwritten. Only
the small manifest files are mutable (`latest/` is `no-cache` outside ADR 0011's
exceptions; `plugins.json` is edge-cached until a publish invalidates it, ADR
0010). This means a URL handed to a client never changes its bytes underneath
them — fixing the previous scheme where re-syncing `latest` silently overwrote
the bundle at a stable URL.
