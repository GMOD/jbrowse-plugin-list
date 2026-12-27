// What the store is serving right now, read from S3 rather than from
// jbrowse.org: the edge holds the manifest for up to a day (ADR 0010), so a
// comparison against it can miss a publish or a rollback.

import { isDeepStrictEqual } from 'node:util'

import { compareVersions } from 'compare-versions'

import type { BuiltVersion, V2Plugin } from './manifest-types.ts'

// Overridable, with upload.sh's PLUGIN_S3_DEST, so a publish can be rehearsed
// against a scratch directory served over http.
export const STORE_ORIGIN =
  process.env.PLUGIN_STORE_ORIGIN ?? 'https://s3.amazonaws.com/jbrowse.org/'

export interface V2Manifest {
  plugins: V2Plugin[]
}

export async function fetchPublished() {
  const url = `${STORE_ORIGIN}plugin-store/v2/plugins.json`
  const response = await fetch(url)
  if (!response.ok) {
    throw new Error(`${url} returned ${response.status}`)
  }
  return (await response.json()) as V2Manifest
}

// Newest by semver, never by array position: the consumer sorts by semver too,
// so an author listing `versions` out of order can't desync `latest/` from it.
export function newestVersion(versions: BuiltVersion[]) {
  return [...versions].sort((a, b) =>
    compareVersions(b.pluginVersion, a.pluginVersion),
  )[0]
}

function byPackage({ plugins }: V2Manifest) {
  return new Map(plugins.map(p => [p.packageName, p]))
}

// The packages whose builds need booting before `next` replaces `published`.
// Whole `versions` entries, not version numbers: a widened jbrowseRange offers
// an unchanged build to hosts it was never booted on.
export function changedPackages(next: V2Manifest, published: V2Manifest) {
  const before = byPackage(published)
  return new Set(
    next.plugins
      .filter(
        p =>
          !isDeepStrictEqual(p.versions, before.get(p.packageName)?.versions),
      )
      .map(p => p.packageName),
  )
}

function summary(plugin: V2Plugin) {
  return plugin.versions
    .map(v =>
      v.jbrowseRange === '*'
        ? v.pluginVersion
        : `${v.pluginVersion} (JBrowse ${v.jbrowseRange})`,
    )
    .join(', ')
}

// One line per plugin that publishing `next` would add, change or remove.
export function describeChanges(next: V2Manifest, published: V2Manifest) {
  const before = byPackage(published)
  const after = byPackage(next)
  return [
    ...next.plugins.flatMap(p => {
      const old = before.get(p.packageName)
      if (!old) {
        return [`${p.packageName}: new, ${summary(p)}`]
      } else if (isDeepStrictEqual(p, old)) {
        return []
      } else if (isDeepStrictEqual(p.versions, old.versions)) {
        return [`${p.packageName}: metadata only`]
      } else {
        return [`${p.packageName}: ${summary(old)} → ${summary(p)}`]
      }
    }),
    ...published.plugins
      .filter(p => !after.has(p.packageName))
      .map(p => `${p.packageName}: removed`),
  ]
}
