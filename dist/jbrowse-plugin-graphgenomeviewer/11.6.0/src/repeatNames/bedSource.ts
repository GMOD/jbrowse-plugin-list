import {
  assemblyRepeatsOf,
  bedAlignments,
} from '../assemblyRepeats/assemblyRepeats.ts'

import type { AssemblyRepeats } from '../assemblyRepeats/assemblyRepeats.ts'
import type { RepeatNameSource } from './sourceNames.ts'

export interface FeatureReader {
  getFeatures: (
    region: {
      refName: string
      start: number
      end: number
      assemblyName: string
    },
    opts: { signal?: AbortSignal },
  ) => {
    subscribe: (observer: {
      next: (feature: { toJSON: () => Record<string, unknown> }) => void
      error: (error: unknown) => void
      complete: () => void
    }) => unknown
  }
}

// Every row a reader gives over a region, as it serializes them
const rowsOf = (
  reader: FeatureReader,
  region: { refName: string; start: number; end: number },
  opts: { signal?: AbortSignal },
) =>
  new Promise<Record<string, unknown>[]>((resolve, reject) => {
    const rows: Record<string, unknown>[] = []
    reader.getFeatures({ ...region, assemblyName: '' }, opts).subscribe({
      next: feature => {
        rows.push(feature.toJSON())
      },
      error: reject,
      complete: () => {
        resolve(rows)
      },
    })
  })

/**
 * Repeat names read from each haplotype's RepeatMasker BED: the map
 * `readMap` gives, read once, and each haplotype's BED through the reader
 * `openBed` opens for it, at the contig name as written
 */
export function bedRepeatSource(
  readMap: () => Promise<string>,
  openBed: (entry: AssemblyRepeats) => Promise<FeatureReader | undefined>,
): RepeatNameSource {
  let map: ReturnType<typeof readOnce> | undefined
  const readOnce = () =>
    readMap()
      .then(text => assemblyRepeatsOf(JSON.parse(text))?.haplotypes)
      .catch(() => undefined)
  return {
    haplotypes: () => {
      map ??= readOnce()
      return map
    },
    alignments: async (haplotype, region, opts) => {
      map ??= readOnce()
      const entry = (await map)?.[haplotype]
      const reader = entry && (await openBed(entry))
      const alignments = reader
        ? bedAlignments(await rowsOf(reader, region, opts))
        : undefined
      return alignments ?? Promise.reject(new Error('no repeats read'))
    },
  }
}
