import { ConfigurationSchema } from '@jbrowse/core/configuration'
import { types } from '@jbrowse/mobx-state-tree'

import { WALKS_SUFFIX, splitUri } from './locationName.ts'

// A file slot whose default is a url, '' for none
export const fileLocationSlot = (uri: string) => ({
  type: 'fileLocation' as const,
  defaultValue: { uri, locationType: 'UriLocation' },
})

/**
 * The index slot `openTabixSlot` reads: its own `location` and `indexType`
 */
export const tabixIndexSchema = (name: string, defaultUri = '') =>
  ConfigurationSchema(name, {
    /**
     * #slot
     */
    indexType: {
      model: types.enumeration('IndexType', ['TBI', 'CSI']),
      type: 'stringEnum',
      defaultValue: 'TBI',
    },
    /**
     * #slot
     */
    location: fileLocationSlot(defaultUri),
  })

// A shorthand's locations, each kept as the snapshot already holds it where
// that names the same file: the shorthand's `baseUri` is no slot, so a
// snapshot taken once the config loaded has lost it, and rebuilding from the
// shorthand alone would resolve a relative url against the page rather than
// the config, where the snapshot's own location still carries the config's
export function besideShorthand(
  snap: Record<string, unknown>,
  built: Record<string, unknown>,
) {
  const uriOf = (value: unknown) => {
    const v = value as
      | { uri?: unknown; location?: { uri?: unknown } }
      | undefined
    return v?.uri ?? v?.location?.uri
  }
  const out: Record<string, unknown> = { ...snap }
  for (const [key, value] of Object.entries(built)) {
    const own = snap[key]
    out[key] =
      snap.baseUri === undefined &&
      own !== undefined &&
      uriOf(own) === uriOf(value)
        ? own
        : value
  }
  return out
}

// The index slot's snapshot for a file whose `.tbi`, or `.csi`, sits beside it
export function tbiBeside(uri: string, baseUri: unknown, csi: unknown) {
  return {
    indexType: csi ? 'CSI' : 'TBI',
    location: { uri: `${uri}.${csi ? 'csi' : 'tbi'}`, baseUri },
  }
}

// The `walksUri` shorthand, `<walksUri>.walks.gz` and its directory beside it, and
// `movedCopies`, the list made for that file
export function walksLocations(snap: Record<string, unknown>) {
  const { walksUri, movedCopies, baseUri } = snap
  const built: Record<string, unknown> = {}
  if (typeof walksUri === 'string') {
    const walks = `${walksUri}${WALKS_SUFFIX}`
    built.walksLocation = { uri: walks, baseUri }
    built.walksIndex = { uri: `${walks}.idx`, baseUri }
  }
  if (typeof movedCopies === 'string') {
    built.movedCopiesLocation = { uri: movedCopies, baseUri }
  }
  return besideShorthand(snap, built)
}

// The `reads` shorthand: the GAF as `readsLocation`, over any `readsLocation`
// the snapshot names, and a bgzipped one's `.tbi` beside it, before any query
// string its url carries
export function readsLocations(snap: Record<string, unknown>) {
  const { reads, baseUri } = snap
  if (typeof reads !== 'string') {
    return snap
  }
  const { name, query } = splitUri(reads)
  return besideShorthand(snap, {
    readsLocation: { uri: reads, baseUri },
    ...(name.endsWith('.gz')
      ? { readsIndex: { location: { uri: `${name}.tbi${query}`, baseUri } } }
      : {}),
  })
}
