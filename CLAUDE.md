# jbrowse-plugin-list

Plugin metadata and S3 rehosting for the JBrowse 2 plugin store. Publishing
procedures are in
[agent-docs/reference/publishing-runbook.md](agent-docs/reference/publishing-runbook.md);
why each rule holds is in
[agent-docs/architectural-decision-records/](agent-docs/architectural-decision-records/).
Rules for the plugin repos themselves are in
[agent-docs/plugin-repos/](agent-docs/plugin-repos/README.md).

Breaking any of these is a production incident:

- **Publish with `pnpm dep`, from main.** It stages, boots, commits, pushes,
  uploads and invalidates, in that order, and there is no staging step after it.
  The push is the lock that stops a stale clone publishing over someone's
  rollback, and `upload.sh` refuses to run without it (ADR 0012). `latest/`
  entry points are uploaded `no-cache` (GraphGenomeView's lives ten minutes,
  ADR 0011) and named by jb2hubs configs at permanent urls. jbrowse-web opens
  the session without a bundle that fails to load, but the RPC worker and
  embedded products do not, and nothing survives a bundle that throws from
  `configure()` (ADR 0002).
- **`dist/` is gitignored and disposable.** `pnpm update-plugins` empties and
  refetches it, so a failed `verify` needs no revert. S3 is the only home for
  bundles; never commit them.
- **Keep the upload `rclone copy`.** S3 holds every version ever published and
  `dist/` only the staged ones, so a `sync` deletes what installed plugins and
  saved configs load (ADR 0005).
- **`url` and every `versions[].url` name a version.** The browser enforces
  their `integrity` hash, so a `latest/` url breaks every install on the next
  publish. `latestUrl` alone names `latest/`, and carries no hash (ADRs 0001,
  0008).
- **Roll back with a `versions` pin in `plugins.json`, then `pnpm dep`.** The
  pin moves the store and `latest/` together. A version from before a plugin
  went ESM-only also needs its `umdPath` and range back (ADR 0012).
- **After every upload, wait for the invalidation's `Completed` before loading
  anything against the store.** `pnpm dep` starts one and does not wait for it.
  The edge serves the old manifest for a day otherwise. Mid-invalidation the
  edge can serve a partial bundle, which reads exactly like a bundle that throws
  (ADR 0010).
- **`v2_plugins.json` reaches JBrowse 5 hosts only.** Hosts below 5.0.0 read the
  frozen v1 manifest this repo no longer writes, so a store edit, a range or a
  removal never reaches them (ADR 0007).
