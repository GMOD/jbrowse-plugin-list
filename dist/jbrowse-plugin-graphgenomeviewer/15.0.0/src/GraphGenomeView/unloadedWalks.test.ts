import { WALKS_WANTED_MAX } from '../GetSubgraph'
import { routesNote, routesToLoad } from './unloadedWalks'

import type { WalkRow } from '@jbrowse/bandage-core/layout/walkRows'

const rowOf = (name: string, unloadedBp?: number): WalkRow => ({
  name,
  label: name,
  sample: name,
  bp: 1000,
  offReferenceBp: 0,
  gapBp: 0,
  complete: true,
  runs: [],
  ...(unloadedBp === undefined ? {} : { unloadedBp, abridgedSteps: 40 }),
})

const rows = (n: number) =>
  Array.from({ length: n }, (_, i) => rowOf(`S${i}#1#c`, 500))

test('a few compared rows with steps not fetched are fetched whole, and the note says so', () => {
  const compared = [rowOf('A#1#c'), rowOf('B#1#c', 500), rowOf('C#1#c', 20)]
  expect(routesToLoad(compared)).toEqual(['B#1#c', 'C#1#c'])
  expect(routesNote(compared)).toBe('Fetching node-level detail for 2 rows')
  expect(routesNote([rowOf('B#1#c', 500)])).toBe(
    'Fetching node-level detail for 1 row',
  )
})

test('as many as the limit are still fetched whole', () => {
  expect(routesToLoad(rows(WALKS_WANTED_MAX))).toHaveLength(WALKS_WANTED_MAX)
  expect(routesNote(rows(WALKS_WANTED_MAX))).toBe(
    `Fetching node-level detail for ${WALKS_WANTED_MAX} rows`,
  )
})

test('more than that are left out, and the note says how many and why', () => {
  const many = rows(WALKS_WANTED_MAX + 1)
  expect(routesToLoad(many)).toEqual([])
  expect(routesNote(many)).toBe(
    `Leaves out ${WALKS_WANTED_MAX + 1} rows: node-level detail is fetched for at most ${WALKS_WANTED_MAX} at a time. Choose up to ${WALKS_WANTED_MAX} samples under Samples to include them.`,
  )
})

test('rows with every step fetched need nothing', () => {
  expect(routesToLoad([rowOf('A#1#c')])).toEqual([])
  expect(routesNote([rowOf('A#1#c')])).toBeUndefined()
})
