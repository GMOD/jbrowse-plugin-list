import { transcriptPos } from 'p2s_mapper'

import { placeValues } from './variantEffects'

import type { ResidueValue } from './color/setting'
import type { ResidueSites } from './residueSites'
import type { PlacedValues, SiteValues } from './variantEffects'
import type { CoordinateMapper } from 'p2s_mapper'

const NO_VALUES = 'No values to color the residues by'
const NONE_LAND = "None of the values fall on this structure's residues"

export interface ResidueValuesStatus {
  placed?: PlacedValues<ResidueValue>
  message?: string
}

/**
 * Each residue of the mapped entity the alignment places on the transcript's
 * protein, valued by its 1-based position there, the position a `values`
 * lookup keys its rows by, placed through the same map. Waits, with no
 * message, for the alignment, unless `alignmentFailure` says it will not come.
 */
export function transcriptPositionStatus({
  alignmentFailure,
  entity,
  mapper,
}: {
  alignmentFailure?: string
  entity: { entityId: string; seqIds: readonly number[] } | undefined
  mapper: CoordinateMapper | undefined
}): ResidueValuesStatus {
  const placed =
    entity && mapper
      ? placeValues(
          new Map(
            Object.keys(mapper.maps.transcriptSeqToStructureSeqPosition).map(
              key => [Number(key), Number(key) + 1],
            ),
          ),
          pos => mapper.transcriptToStructure(transcriptPos(pos)),
          entity,
        )
      : undefined
  return !placed
    ? alignmentFailure === undefined
      ? {}
      : { message: alignmentFailure }
    : placed.byLabelSeqId.size > 0
      ? { placed }
      : {
          message:
            "The alignment places none of this structure's residues on the transcript",
        }
}

/**
 * The values a session gives by residue, counted on the transcript's protein,
 * placed on the mapped entity through the structure's alignment to that
 * transcript, each residue the session gives none taking `fallback`. Waits,
 * with no message, for the alignment, unless `alignmentFailure` says it will
 * not come.
 */
export function residueValuesStatus({
  values,
  fallback,
  alignmentFailure,
  entity,
  transcriptToStructure,
}: {
  values: ReadonlyMap<number, ResidueValue>
  fallback?: ResidueValue
  alignmentFailure?: string
  entity: { entityId: string; seqIds: readonly number[] } | undefined
  transcriptToStructure: CoordinateMapper['transcriptToStructure'] | undefined
}): ResidueValuesStatus {
  if (values.size === 0 && fallback === undefined) {
    return { message: NO_VALUES }
  }
  if (!entity || !transcriptToStructure) {
    return alignmentFailure === undefined ? {} : { message: alignmentFailure }
  }
  const placed = placeValues(
    values,
    pos => transcriptToStructure(transcriptPos(pos)),
    entity,
  )
  const message =
    placed.byLabelSeqId.size > 0
      ? undefined
      : values.size === 0
        ? NO_VALUES
        : NONE_LAND
  return fallback === undefined
    ? message === undefined
      ? { placed }
      : { message }
    : {
        placed: {
          entityId: placed.entityId,
          byLabelSeqId: new Map(
            entity.seqIds.map(id => [
              id,
              placed.byLabelSeqId.get(id) ?? fallback,
            ]),
          ),
        },
        message,
      }
}

export interface SiteValuesStatus {
  placed?: SiteValues<ResidueValue>
  message?: string
  /** the session's values are all on other structures, no fault of its own */
  quiet?: boolean
}

/**
 * The values a session gives this structure's residues by site, each residue
 * of a polymer it gives none taking `fallback`. Needs no alignment, so it
 * waits, with no message, only for `sites`, the structure's residues. `given`
 * is whether the lookup holds a value for any structure of the view: one it
 * holds none for is `quiet`. With no value placed the residues still have
 * none, so they take the scale's `invalid` as the key says.
 */
export function siteValuesStatus({
  values,
  fallback,
  given,
  sites,
}: {
  values: ReadonlyMap<string, ResidueValue>
  fallback?: ResidueValue
  given: boolean
  sites: ResidueSites | undefined
}): SiteValuesStatus {
  if (!given && fallback === undefined) {
    return { placed: { bySite: new Map() }, message: NO_VALUES }
  }
  if (!sites) {
    return {}
  }
  const bySite = new Map([...values].filter(([site]) => sites.has(site)))
  const missed = values.size > 0 && bySite.size === 0
  const filled = new Set<string>()
  if (fallback !== undefined) {
    for (const [site, polymer] of sites) {
      if (polymer && !bySite.has(site)) {
        bySite.set(site, fallback)
        filled.add(site)
      }
    }
  }
  return {
    placed: { bySite, filled, missed },
    message: missed ? NONE_LAND : undefined,
    quiet: values.size === 0 && fallback === undefined,
  }
}
