# Host compatibility

## v5 hosts only

The plugin store is forked by host major. v5 hosts read the ranged
`v2/plugins.json` and get current releases; v4.3.0 and earlier read the frozen
v1 manifest and keep loading the builds frozen there, so a release does not
reach them. This repo's CLAUDE.md and ADRs 0007–0009 describe the
mechanism. Any `@jbrowse/*` v5 API is fair game, and code that only works around
v4 (the `File` menu thunk, MUI `SvgIcon` shape differences) can go. Each plugin
states its own floor.

## A v4 host opening a jb2hubs config

A hub config names each plugin twice: `storePlugin` for a v5 host, and a
`latest/dist/<plugin>.umd.production.min.js` url that a v4 host loads, web and
desktop, saved desktop sessions included. The store upload is `rclone copy`,
which never deletes, so once a plugin stops building UMD that url serves its
last UMD for good (ADR 0009):

| Plugin    | Last UMD, what v4 loads |
| --------- | ----------------------- |
| msaview   | 3.10.0                  |
| protein3d | 0.15.3                  |
| hubs      | 1.0.18                  |

- A release that carries a file of that name replaces the frozen build on every
  v4 host. `pnpm update-plugins` here refuses to promote an `esmPath`
  release that holds a `*.umd.*js`, and hubs' `pnpm host-compat` refuses such a
  `dist/`.
- No fix reaches a v4 host.
- Blat still builds UMD, so each Blat release does reach the v4 hosts that open
  a hub config.
- jb2hubs' `check-config-compat --plugin Name=<path>` serves the candidate at
  the config's UMD url, so it cannot take an ESM build; the plugin's own
  `host-compat` covers v5.

## A throw while loading takes the whole session down

`PluginLoader` runs `Promise.all` over the plugin list, so a plugin that throws
while loading or in `configure()` sends the session to its error page. tsc,
eslint and a url check see none of it.

msaview, protein3d, hubs, graphgenomeviewer, blat and ucsc-api run
`pnpm host-compat` (`scripts/host-compat-probe.mjs`), which serves the local
`dist/` to a real shipped config on the oldest supported v5 release, the latest
release and `main` (blat and ucsc-api, whose UMD v4 hosts load, on v4.3.0 as
well), and fails if the session error-pages or the plugin global is undefined.
It runs in CI on push and from `preversion`. Copy it when a shipped config
starts naming a plugin, keeping three details:

- Serve the whole local `dist/`: the browser fetches code-split chunks as
  siblings, and answering those with the main bundle fakes a failure.
- Test a UMD global with `window[name] != null`, not `name in window`: `main`
  keeps a plugin that failed to load as a global key holding `undefined`, and
  shows the session rather than its error page, so `in` passes a bundle that
  threw.
- Assert only behaviour the host actually exercised.

## Re-exports

Bundles resolve bare imports through the host's `JBrowseExports` map; an import
the host does not re-export yields undefined and the bundle throws while
evaluating.

- `packages/core/src/ReExports/list.ts` in jbrowse-components is the authority,
  at the plugin's oldest supported tag:
  `git show v5.0.0-beta.12:packages/core/src/ReExports/list.ts | grep …`
- jbrowse-components' `scripts/check-published-plugins.ts` reports which
  published plugins still work against a build of the ABI.
- A deep path absent from `list.ts` is bundled, not host-bound, so it is the
  safe way to reuse core code (e.g.
  `@jbrowse/core/util/convertCodingSequenceToPeptides`). Check with
  `node --input-type=module -e "import l from '@jbrowse/core/ReExports/list'; console.log(l.includes(PATH))"`,
  then grep the built bundle for `JBrowseExports["…"]`.

## Vendored plugins

`PluginLoader` skips a config's entry for a plugin the host vendors. MafViewer
and GWAS are vendored into core (registered in jbrowse-web's `corePlugins.ts`),
so their external repos need no maintenance; of the plugins the ucsc configs
name, Hubs, Protein3d and MsaView still load from the store.
