import { walkRowRuns } from '@jbrowse/bandage-core/layout/walkRowRuns'

import { sentAbridged } from '../hollowWalks.ts'

import type { AbridgedCut } from '../hollowWalks.ts'
import type { GraphTables } from '@jbrowse/bandage-core/gfa/graphTables'
import type { WalkRunsTables } from '@jbrowse/bandage-core/gfa/walkRuns'
import type { WalkRowRuns } from '@jbrowse/bandage-core/layout/walkRowRuns'
import type { ReferenceGaps } from '@jbrowse/bandage-core/referenceGaps'
import type { MovedCopy } from '@jbrowse/bandage-core/skippedReference'

/**
 * A cut: the tables, what the cut left hollow, and for walk rows the rows'
 * runs over the window, which the main thread draws without a Graph of the
 * walks' steps
 */
export type WalkCut = GraphTables & {
  walkRowRuns?: WalkRowRuns
  abridged?: AbridgedCut
  // where the assembly's reference is N, and who has near by what the graph has
  // them skip (GetSubgraph)
  referenceGaps?: ReferenceGaps
  movedCopies?: readonly MovedCopy[]
}

/**
 * A window's walks as runs, for a fold to threads: no step decoded and no
 * node made but the reference's
 */
export interface RunsCut {
  runs: WalkRunsTables
  abridged: AbridgedCut
}

// `abridged` is a walk file's cut's, which a cut of any other source has none
// of
export function walkCutFor(
  tables: GraphTables,
  region: { start: number; end: number },
  walkRows: boolean | undefined,
  abridged?: AbridgedCut,
): WalkCut {
  const cut = abridged
    ? { ...tables, abridged: sentAbridged(abridged) }
    : tables
  return walkRows ? { ...cut, walkRowRuns: walkRowRuns(tables, region) } : cut
}
