import { transcriptPos } from 'p2s_mapper'

import { errorMessage } from './util'
import {
  VARIANT_EFFECT_SOURCE_NAMES,
  VariantEffectRefusal,
  placeValues,
} from './variantEffects'

import type {
  VariantEffectAsk,
  VariantEffectState,
} from './variantEffectLoader'
import type { PlacedValues } from './variantEffects'
import type { CoordinateMapper, MapUniProtPosition } from 'p2s_mapper'

export interface VariantEffectStatus {
  /**
   * Whether the values are still on their way. Kept out of a structure's
   * `loading`: color arriving late only recolors, so selection and framing do
   * not wait on it. The view's ready marker does (showLoading.ts), so a
   * capture lands on the painted cartoon.
   */
  pending: boolean
  /** the values on the mapped entity's residues, by label_seq_id */
  placed?: PlacedValues<number | string>
  /** why the scheme leaves this structure grey, once that is settled */
  message?: string
  /** whether that is a failure rather than a fact about the structure */
  severity?: StatusSeverity
  /**
   * whether the values are empty as a matter of course, such as an alignment
   * showing no site, so a mark reading them draws nothing without a notice
   */
  quiet?: boolean
}

export type StatusSeverity = 'error' | 'info'

/**
 * Where a structure's variant-effect request stands, and its answer placed on
 * the mapped entity. Each source is placed through the coordinate it numbers:
 * a UniProt position through the entry's map (one to one for an AlphaFold
 * model, SIFTS' segments for a PDB entry), a transcript residue through the
 * structure's alignment to the transcript. Either places only what its map
 * reaches.
 *
 * A model mapped to its entry one to one whose chain spells another sequence
 * than the source numbers (an AlphaFold model of an older revision) would
 * take every value a residue off and nothing else would say so, so it stays
 * grey with a message. A PDB entry goes through SIFTS, which maps the
 * construct to the current entry, and an alignment needs no such check.
 * UniProt's GFF states no sequence, so its features land as the alignment
 * strip draws them, unchecked.
 */
export function variantEffectStatus({
  ask,
  state,
  entity,
  pdbId,
  mapUniProtPosition,
  transcriptToStructure,
}: {
  ask: VariantEffectAsk | undefined
  state: VariantEffectState | undefined
  entity:
    | { entityId: string; seq: string; seqIds: readonly number[] }
    | undefined
  pdbId: string | undefined
  mapUniProtPosition: MapUniProtPosition
  transcriptToStructure: CoordinateMapper['transcriptToStructure'] | undefined
}): VariantEffectStatus {
  if (ask?.status !== 'ready') {
    return {
      pending: ask?.status === 'waiting',
      message: ask?.status === 'unavailable' ? ask.reason : undefined,
    }
  }
  const { request } = ask
  const answer = state?.key === request.key ? state : undefined
  const source = VARIANT_EFFECT_SOURCE_NAMES[request.scheme]
  const { error } = answer ?? {}
  if (error !== undefined) {
    return error instanceof VariantEffectRefusal
      ? { pending: false, message: error.message }
      : {
          pending: false,
          message: `Could not fetch ${source} for ${request.label}: ${errorMessage(error)}`,
          severity: 'error',
        }
  }
  const values = answer?.values
  if (!values) {
    return { pending: true }
  }
  if (
    values.numbering === 'uniprot' &&
    values.sequence !== undefined &&
    !pdbId &&
    entity &&
    values.sequence !== entity.seq
  ) {
    return {
      pending: false,
      message: `${source} for ${request.label} number a sequence that differs from this model's`,
    }
  }
  const toStructure =
    values.numbering === 'uniprot'
      ? mapUniProtPosition
      : transcriptToStructure &&
        ((position: number) => transcriptToStructure(transcriptPos(position)))
  return {
    pending: false,
    placed:
      entity && toStructure
        ? placeValues(values.byPosition, toStructure, entity)
        : undefined,
  }
}
