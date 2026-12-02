import { identityUniProtPositionMap, makeUniProtPositionMap } from 'p2s_mapper'
import { expect, test } from 'vitest'

import { parseAlphaMissense } from '../AlphaMissensePathogenicityAdapter/parseAlphaMissense'
import {
  alphaMissenseRecords,
  placeValues,
  reduceRecords,
} from './variantEffects'

const AM_ROWS = parseAlphaMissense(
  [
    'protein_variant,am_pathogenicity,am_class',
    'M1A,0.2,LBen',
    'M1C,0.4,Amb',
    'V600E,0.9,LPath',
    'V600A,1,LPath',
  ].join('\n'),
)

test('AlphaMissense gives a record per substitution at its 1-based position, beside the sequence', () => {
  const records = alphaMissenseRecords(AM_ROWS)
  expect(records.records[2]).toEqual({
    position: 600,
    fields: { score: 0.9, am_class: 'LPath', substitution: 'V600E' },
  })
  expect(records.positions).toEqual([1, 600])
  // spelled from the reference residues, X where no row names one
  expect(records.sequence).toBe(`M${'X'.repeat(598)}V`)
})

test('the mean score of every substitution at a residue is what AlphaMissense colored by before', () => {
  const means = reduceRecords(alphaMissenseRecords(AM_ROWS), {
    op: 'mean',
    field: 'score',
    as: 'alphaMissense',
  })
  expect([...means.keys()]).toEqual([1, 600])
  expect(means.get(1)).toBeCloseTo(0.3)
  expect(means.get(600)).toBeCloseTo(0.95)
})

test('count and distinct read 0 where no record passes, and a score op leaves such a residue out', () => {
  const records = alphaMissenseRecords(AM_ROWS)
  const pathogenic = [{ field: 'am_class', equal: 'LPath' }]
  expect([
    ...reduceRecords(records, { op: 'count', as: 'n' }, pathogenic),
  ]).toEqual([
    [1, 0],
    [600, 2],
  ])
  expect([
    ...reduceRecords(
      records,
      { op: 'distinct', field: 'am_class', as: 'classes' },
      [],
    ),
  ]).toEqual([
    [1, 2],
    [600, 1],
  ])
  expect([
    ...reduceRecords(
      records,
      { op: 'max', field: 'score', as: 'worst' },
      pathogenic,
    ),
  ]).toEqual([[600, 1]])
})

const entity = { entityId: '1', seqIds: [1, 2, 3, 4, 5] }

function entryValues(byPosition: [number, number][]) {
  return new Map(byPosition)
}

test('an AlphaFold model of the entry places position p on label_seq_id p', () => {
  const placed = placeValues(
    entryValues([
      [1, 0.1],
      [5, 0.9],
      [6, 0.5],
    ]),
    identityUniProtPositionMap,
    entity,
  )
  expect(placed.entityId).toBe('1')
  // position 6 is past the model's last residue
  expect([...placed.byLabelSeqId]).toEqual([
    [1, 0.1],
    [5, 0.9],
  ])
})

// 1TUP-like: the crystal holds UniProt 94-312 from its first position on, so
// UniProt 248 is structure position 154
test('a PDB entry places values through its SIFTS segments only', () => {
  const crystal = {
    entityId: '3',
    seqIds: Array.from({ length: 219 }, (_, i) => i + 1),
  }
  const placed = placeValues(
    entryValues([
      [93, 0.2],
      [94, 0.3],
      [248, 0.99],
      [313, 0.4],
    ]),
    makeUniProtPositionMap([
      {
        entityId: '3',
        unpStart: 94,
        unpEnd: 312,
        structStart: 0,
        structEnd: 218,
      },
    ]),
    crystal,
  )
  expect(placed.entityId).toBe('3')
  expect([...placed.byLabelSeqId]).toEqual([
    [1, 0.3],
    [155, 0.99],
  ])
})

// SEQRES-less numbering: label_seq_ids from an observed window, with a hole
test("places by the entity's own label_seq_ids, not position + 1", () => {
  const placed = placeValues(
    entryValues([
      [1, 0.1],
      [2, 0.2],
      [3, 0.3],
    ]),
    identityUniProtPositionMap,
    { entityId: '1', seqIds: [94, 95, 97] },
  )
  expect([...placed.byLabelSeqId]).toEqual([
    [94, 0.1],
    [95, 0.2],
    [97, 0.3],
  ])
})
