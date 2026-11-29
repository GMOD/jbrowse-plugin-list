import { expect, test } from 'vitest'

import {
  checkedStructureFilters,
  columnPredicates,
  filterProblems,
  residuesPassingColumns,
} from './residueFilter'

test('a filter that reads has no problems', () => {
  expect(filterProblems(undefined)).toEqual([])
  expect(
    filterProblems([
      { field: 'residue', lte: 184 },
      { field: 'chain', oneOf: ['B', 'C'] },
    ]),
  ).toEqual([])
})

test.each([
  [
    "filter is a list of predicates such as [{ field: 'residue', lte: 184 }]",
    'B',
  ],
  [
    "filter is a list of predicates such as [{ field: 'residue', lte: 184 }]",
    { field: 'residue', lte: 4 },
  ],
])('%s', (problem, filter) => {
  expect(filterProblems(filter)).toEqual([problem])
})

test.each([
  [
    "filter[0] is an object such as { field: 'residue', lte: 184 }",
    ['residue <= 184'],
  ],
  ['filter[0].field is residue or chain, not undefined', [{ lte: 184 }]],
  [
    'filter[0].field is residue or chain, not "residues"',
    [{ field: 'residues', lte: 184 }],
  ],
  [
    'filter[0] tests nothing: a predicate takes field and one of equal, lt, lte, gt, gte, range, oneOf',
    [{ field: 'residue' }],
  ],
  [
    'filter[0].below is not an operator: a predicate takes field and one of equal, lt, lte, gt, gte, range, oneOf',
    [{ field: 'residue', below: 184 }],
  ],
  [
    'filter[0].lte is refused: chain is a string, so it takes equal or oneOf',
    [{ field: 'chain', lte: 4 }],
  ],
  ['filter[0].lte is a number, not "184"', [{ field: 'residue', lte: '184' }]],
  ['filter[0].gt is a number, not null', [{ field: 'residue', gt: null }]],
  ['filter[0].equal is a number, not "B"', [{ field: 'residue', equal: 'B' }]],
  ['filter[0].equal is a string, not 2', [{ field: 'chain', equal: 2 }]],
  [
    'filter[0].range is two numbers, the low and high ends, not [4]',
    [{ field: 'residue', range: [4] }],
  ],
  [
    'filter[0].range runs low to high; 9 is above 4',
    [{ field: 'residue', range: [9, 4] }],
  ],
  [
    'filter[0].oneOf is a list of numbers, not []',
    [{ field: 'residue', oneOf: [] }],
  ],
  [
    'filter[0].oneOf is a list of strings, not ["A",2]',
    [{ field: 'chain', oneOf: ['A', 2] }],
  ],
  // the AND of a predicate's own tests, which would draw nothing at all
  [
    'filter[0] selects nothing: its bounds run from 200 to 100',
    [{ field: 'residue', gte: 200, lte: 100 }],
  ],
])('%s', (problem, filter) => {
  expect(filterProblems(filter)).toEqual([problem])
})

test('every problem of every structure is named, under the structure it is on', () => {
  expect(() =>
    checkedStructureFilters([
      { filter: [{ field: 'residue', lte: 184 }] },
      { filter: [{ field: 'chain', gt: 2 }, { field: 'residue' }] },
    ]),
  ).toThrow(
    'structures[1].filter[0].gt is refused: chain is a string, so it takes equal or oneOf; structures[1].filter[1] tests nothing',
  )
})

test('structures with no filter pass through', () => {
  const structures = [
    { url: 'a.cif' },
    { filter: [{ field: 'chain', equal: 'B' }] },
  ]
  expect(checkedStructureFilters(structures)).toBe(structures)
  expect(checkedStructureFilters(undefined)).toEqual([])
})

test('a filter reads a lookup column of the color setting as it reads a field', () => {
  expect(
    filterProblems(
      [
        { field: 'af', gte: 0.01 },
        { field: 'class', oneOf: ['benign', 'likely benign'] },
        { field: 'residue', lte: 184 },
      ],
      'filter',
      ['af', 'class'],
    ),
  ).toEqual([])
  expect(
    filterProblems([{ field: 'afs', gte: 0.01 }], 'filter', ['af', 'class']),
  ).toEqual([
    'filter[0].field is residue, chain or a lookup column (af, class), not "afs"',
  ])
  expect(filterProblems([{ field: 'af', gte: 0.01 }])).toEqual([
    'filter[0].field is residue or chain, not "af"',
  ])
})

test('every structure of a view is checked against the same columns', () => {
  const structures = [{ filter: [{ field: 'af', gte: 0.01 }] }]
  expect(checkedStructureFilters(structures, ['af'])).toBe(structures)
  expect(() => checkedStructureFilters(structures)).toThrow(
    'structures[0].filter[0].field is residue or chain, not "af"',
  )
})

test('the predicates over columns are the ones that name none of Mol*’s fields', () => {
  expect(
    columnPredicates([
      { field: 'residue', lte: 184 },
      { field: 'af', gte: 0.01 },
      { field: 'chain', equal: 'A' },
    ]),
  ).toEqual([{ field: 'af', gte: 0.01 }])
  expect(columnPredicates(undefined)).toEqual([])
})

test('a residue passes the column filter where every column has a value that passes', () => {
  const placed = {
    af: {
      entityId: '1',
      byLabelSeqId: new Map([
        [1, 0.02],
        [2, 0.001],
        [3, 0.5],
        [4, 0.3],
      ]),
    },
    class: {
      entityId: '1',
      byLabelSeqId: new Map([
        [1, 'benign'],
        [3, 'pathogenic'],
        [4, 'benign'],
      ]),
    },
  }
  expect(
    residuesPassingColumns([{ field: 'af', gte: 0.01 }], '1', placed),
  ).toEqual({ entityId: '1', labelSeqIds: new Set([1, 3, 4]) })
  expect(
    residuesPassingColumns(
      [
        { field: 'af', gte: 0.01 },
        { field: 'class', equal: 'benign' },
        { field: 'residue', lte: 2 },
      ],
      '1',
      placed,
    ),
  ).toEqual({ entityId: '1', labelSeqIds: new Set([1, 4]) })
})

test('no residue passes a column that has no values', () => {
  expect(residuesPassingColumns([{ field: 'af', gte: 0.01 }], '1', {})).toEqual(
    { entityId: '1', labelSeqIds: new Set() },
  )
})
