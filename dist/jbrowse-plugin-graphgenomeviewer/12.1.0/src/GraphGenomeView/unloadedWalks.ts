import { rowsNeedingRoutes } from '@jbrowse/bandage-core/layout/walkRowLinks'

import { WALKS_WANTED_MAX } from '../GetSubgraph'

import type { WalkRow } from '@jbrowse/bandage-core/layout/walkRows'

// The walks of the rows that ribbons, shared blocks and the shared order
// leave out, while few enough to fetch whole as a short list of names is
export function routesToLoad(rows: WalkRow[]) {
  return rowsNeedingRoutes(rows) <= WALKS_WANTED_MAX
    ? rows.filter(row => rowsNeedingRoutes([row]) > 0).map(row => row.name)
    : []
}

const rowsText = (n: number) => `${n} row${n === 1 ? '' : 's'}`

// What happens to those rows, in the walk-row key's words: fetched while few
// enough, else left out, and how to bring them in
export function routesNote(rows: WalkRow[]) {
  const n = rowsNeedingRoutes(rows)
  return n === 0
    ? undefined
    : n <= WALKS_WANTED_MAX
      ? `Fetching node-level detail for ${rowsText(n)}`
      : `Leaves out ${rowsText(n)}: node-level detail is fetched for at most ${WALKS_WANTED_MAX} at a time. Choose up to ${WALKS_WANTED_MAX} samples under Samples to include them.`
}
