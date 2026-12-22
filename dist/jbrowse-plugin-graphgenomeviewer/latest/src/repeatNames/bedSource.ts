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
  let map: Promise<Record<string, AssemblyRepeats>> | undefined
  const readOnce = () => {
    map ??= readMap()
      .then(text => {
        const read = assemblyRepeatsOf(JSON.parse(text))
        if (!read) {
          throw new Error('the file is not a map of haplotypes to repeats')
        }
        return read.haplotypes
      })
      .catch((error: unknown) => {
        // a failed read is asked again
        map = undefined
        throw error
      })
    return map
  }
  return {
    haplotypes: readOnce,
    alignments: async (haplotype, region, opts) => {
      const entry = (await readOnce())[haplotype]
      const reader = entry && (await openBed(entry))
      const alignments = reader
        ? bedAlignments(await rowsOf(reader, region, opts))
        : undefined
      return alignments ?? Promise.reject(new Error('no repeats read'))
    },
  }
}
