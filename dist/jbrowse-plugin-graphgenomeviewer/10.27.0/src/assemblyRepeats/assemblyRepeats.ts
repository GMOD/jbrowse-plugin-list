import { isRecord } from '../isRecord.ts'

import type { RepeatAlignment } from '@jbrowse/bandage-core/repeatName'

/**
 * A haplotype's RepeatMasker alignments: its assembly, and a bgzipped BED4 of
 * them with its .csi index, one row per alignment named `family#class`, on
 * the contigs as the walk file names them
 */
export interface AssemblyRepeats {
  assembly: string
  repeats: string
  index: string
}

export interface AssemblyRepeatsMap {
  source: string
  haplotypes: Record<string, AssemblyRepeats>
}

const isEntry = (value: unknown): value is AssemblyRepeats =>
  isRecord(value) &&
  typeof value.assembly === 'string' &&
  typeof value.repeats === 'string' &&
  typeof value.index === 'string'

/** An assembly repeats map as the generator writes it, or undefined */
export function assemblyRepeatsOf(
  value: unknown,
): AssemblyRepeatsMap | undefined {
  const source =
    isRecord(value) && typeof value.source === 'string'
      ? value.source
      : undefined
  const entries =
    isRecord(value) && isRecord(value.haplotypes)
      ? Object.entries(value.haplotypes)
      : []
  const haplotypes = entries.flatMap(
    ([haplotype, entry]): [string, AssemblyRepeats][] =>
      isEntry(entry) ? [[haplotype, entry]] : [],
  )
  return source !== undefined && haplotypes.length === entries.length
    ? { source, haplotypes: Object.fromEntries(haplotypes) }
    : undefined
}

const integerOf = (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) ? value : undefined

// A BED4 row as JBrowse's BedTabixAdapter makes it: start and end 0-based
// half-open, the name `family#class`
export function bedAlignment(
  feature: Record<string, unknown>,
): RepeatAlignment | undefined {
  const start = integerOf(feature.start)
  const end = integerOf(feature.end)
  const name = typeof feature.name === 'string' ? feature.name : ''
  const split = name.indexOf('#')
  const family = name.slice(0, Math.max(0, split))
  const className = name.slice(split + 1)
  return start !== undefined &&
    end !== undefined &&
    start >= 0 &&
    start < end &&
    split > 0 &&
    className !== ''
    ? { family, className, start, end }
    : undefined
}

/** Every row's alignment, or none where any row does not read as one */
export function bedAlignments(features: readonly Record<string, unknown>[]) {
  const alignments = features.map(bedAlignment)
  return alignments.every(alignment => alignment !== undefined)
    ? alignments
    : undefined
}
