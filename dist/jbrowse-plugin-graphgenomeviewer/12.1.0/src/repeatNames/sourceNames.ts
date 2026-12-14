import { panSNHaplotype } from '@jbrowse/bandage-core/pansn'
import { repeatName } from '@jbrowse/bandage-core/repeatName'

import type {
  RepeatAlignment,
  RepeatName,
} from '@jbrowse/bandage-core/repeatName'

/** A carrier's own stretch of its contig, `path` its PanSN name */
export interface CarrierStretch {
  path: string
  start: number
  bp: number
}

/** A named haplotype's assembly, and the file its names are read from */
export interface NamedHaplotype {
  assembly: string
  repeats: string
}

export type RepeatNameResult =
  | { kind: 'named'; name: RepeatName }
  | { kind: 'none' }
  | { kind: 'failed' }

/**
 * Where a graph adapter's repeat names come from: the haplotypes it names,
 * and every RepeatMasker alignment over a stretch of one's contig, which
 * rejects where the file cannot be read or does not read as alignments
 */
export interface RepeatNameSource {
  haplotypes: (opts: {
    signal?: AbortSignal
  }) => Promise<Readonly<Record<string, NamedHaplotype>> | undefined>
  alignments: (
    haplotype: string,
    region: { refName: string; start: number; end: number },
    opts: { signal?: AbortSignal },
  ) => Promise<readonly RepeatAlignment[]>
}

async function stretchName(
  source: RepeatNameSource,
  stretch: CarrierStretch,
  haplotype: string,
  opts: { signal?: AbortSignal },
): Promise<RepeatNameResult> {
  const region = {
    refName: stretch.path,
    start: stretch.start,
    end: stretch.start + stretch.bp,
  }
  const alignments = await source
    .alignments(haplotype, region, opts)
    .catch((error: unknown) => {
      if (opts.signal?.aborted) {
        throw error
      }
      return undefined
    })
  const name = alignments && repeatName(alignments, region.start, region.end)
  return alignments === undefined
    ? { kind: 'failed' }
    : name
      ? { kind: 'named', name }
      : { kind: 'none' }
}

/**
 * Which haplotypes `source` names, and the RepeatMasker family of each
 * carrier stretch, read one at a time on the contig as the walk file names
 * it: a name, none where no family covers more than half, or failed where
 * the read gave nothing or the haplotype is not named. An abort rejects, so
 * an aborted read is no result.
 */
export async function sourceRepeatNames(
  source: RepeatNameSource | undefined,
  stretches: readonly CarrierStretch[],
  opts: { signal?: AbortSignal },
) {
  const haplotypes = await source?.haplotypes(opts)
  const names: RepeatNameResult[] = []
  for (const stretch of stretches) {
    opts.signal?.throwIfAborted()
    const haplotype = panSNHaplotype(stretch.path)
    names.push(
      source &&
        haplotypes &&
        haplotype !== undefined &&
        Object.hasOwn(haplotypes, haplotype)
        ? await stretchName(source, stretch, haplotype, opts)
        : { kind: 'failed' },
    )
  }
  return { haplotypes, names }
}
