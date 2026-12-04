import { ownRuns } from '@gmod/gfa-tabix'
import { walkPathName } from '@jbrowse/bandage-core/gfa/graphTables'
import { panSNSample } from '@jbrowse/bandage-core/pansn'
import { foldThreadRuns } from '@jbrowse/bandage-core/threadFoldRuns'

import type { FoldedCut } from '@jbrowse/bandage-core/foldedCut'
import type { WalkRunsTables } from '@jbrowse/bandage-core/gfa/walkRuns'
import type { FoldStep } from '@jbrowse/bandage-core/grammar/spec'
import type { SiteEncoding } from '@jbrowse/bandage-core/siteEncoding'

/**
 * A window's walks read as runs, folded to threads as core's foldedCut folds the
 * same window's cut, or why graph-fold would not: no step is made of a run,
 * so a window whose cut holds too many steps folds from the rows that state
 * it. A folded node's `members` lists only reference nodes, since sequence
 * off the reference has no node names in runs.
 */
export function foldedRuns(
  runs: WalkRunsTables,
  foldBelowBp: number,
  name: string,
  sites?: FoldStep['sites'],
  encoding?: SiteEncoding,
): FoldedCut | { refusal: string } {
  const threaded = foldThreadRuns(runs, foldBelowBp, {
    name,
    sites,
    encoding,
    ownRuns: ownRuns(runs),
  })
  return threaded.folded
    ? {
        graph: threaded.graph,
        foldedBelowBp: foldBelowBp,
        foldRefusal: undefined,
        threadEvents: threaded.events,
        unfoldedGraph: undefined,
        cutWalks: runs.walks.names.map((walk, p) => {
          const start = runs.walks.starts[p]!
          const end = runs.walks.ends[p]!
          const name = walkPathName(walk, start, end)
          return { name, sample: panSNSample(name), start, length: end - start }
        }),
      }
    : { refusal: threaded.reason }
}
