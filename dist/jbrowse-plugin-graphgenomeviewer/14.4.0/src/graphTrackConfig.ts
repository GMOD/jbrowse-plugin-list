import { hydrateTrackConfig } from '@jbrowse/core/configuration'
import {
  getConfAssemblyNamesOrNone,
  toTrackConfigEntry,
} from '@jbrowse/core/util/tracks'
import { isStateTreeNode } from '@jbrowse/mobx-state-tree'

import { adapterTypeName } from './adapterNames.ts'
import { snapshotNamesFile } from './locationName.ts'

import type PluginManager from '@jbrowse/core/PluginManager'
import type { AnyTrackConfig } from '@jbrowse/core/configuration'

// the adapters a graph is cut from
export const GRAPH_ADAPTERS = new Set([
  'GfaTabixAdapter',
  'GbzBaseSyntenyAdapter',
  'GfaWalksSyntenyAdapter',
])

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string')
}

// The assemblies the track names after its reference, which is what core's
// MultiWaySyntenyDisplay opens a lane-declaring source on.
export function trackLanes(track: AnyTrackConfig) {
  const lanes = getConfAssemblyNamesOrNone(track).slice(1)
  return lanes.length > 0 ? lanes : undefined
}

// Whether a track names a walk file, by the `walksUri` shorthand as written
// or the location it expands to: an rGFA track may, and a
// GfaWalksSyntenyAdapter one does
export function walkIndexed(adapterConfig: Record<string, unknown>) {
  return (
    adapterTypeName(adapterConfig.type) === 'GfaWalksSyntenyAdapter' ||
    (adapterTypeName(adapterConfig.type) === 'GfaTabixAdapter' &&
      ((typeof adapterConfig.walksUri === 'string' &&
        adapterConfig.walksUri !== '') ||
        snapshotNamesFile(adapterConfig.walksLocation)))
  )
}

// Names typed as a list, by comma or space
export function parseHaplotypes(text: string) {
  return text.split(/[\s,]+/).filter(name => name !== '')
}

// Whether a track's cut reads `haplotypes`: a GBZ cut does, and so does an
// rGFA one with a walk file
export function cutsByHaplotype(adapterConfig: Record<string, unknown>) {
  return (
    adapterConfig.type === 'GbzBaseSyntenyAdapter' || walkIndexed(adapterConfig)
  )
}

// The haplotypes a walk-indexed track's config names to cut for until the
// user picks others
export function configHaplotypes(adapterConfig: Record<string, unknown>) {
  const { defaultHaplotypes } = adapterConfig
  return walkIndexed(adapterConfig) &&
    isStringArray(defaultHaplotypes) &&
    defaultHaplotypes.length > 0
    ? defaultHaplotypes
    : undefined
}

// A graph is cut on the first assembly its track names, the rule
// GbzBaseSyntenyAdapter states for its anchor. Every other assembly the track
// names holds its sequence as rank>0 alleles off that reference's backbone, so
// a window on one has no reference coordinates to frame the cut by.
export function graphReferenceAssembly(track: AnyTrackConfig) {
  return getConfAssemblyNamesOrNone(track)[0]
}

// A track's adapter config, from a live node or a session's frozen entry
export function trackAdapterSnapshot(track: AnyTrackConfig) {
  return toTrackConfigEntry(track).adapter as Record<string, unknown>
}

// The same adapter config however the session holds the track: as config.json
// writes it, with shorthands such as `uri`, or as the live node or the entry
// the first edit of any setting leaves in its place, which spell those out
export function trackAdapterSource(
  track: AnyTrackConfig,
  pluginManager: PluginManager | undefined,
) {
  const held =
    isStateTreeNode(track) || !pluginManager
      ? track
      : hydrateTrackConfig(pluginManager, track)
  return trackAdapterSnapshot(held ?? track)
}

export function offReferenceProblem(
  referenceAssembly: string | undefined,
  assemblyName: string,
) {
  return referenceAssembly === undefined || referenceAssembly === assemblyName
    ? undefined
    : `The graph is cut on its reference, ${referenceAssembly}: open it from a view of ${referenceAssembly}`
}
