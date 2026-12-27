# Releasing a plugin

```
cd jbrowse-plugin-<name>
pnpm version patch      # preversion gates, then postversion pushes the v* tag
```

The tag push triggers `.github/workflows/publish.yml`, which publishes with npm
trusted publishing (OIDC): no `NPM_TOKEN` secret and no local credentials, so
`npm whoami` failing locally means nothing. `pnpm version patch` refuses a dirty
tree.

## A release ships everyone's landed commits

Several sessions land on one `main`, so a version cut from it ships every commit
since the last tag. graphgenomeviewer 6.18.0 carried another session's zoom
fold, whose hosted configs had to switch tiers in step with the store upload.

## A committed `pnpm-lock.yaml` is load-bearing

`setup-node` with `cache: pnpm` errors out when no lockfile is present, before
it reaches `npm publish`, and `pnpm install --frozen-lockfile` is meaningless
without one. jbrowse-plugin-hubs lost its lockfile in a routine "Updates" commit
and every tag after that failed, which is why a hotfix tagged v1.0.10 never
reached npm. A publish run failing in ~10s: check for the lockfile first.

## The changelog and the GitHub release (msaview, protein3d, hubs)

Same wiring as the gmod repos (`~/src/gmod/CLAUDE.md`):

- `cliff.toml`: `filter_unconventional = false` plus a catch-all `.*` parser
  last, so a commit that isn't `type: subject` lands under "Other Changes". The
  `body` template takes the first line of `commit.message`, which for a
  non-conventional commit is the whole raw message.
- The `version` lifecycle script runs
  `git-cliff --tag v$npm_package_version --unreleased --prepend CHANGELOG.md`
  and `git add`s it; it never regenerates history.
- `publish.yml`'s `release` job `needs: publish`, so a failed npm publish leaves
  no release, and calls `scripts/release-notes.sh <tag>`, which lifts that
  version's section out of CHANGELOG.md. It is its own job because creating a
  release needs `contents: write` and the publish token stays read-only.

`release-notes.sh` parses the `## [x.y.z](compare-url) (date)` heading that
`cliff.toml`'s template emits, so a template that drifts breaks its own release
notes. Pre-git-cliff history was backfilled into that heading shape.

## Publishing reaches configs in the wild

`jbrowse-plugin-list` rehosts these packages to `jbrowse.org/plugins/<pkg>/…`
and uploads `latest/` with `Cache-Control: no-cache`. The generated hub configs
(jb2hubs: `jbrowse.org/ucsc/*`, `jbrowse.org/hubs/genark/*`) live at permanent
urls and on a v5 host resolve to the newest release; there is no staging step.
Getting a published version into the store:

```
cd ~/src/jbrowse-plugin-list
pnpm dep    # from an up-to-date main: stages, boots, pushes, uploads, invalidates
```
