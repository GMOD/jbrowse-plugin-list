import { transcriptPos } from 'p2s_mapper'

import { placeValues } from './variantEffects'

import type { ResidueValue } from './color/setting'
import type { PlacedValues } from './variantEffects'
import type { CoordinateMapper } from 'p2s_mapper'

const NO_VALUES = 'No values to color the residues by'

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
        : "None of the values fall on this structure's residues"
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
