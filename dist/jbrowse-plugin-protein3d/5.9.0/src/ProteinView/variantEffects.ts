import { labelSeqIdAt } from 'p2s_mapper'

import { passesPredicate } from './featureFields'
import { reduceScores } from './trackScores'

import type { LookupAggregate } from './color/setting'
import type { FeatureFilter } from './featureFields'

export const VARIANT_EFFECT_SCHEMES = [
  'alphamissense',
  'uniprot',
  'clinvar',
  'genome-track',
] as const

export type VariantEffectScheme = (typeof VARIANT_EFFECT_SCHEMES)[number]

export const VARIANT_EFFECT_SOURCE_NAMES: Record<VariantEffectScheme, string> =
  {
    alphamissense: 'AlphaMissense scores',
    uniprot: 'UniProt features',
    clinvar: 'ClinVar variants',
    'genome-track': 'Genome track scores',
  }

/**
 * A source's values by the coordinate it numbers. AlphaMissense and UniProt's
 * features number the 1-based positions of a UniProt entry, AlphaMissense
 * beside the sequence it numbers; ClinVar is read off the genome, so its
 * values sit on the 0-based residues of the structure's transcript.
 */
export type VariantEffectValues =
  | {
      numbering: 'uniprot'
      sequence?: string
      byPosition: ReadonlyMap<number, number>
    }
  | {
      numbering: 'transcript'
      byPosition: ReadonlyMap<number, number>
    }

/**
 * A source that answered, but with values that would mislead, such as a VCF
 * read against the wrong build. Its message is the whole explanation.
 */
export class VariantEffectRefusal extends Error {}

/** Values of one entity's residues, keyed by label_seq_id */
export interface PlacedValues<V = number> {
  entityId: string
  byLabelSeqId: ReadonlyMap<number, V>
}

/**
 * Values of a structure's residues, keyed by residueSiteKey. They speak for
 * every residue of a polymer, so one missing here has no value, and for any
 * other residue they name.
 */
export interface SiteValues<V = number> {
  bySite: ReadonlyMap<string, V>
  /** the sites the lookup's `default` filled, which name a polymer's residue
   * alone where a ligand shares its chain and number */
  filled?: ReadonlySet<string>
  /** the session gives this structure values and none is on a residue of it */
  missed?: boolean
}

/** What a placed field reads on one structure, whichever way it is keyed. */
export type ColumnValues<V = number> = PlacedValues<V> | SiteValues<V>

export function valuesOf<V>(column: ColumnValues<V>): readonly V[] {
  return [
    ...('bySite' in column ? column.bySite : column.byLabelSeqId).values(),
  ]
}

export function givesValue(column: ColumnValues<unknown> | undefined) {
  return (
    column !== undefined &&
    ('bySite' in column ? column.bySite : column.byLabelSeqId).size > 0
  )
}

/**
 * Whether a column that gives no value says each residue has none, which
 * `valid: false` passes. Values by site do where the session names no residue
 * of the structure; any other empty column came to nothing, and a filter on it
 * fails closed.
 */
export function saysNoValue(column: ColumnValues<unknown> | undefined) {
  return (
    column !== undefined &&
    'bySite' in column &&
    column.bySite.size === 0 &&
    !column.missed
  )
}

/** One record of a named source, at the position its source numbers. */
export interface SourceRecord {
  position: number
  fields: Readonly<Record<string, string | number>>
}

/**
 * A source's records, and every position it covers, where a count reads 0
 * when no record there passes.
 */
export interface SourceRecords {
  records: readonly SourceRecord[]
  positions: readonly number[]
}

/**
 * AlphaFold DB's substitutions, one record each at its 1-based UniProt
 * position, beside the sequence they number, spelled from each row's
 * reference residue, `X` where no row names one.
 */
export function alphaMissenseRecords(
  rows: readonly {
    start: number
    score: number
    ref: string
    variant: string
    am_class: string
  }[],
) {
  const residues: (string | undefined)[] = []
  for (const { start, ref } of rows) {
    residues[start] = ref
  }
  return {
    sequence: Array.from(residues, r => r ?? 'X').join(''),
    records: rows.map(({ start, score, ref, variant, am_class }) => ({
      position: start + 1,
      fields: { score, am_class, substitution: `${ref}${start + 1}${variant}` },
    })),
    positions: [...new Set(rows.map(row => row.start + 1))],
  }
}

/**
 * One value per position from the records `filter` passes: `count` how many
 * there are and `distinct` how many values of `field` they hold, both 0 at a
 * position none passes, and the other ops `field`'s numbers reduced, no value
 * where there are none.
 */
export function reduceRecords(
  { records, positions }: SourceRecords,
  { op, field }: LookupAggregate,
  filter: FeatureFilter = [],
) {
  const byPosition = new Map<number, unknown[]>()
  for (const record of records) {
    if (filter.every(p => passesPredicate(record.fields[p.field], p))) {
      byPosition.set(record.position, [
        ...(byPosition.get(record.position) ?? []),
        field === undefined ? record : record.fields[field],
      ])
    }
  }
  return op === 'count' || op === 'distinct'
    ? new Map(
        positions.map((position): [number, number] => {
          const values = byPosition.get(position) ?? []
          return [
            position,
            op === 'count' ? values.length : new Set(values).size,
          ]
        }),
      )
    : new Map(
        [...byPosition].flatMap(([position, values]): [number, number][] => {
          const numbers = values.filter(v => typeof v === 'number')
          return numbers.length > 0
            ? [[position, reduceScores(numbers, op)]]
            : []
        }),
      )
}

/**
 * Carries a source's per-position values onto one entity's residues through
 * `toStructurePosition`, which places only what it can: a residue the map
 * does not reach gets no value rather than a neighbour's.
 */
export function placeValues<V>(
  byPosition: ReadonlyMap<number, V>,
  toStructurePosition: (position: number) => number | undefined,
  entity: { entityId: string; seqIds: readonly number[] },
): PlacedValues<V> {
  const byLabelSeqId = new Map<number, V>()
  for (const [position, value] of byPosition) {
    const labelSeqId = labelSeqIdAt(entity, toStructurePosition(position))
    if (labelSeqId !== undefined) {
      byLabelSeqId.set(labelSeqId, value)
    }
  }
  return { entityId: entity.entityId, byLabelSeqId }
}
