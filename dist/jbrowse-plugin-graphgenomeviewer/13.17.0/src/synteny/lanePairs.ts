import { panSNSample } from '@jbrowse/bandage-core/pansn'

import type { ComparativeOptions } from '@jbrowse/synteny-core'

/**
 * Two lanes aligned to each other inside an anchor window: records on the
 * query lane's contigs, with the target lane's walk as the mate
 */
export interface LanePair {
  queryAssemblyName: string
  targetAssemblyName: string
}

/**
 * `haplotypes` narrows a fetch to the lanes listed: PanSN prefixes at sample
 * (`HG002`) or haplotype (`HG002#1`) depth, or assembly names the config maps
 * to one; undefined is every haplotype.
 *
 * `queryAssemblyName` with `targetAssemblyName`, on a window of the anchor,
 * asks for that pair of lanes aligned to each other inside the window.
 */
export interface LaneFeatureOptions extends ComparativeOptions {
  haplotypes?: string[]
  queryAssemblyName?: string
  lanePairs?: LanePair[]
  readsLanesAgainstAnchor?: true
}

export class PairTargetError extends Error {
  override name = 'PairTargetError'

  constructor(queryAssemblyName: string) {
    super(
      `a pair query names both lanes: queryAssemblyName ${queryAssemblyName} came without a targetAssemblyName`,
    )
  }
}

// The pairs a fetch asks for: its batch, else its one pair, else none
export function requestedPairs(opts: LaneFeatureOptions): LanePair[] {
  const { lanePairs, queryAssemblyName, targetAssemblyName } = opts
  if (lanePairs?.length) {
    return lanePairs
  } else if (queryAssemblyName === undefined) {
    return []
  } else if (targetAssemblyName === undefined) {
    throw new PairTargetError(queryAssemblyName)
  } else {
    return [{ queryAssemblyName, targetAssemblyName }]
  }
}

// The status a fetch of lane pairs shows while it reads
export function lanePairsStatus(pairs: LanePair[]) {
  const [first] = pairs
  return pairs.length === 1 && first
    ? `Reading ${first.queryAssemblyName} against ${first.targetAssemblyName}`
    : `Reading ${pairs.length} lane pairs`
}

/**
 * The lane a haplotype draws on: the JBrowse assembly the config maps to its
 * `sample#haplotype` prefix, else to its sample, else the prefix itself. The
 * fallback stays at haplotype depth, unlike the multi-genome PAF adapters',
 * because a diploid sample's two walks are two lanes.
 */
export function laneAssemblyName(
  asmByPrefix: Record<string, string>,
  prefix: string,
) {
  return asmByPrefix[prefix] ?? asmByPrefix[panSNSample(prefix)] ?? prefix
}

/**
 * Names each haplotype's lane among the graph's `haplotypes`, no two alike:
 * laneAssemblyName's, except that an assembly mapped to a sample names no
 * lane of a sample the graph holds two haplotypes of, since one lane cannot
 * hold both, and each keeps its own prefix. A fetch that `asked` for the
 * assembly by name, as a pairwise view or a track listing it does, answers
 * for both under that name, which is all its asker knows to look for.
 */
export function laneNamer(
  asmByPrefix: Record<string, string>,
  haplotypes: Iterable<string>,
  asked: Iterable<string | undefined> = [],
) {
  const names = new Set(asked)
  const held = new Map<string, number>()
  for (const prefix of new Set(haplotypes)) {
    const sample = panSNSample(prefix)
    held.set(sample, (held.get(sample) ?? 0) + 1)
  }
  return (prefix: string) => {
    const name = laneAssemblyName(asmByPrefix, prefix)
    return asmByPrefix[prefix] === undefined &&
      !names.has(name) &&
      (held.get(panSNSample(prefix)) ?? 0) > 1
      ? prefix
      : name
  }
}
