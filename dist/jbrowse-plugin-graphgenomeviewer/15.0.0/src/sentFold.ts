import { PathVisits } from '@jbrowse/bandage-core/pathVisits'

import type { AbridgedCut } from './hollowWalks.ts'
import type { FoldedCut } from '@jbrowse/bandage-core/foldedCut'
import type { ThreadEvent } from '@jbrowse/bandage-core/threadFold'
import type { Graph, PathOrigin } from '@jbrowse/bandage-core/types'

/**
 * A fold to threads as postMessage carries it: the graph with its PathVisits,
 * a class whose methods a structured clone drops, as the columns it is built of
 */
export interface SentFold {
  graph: Omit<Graph, 'pathVisits'>
  visits: ConstructorParameters<typeof PathVisits>[0] | undefined
  foldedBelowBp: number
  threadEvents: ThreadEvent[]
  cutWalks: PathOrigin[]
}

// A window's walks folded to threads, what their read left hollow, and whether the
// list of moved copies could not be read
export interface FoldCut {
  fold: SentFold
  abridged: AbridgedCut
  movedCopies?: 'unread'
}

// The fold the worker sent, under the name the view gives the window
export function receivedFold(
  { fold, abridged }: FoldCut,
  name: string,
): FoldedCut & { abridged: AbridgedCut } {
  const { graph, visits, foldedBelowBp, threadEvents, cutWalks } = fold
  return {
    graph: {
      ...graph,
      name,
      ...(visits ? { pathVisits: new PathVisits(visits) } : {}),
    },
    foldedBelowBp,
    foldRefusal: undefined,
    threadEvents,
    unfoldedGraph: undefined,
    cutWalks,
    abridged,
  }
}
