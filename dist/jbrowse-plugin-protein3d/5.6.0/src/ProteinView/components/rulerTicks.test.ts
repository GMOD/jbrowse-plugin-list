import { expect, test } from 'vitest'

import { alignmentToStructure } from '../../test_data/positionLookups'
import { labelStep, rulerTicks } from './AlignmentRuler'

test('labels every tenth residue and ticks every fifth, in alignment columns', () => {
  // a gap at column 3 shifts structure positions right by one
  const map: Record<number, number> = {}
  for (let col = 0; col < 25; col++) {
    if (col !== 3) {
      map[col] = col < 3 ? col : col - 1
    }
  }
  expect(rulerTicks(alignmentToStructure(map), 25, pos => pos + 1)).toEqual([
    { col: 5 }, // residue 5 sits at column 5 after the gap
    { col: 10, label: '10' },
    { col: 15 },
    { col: 20, label: '20' },
  ])
})

test('ticks follow the author numbering, not the position', () => {
  // 1TUP's p53 chain: position 0 is residue 94, so the first round number the
  // ruler can label is 100, at position 6
  const map: Record<number, number> = {}
  for (let col = 0; col < 12; col++) {
    map[col] = col
  }
  expect(rulerTicks(alignmentToStructure(map), 12, pos => pos + 94)).toEqual([
    { col: 1 }, // 95
    { col: 6, label: '100' },
    { col: 11 }, // 105
  ])
})

test('no alignment gives no ticks', () => {
  expect(rulerTicks(undefined, 10, pos => pos + 1)).toEqual([])
})

test('a narrower column labels the ruler at a wider residue step, never closer than 40 px', () => {
  expect([6, 1, 0.5, 0.1, 0.01].map(labelStep)).toEqual([
    10, 50, 100, 500, 5000,
  ])
})

test('a wider label step labels its multiples and ticks the halves', () => {
  const map: Record<number, number> = {}
  for (let col = 0; col < 201; col++) {
    map[col] = col
  }
  const ticks = rulerTicks(alignmentToStructure(map), 201, pos => pos, 100)
  expect(ticks).toEqual([
    { col: 0, label: '0' },
    { col: 50 },
    { col: 100, label: '100' },
    { col: 150 },
    { col: 200, label: '200' },
  ])
})

test('rulerTicks skips a residue the numbering gives no tick, such as 100A', () => {
  // 99, 100, 100A, 100B, 101: only the first 100 is labelled
  const numbers = [99, 100, undefined, undefined, 101]
  const map = { 0: 0, 1: 1, 2: 2, 3: 3, 4: 4 }
  expect(rulerTicks(alignmentToStructure(map), 5, pos => numbers[pos])).toEqual(
    [{ col: 1, label: '100' }],
  )
})
