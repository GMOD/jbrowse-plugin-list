# ADR 0012 — Bundles live on S3, and git records what was published

- **Status:** Accepted
- **Date:** 2026-12-27
- **Affected:** `dist/` (untracked), `download-plugins-npm-api.ts`,
  `generate-plugins.ts`, `check-plugins.ts`, `upload.sh`, `dep.sh`,
  `.github/workflows/deploy.yml`; supersedes the pruning in ADR 0005 and amends
  ADRs 0002 and 0004

## Context

`dist/` was committed: 8,534 files, 278 MB, of which 151 MB was retired plugins
and the v1 flat layout. A mirror clone packed to 273.5 MiB, nearly all of it
`dist/`. Every one of the 8,534 files was compared with S3 by content on
2026-12-27: none missing, none different.

Git was doing five jobs besides storage: telling `verify --changed` what moved,
telling `pnpm dep` whether to commit, undoing a failed `verify`, stopping a
stale clone from publishing, and reviewing. The review was not happening. Of 12
nightly "Update plugins" PRs, one was merged.

## Decision

**`dist/` is gitignored and refetched on every run. Git keeps `plugins.json`,
`v2_plugins.json` and `tarball-integrity.json`.**

- **Refetch everything.** All 15 plugins take about 12 s. Fetching only what
  changed would save that and leave `latest/` unrepaired after an upload that
  died before the manifest, where the manifest shows no change.
- **Compare with the live manifest**, read from S3 because the edge copy can be
  a day old (ADR 0010). It selects what `verify` boots and supplies the version
  to keep when npm fails. That fallback used to read `build-manifest.json`,
  which was gitignored and so never existed in CI.
- **Push before uploading.** The rejected push is what stops a clone that lacks
  someone's rollback pin. `upload.sh` refuses to run outside `dep.sh`.
- **A pin that cannot be staged is fatal.** Pinning MsaView to 3.10.0, its last
  UMD build, used to fail, keep 6.5.0 live and exit 0.
- **Check every manifest url on S3 before uploading the manifest.**
- **Record npm's hash of each tarball.** ES module builds carry no `integrity`
  (ADR 0001), so git was the only independent record of their bytes.
- **The nightly keeps an issue, not a PR.** Publishing resolves npm again, so
  merging a PR never fixed which version shipped.

## Consequences

- S3 is the only live copy of 313 v1 flat-layout files that differ from, or are
  absent from, the npm tarball of their version (protein3d 167, msaview 107,
  apollo 15, gdc 14, trackhub-registry 9, mafviewer 1). They remain in git
  history before this commit, which is one reason not to rewrite it. Bucket
  versioning is suspended, so S3 cannot undo a delete.
- History keeps its size. `git clone --filter=blob:none` skips most of it.
- Publishing needs npm to be up for any plugin that pins `versions`.
