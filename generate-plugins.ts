// Turns plugins.json plus the resolved builds into the published manifest,
// v2_plugins.json. download-plugins-npm-api.ts writes it.

import { satisfies } from 'compare-versions'

import {
  builtUrlFields,
  bundleOf,
  latestRehostedUrl,
} from './manifest-types.ts'
import { newestVersion, type V2Manifest } from './published.ts'

import type { BuiltVersion, SourcePlugin, V2Plugin } from './manifest-types.ts'

// `*`/`''` mean "any JBrowse version"; compare-versions throws on those so the
// consumer special-cases them and never calls satisfies(). Every other range
// must parse, otherwise the consumer's satisfies() throws, is swallowed as "no
// match", and the plugin silently becomes uninstallable for everyone. Reject
// unparsable ranges here so a bad `jbrowseRange` fails the build loudly instead.
function assertValidRange(packageName: string, range: string) {
  if (range !== '*' && range !== '') {
    try {
      satisfies('0.0.0', range)
    } catch {
      throw new Error(
        `${packageName}: invalid jbrowseRange "${range}" (not a semver range)`,
      )
    }
  }
}

export function generateManifest(
  plugins: SourcePlugin[],
  builds: Map<string, BuiltVersion[]>,
): V2Manifest {
  const entries = plugins.map((plugin): V2Plugin => {
    const { packageName } = plugin
    const versions = builds.get(packageName)
    // v2_plugins.json is the store listing, so an entry dropped here is a
    // plugin unpublished for everyone (ADR 0004)
    if (!versions?.length) {
      throw new Error(`${packageName}: no build to publish`)
    }
    for (const version of versions) {
      assertValidRange(packageName, version.jbrowseRange)
    }
    const {
      name,
      authors,
      description,
      location,
      tags,
      license,
      image,
      unlisted,
    } = plugin
    return {
      name,
      packageName,
      authors,
      description,
      location,
      ...(tags === undefined ? {} : { tags }),
      license,
      ...(image === undefined ? {} : { image }),
      ...(unlisted ? { unlisted } : {}),
      ...builtUrlFields(newestVersion(versions)),
      versions,
      latestUrl: latestRehostedUrl(packageName, bundleOf(plugin).path),
    }
  })

  if (entries.length === 0) {
    throw new Error('no plugins generated — refusing to publish an empty store')
  }

  // `name` is the store's public identifier, not just a label: a config names a
  // plugin by it (`storePlugin`, ADR 0008) and a host resolves that against this
  // manifest. Two entries sharing one would make that lookup pick whichever came
  // first — and they could never both load anyway, since `name` is also the UMD
  // global and `globalThis` has one slot per name. Nothing enforced this while
  // `name` was only a label, so enforce it now that a permanent config depends on
  // it. Renaming an entry, or pointing an existing name at a different plugin,
  // breaks every config that named it: treat it like a retirement (ADR 0007).
  const byName = new Map<string, string[]>()
  for (const { name, packageName } of entries) {
    byName.set(name, [...(byName.get(name) ?? []), packageName])
  }
  const collisions = [...byName].filter(([, pkgs]) => pkgs.length > 1)
  if (collisions.length > 0) {
    throw new Error(
      'store names must be unique — a config resolves a plugin by name:\n' +
        collisions
          .map(([name, pkgs]) => `  ${name}: ${pkgs.join(', ')}`)
          .join('\n'),
    )
  }

  return { plugins: entries }
}
