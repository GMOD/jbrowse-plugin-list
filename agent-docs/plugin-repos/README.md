# Working on a plugin repo

Rules shared by the `jbrowse-plugin-*` repos, each its own git repo and release.
Reasoning and recipes: [releasing.md](releasing.md) and [hosts.md](hosts.md).

## Releasing

- **Release with `pnpm version patch`** from a clean tree: `preversion` gates
  it, and the `v*` tag publishes from CI by trusted publishing, so local npm
  credentials are never needed ([releasing.md](releasing.md)).
- **Read `git log $(git describe --tags --abbrev=0)..HEAD` before cutting a
  version** and tell the sessions whose commits it carries: a release ships
  every commit landed on `main` since the last tag.
- Keep `pnpm-lock.yaml` committed: without it the publish job fails in ~10s and
  the tag never reaches npm.
- A publish is live at once on every v5 session that names the plugin: the store
  serves `latest/` with `no-cache` to hub configs at permanent urls.

## Hosts

- Write for v5 hosts only: a v4 host loads a frozen build, from the v1 store
  manifest or from the last UMD a jb2hubs config's `latest/` url still serves,
  so a v4 fallback is dead code.
- **Publish no file under a frozen UMD's name** (hubs, msaview, protein3d:
  `dist/<plugin>.umd.production.min.js`): the store upload would replace it
  under `latest/`, and every v4 host opening a hub config loads that url
  ([hosts.md](hosts.md)).
- **Import only what the plugin's oldest supported v5 host re-exports**
  (`packages/core/src/ReExports/list.ts` at that tag in jbrowse-components): a
  missing re-export makes the bundle throw while evaluating, and every session
  naming the plugin error-pages ([hosts.md](hosts.md)).
