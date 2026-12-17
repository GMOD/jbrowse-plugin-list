import {
  ANCHOR_BUDGET,
  anchorsOf,
  sharedNodeAligner,
  walkOf,
} from './sharedNodePairs.ts'

import type { WalkNode } from '@gmod/gfa-tabix'

const nodes = new Map<number, WalkNode>(
  [
    [1, 2000],
    [2, 500],
    [3, 2000],
    [4, 50],
  ].map(([id, length]) => [
    id!,
    {
      refName: 'chr1',
      start: 0,
      end: length!,
      rank: 1,
      passes: 1,
      onWindow: true,
    },
  ]),
)

const fragment = (name: string, steps: [number, number][]) => ({
  name,
  fragStart: 0,
  hapStart: 0,
  hapEnd: 0,
  ids: Int32Array.from(steps, ([id]) => id),
  rev: Uint8Array.from(steps, ([, rev]) => rev),
  refStarts: new Float64Array(steps.length),
  against: new Uint8Array(steps.length),
  trimmedBefore: 0,
  trimmedAfter: 0,
})

// upper >1>2>3>4, lower >1<4>2>3: 4 is a 50 bp node the lower lane turns
// and moves
const upper = fragment('HG002#1#chr1', [
  [1, 0],
  [2, 0],
  [3, 0],
  [4, 0],
])
const lower = fragment('HG002#2#chr1', [
  [1, 0],
  [4, 1],
  [2, 0],
  [3, 0],
])

test('a shared run under the minimum is counted as dropped, not drawn', () => {
  const { records, droppedBases } = sharedNodeAligner(nodes)(lower, upper)
  expect(
    records.map(({ strand, sharedBases }) => [strand, sharedBases]),
  ).toEqual([['+', 4500]])
  expect(droppedBases).toBe(50)
})

test('a lower minimum draws it as a reverse-strand record and drops nothing', () => {
  const { records, droppedBases } = sharedNodeAligner(nodes, {
    minSharedBp: 10,
  })(lower, upper)
  expect(
    records.map(({ queryStart, queryEnd, targetStart, targetEnd, strand }) => [
      `${queryStart}-${queryEnd}`,
      `${targetStart}-${targetEnd}`,
      strand,
    ]),
  ).toEqual([
    ['0-4550', '0-4500', '+'],
    ['2000-2050', '4500-4550', '-'],
  ])
  expect(droppedBases).toBe(0)
})

test('walks sharing no node draw nothing and drop nothing', () => {
  const elsewhere = fragment('HG003#1#chr1', [[4, 0]])
  expect(sharedNodeAligner(nodes)(elsewhere, fragment('x', [[1, 0]]))).toEqual({
    records: [],
    droppedBases: 0,
    queryPaired: new Uint8Array(1),
    targetPaired: new Uint8Array(1),
  })
})

test('a node one walk passes more often pairs off one pass to one pass while the other walk has a pass left', () => {
  const thrice = fragment('HG002#1#chr1', [
    [1, 0],
    [2, 0],
    [2, 0],
    [2, 0],
    [3, 0],
  ])
  const twice = fragment('HG002#2#chr1', [
    [1, 0],
    [2, 0],
    [2, 0],
    [3, 0],
  ])
  const { records, droppedBases } = sharedNodeAligner(nodes)(thrice, twice)
  expect(
    records.map(({ strand, sharedBases }) => [strand, sharedBases]),
  ).toEqual([['+', 5000]])
  expect(droppedBases).toBe(0)
  expect(records[0]!.edits.filter(([op]) => op === 'I')).toEqual([['I', 500]])
})

// 5 is shared sequence of 5 kb, 6 of 200 bp, 7 of 5 bp and 10 of 30 kb; 8 and
// 9 are 3 kb and 20 kb only the query walks
const runNodes = new Map<number, WalkNode>(
  [
    [1, 2000],
    [5, 5000],
    [6, 200],
    [7, 5],
    [8, 3000],
    [9, 20_000],
    [10, 30_000],
  ].map(([id, length]) => [
    id!,
    {
      refName: 'chr1',
      start: 0,
      end: length!,
      rank: 1,
      passes: 1,
      onWindow: true,
    },
  ]),
)
const forward = (name: string, ids: number[]) =>
  fragment(
    name,
    ids.map(id => [id, 0]),
  )
const drawn = (query: number[], target: number[], records?: 'chains') =>
  sharedNodeAligner(runNodes, { records })(
    forward('HG002#1#chr1', query),
    forward('HG002#2#chr1', target),
  )
const spans = (found: ReturnType<typeof drawn>) =>
  found.records.map(({ queryStart, queryEnd, sharedBases }) => [
    `${queryStart}-${queryEnd}`,
    sharedBases,
  ])

test('a few bases strung across 10 kb gaps make no record, and are counted as dropped', () => {
  const found = drawn([5, 9, 7, 9, 1], [5, 7, 1])
  expect(spans(found)).toEqual([
    ['0-5000', 5000],
    ['45005-47005', 2000],
  ])
  expect(found.droppedBases).toBe(5)
})

test('a run ends at a gap wider than the shared bases on either side of it, and both sides are drawn', () => {
  expect(spans(drawn([5, 8, 6], [5, 6]))).toEqual([
    ['0-5000', 5000],
    ['8000-8200', 200],
  ])
})

test('a gap no wider than the shared bases on both sides of it stays inside one record, as an insertion', () => {
  const found = drawn([5, 8, 5], [5, 5])
  expect(spans(found)).toEqual([['0-13000', 10_000]])
  expect(found.records[0]!.edits).toEqual([
    ['=', 5000],
    ['I', 3000],
    ['=', 5000],
  ])
})

test('whole chains are one record a chain, gaps and all', () => {
  expect(spans(drawn([5, 9, 7, 9, 1], [5, 7, 1], 'chains'))).toEqual([
    ['0-47005', 7005],
  ])
})

test('a run ends at a gap of 10 kb, however much is shared on either side of it', () => {
  expect(spans(drawn([10, 9, 10], [10, 10]))).toEqual([
    ['0-30000', 30_000],
    ['50000-80000', 30_000],
  ])
})

// 7 is a 5 bp tandem unit the query passes `copies` times between 5 and 1, and
// the target passes once more on each side: every pass with every pass costs
// copies × (copies + 2) anchors
const tandem = (copies: number) => {
  const unit = Array.from({ length: copies }, () => 7)
  return drawn([5, ...unit, 1], [7, 5, ...unit, 1, 7])
}

test('just under the anchor budget, every copy of a tandem unit pairs with its partner one place along', () => {
  expect(998 * 1000).toBeLessThanOrEqual(ANCHOR_BUDGET)
  const found = tandem(998)
  expect(spans(found)).toEqual([['0-11990', 11_990]])
  expect(found.droppedBases).toBe(0)
})

test('over the anchor budget, copies pair in order from each end of the walks, so one copy is left out of the record', () => {
  expect(1000 * 1002).toBeGreaterThan(ANCHOR_BUDGET)
  const found = tandem(1000)
  expect(found.records[0]!.sharedBases).toBe(11_995)
  expect(found.droppedBases).toBe(5)
})

test('a node 3,000 query passes and 2,500 target passes walk yields at most four anchors a query pass', () => {
  const loops = (name: string, count: number) =>
    walkOf(
      runNodes,
      forward(
        name,
        Array.from({ length: count }, () => 7),
      ),
    )
  const anchors = anchorsOf(
    loops('HG002#1#chr1', 3000),
    loops('HG002#2#chr1', 2500),
  )
  expect(anchors.query.length).toBeLessThanOrEqual(4 * 3000)
})
