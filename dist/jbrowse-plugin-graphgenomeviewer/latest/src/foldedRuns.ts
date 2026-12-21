import { ownRuns } from '@gmod/gfa-tabix'
import { walkPathName } from '@jbrowse/bandage-core/gfa/graphTables'
import { panSNSample } from '@jbrowse/bandage-core/pansn'
import { foldThreadRuns } from '@jbrowse/bandage-core/threadFoldRuns'

import type { SentFold } from './sentFold.ts'
import type { WalkRunsTables } from '@jbrowse/bandage-core/gfa/walkRuns'
import type { FoldStep } from '@jbrowse/bandage-core/grammar/spec'
import type { SiteEncoding } from '@jbrowse/bandage-core/siteEncoding'

/**
 * A window's walks read as runs, folded to threads as core's foldedCut folds the
 * same window's cut, or why graph-fold would not: no step is made
 * of a run, so a window whose cut holds too many steps folds from the rows that
 * state it. A folded node's `members` lists only reference nodes, since sequence
 * off the reference has no node names in runs.
 *
 * Runs in the worker (GetSubgraph): the fold of every HPRC haplotype over a
 * wide view takes seconds, where the graph it leaves is a few dozen nodes.
 */
export function foldedRuns(
  runs: WalkRunsTables,
  foldBelowBp: number,
  sites?: FoldStep['sites'],
  encoding?: SiteEncoding,
): SentFold | { refusal: string } {
  const threaded = foldThreadRuns(runs, foldBelowBp, {
    sites,
    encoding,
    ownRuns: ownRuns(runs),
  })
  if (!threaded.folded) {
    return { refusal: threaded.reason }
  }
  const { pathVisits: visits, ...graph } = threaded.graph
  return {
    graph,
    visits: visits && {
      segments: visits.segments,
      offsets: visits.offsets,
      path: visits.path,
      start: visits.start,
      reversed: visits.reversed,
      paths: visits.paths,
      samples: visits.samples,
    },
    foldedBelowBp: foldBelowBp,
    threadEvents: threaded.events,
    cutWalks: runs.walks.names.map((walk, p) => {
      const start = runs.walks.starts[p]!
      const end = runs.walks.ends[p]!
      const name = walkPathName(walk, start, end)
      return { name, sample: panSNSample(name), start, length: end - start }
    }),
  }
}
