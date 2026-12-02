import { expect, test } from 'vitest'

import { columnNamesOf, valuedColumnsOf } from './color/setting'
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
    'filter[0] tests nothing: a predicate takes field and one of equal, lt, lte, gt, gte, range, oneOf, valid',
    [{ field: 'residue' }],
  ],
  [
    'filter[0].below is not an operator: a predicate takes field and one of equal, lt, lte, gt, gte, range, oneOf, valid',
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
  const entity = { entityId: '1', seqIds: [1, 2, 3, 4, 5] }
  expect(
    residuesPassingColumns([{ field: 'af', gte: 0.01 }], entity, placed),
  ).toEqual({ entityId: '1', labelSeqIds: new Set([1, 3, 4]) })
  expect(
    residuesPassingColumns(
      [
        { field: 'af', gte: 0.01 },
        { field: 'class', equal: 'benign' },
        { field: 'residue', lte: 2 },
      ],
      entity,
      placed,
    ),
  ).toEqual({ entityId: '1', labelSeqIds: new Set([1, 4]) })
})

test('no residue passes a column that has no values', () => {
  expect(
    residuesPassingColumns(
      [{ field: 'af', gte: 0.01 }],
      { entityId: '1', seqIds: [1, 2] },
      {},
    ),
  ).toEqual({ entityId: '1', labelSeqIds: new Set() })
})

test('valid: false passes the residues of the mapped entity a column gives no value', () => {
  const placed = {
    class: {
      entityId: '1',
      byLabelSeqId: new Map([
        [1, 'benign'],
        [3, 'pathogenic'],
      ]),
    },
  }
  const entity = { entityId: '1', seqIds: [1, 2, 3, 4] }
  expect(
    residuesPassingColumns([{ field: 'class', valid: false }], entity, placed),
  ).toEqual({ entityId: '1', labelSeqIds: new Set([2, 4]) })
  expect(
    residuesPassingColumns([{ field: 'class', valid: true }], entity, placed),
  ).toEqual({ entityId: '1', labelSeqIds: new Set([1, 3]) })
})

test('valid: false fails closed on a column that placed nothing', () => {
  const entity = { entityId: '1', seqIds: [1, 2, 3] }
  const empty = { entityId: '1', byLabelSeqId: new Map<number, number>() }
  expect(
    residuesPassingColumns([{ field: 'af', valid: false }], entity, {}),
  ).toEqual({ entityId: '1', labelSeqIds: new Set() })
  expect(
    residuesPassingColumns([{ field: 'af', valid: false }], entity, {
      af: empty,
    }),
  ).toEqual({ entityId: '1', labelSeqIds: new Set() })
})

test('valid is refused on a field every residue has, and beside another test', () => {
  expect(
    filterProblems(
      [
        { field: 'residue', valid: false },
        { field: 'af', valid: 'no' },
        { field: 'af', valid: false, gte: 0.1 },
      ],
      'filter',
      ['af'],
    ),
  ).toEqual([
    'filter[0].valid is refused: residue is never missing',
    'filter[1].valid is true or false, not "no"',
    'filter[2] selects nothing: valid: false passes only a missing value, which no other test passes',
  ])
})

test('valid is refused on a column a default fills', () => {
  const transform = [
    {
      type: 'lookup',
      from: { values: { 12: 'G12C' } },
      as: 'site',
      default: 'other',
    },
    { type: 'lookup', from: { values: { 12: 1 } }, as: 'dms' },
  ]
  expect(Object.keys(valuedColumnsOf(transform))).toEqual(['site'])
  expect(
    filterProblems(
      [
        { field: 'site', valid: false },
        { field: 'dms', valid: false },
      ],
      'filter',
      columnNamesOf(transform),
      valuedColumnsOf(transform),
    ),
  ).toEqual([
    'filter[0].valid is refused: the default of the lookup making site gives every residue a value; leave the default out to test the residues the lookup leaves out',
  ])
})

test('a source field in a filter with no lookup giving it says how to get one', () => {
  expect(filterProblems([{ field: 'clinvarPathogenicCount', gte: 1 }])).toEqual(
    [
      'filter[0].field is residue or chain, not "clinvarPathogenicCount": clinvarPathogenicCount is the column of a lookup of ClinVar, which the view lacks; color by clinvarPathogenicCount, or write that lookup in transform',
    ],
  )
  expect(
    filterProblems([{ field: 'alphaMissense', gte: 0.5 }], 'filter', [
      'alphaMissense',
    ]),
  ).toEqual([])
})

test('a color field in a filter is named as one', () => {
  expect(filterProblems([{ field: 'plddt', gte: 70 }])).toEqual([
    'filter[0].field is residue or chain, not "plddt": plddt is a color field, which a filter does not read',
  ])
})

test('valid is refused on a count column, which reads 0 where no feature falls', () => {
  const transform = [
    {
      type: 'lookup',
      from: { trackId: 'clinvar' },
      ops: [
        { op: 'count', as: 'variants' },
        { op: 'max', field: 'INFO.AF', as: 'af' },
      ],
    },
  ]
  expect(
    filterProblems(
      [
        { field: 'variants', valid: false },
        { field: 'af', valid: false },
      ],
      'filter',
      columnNamesOf(transform),
      valuedColumnsOf(transform),
    ),
  ).toEqual([
    'filter[0].valid is refused: a count reads 0 where no feature falls, so valid tells only whether a residue aligns to the transcript; test equal: 0 for the residues with no feature',
  ])
})

test('valid: false on a column another predicate tests a value of is refused', () => {
  expect(
    filterProblems(
      [
        { field: 'af', valid: false },
        { field: 'af', gte: 0.1 },
        { field: 'class', valid: false },
      ],
      'filter',
      ['af', 'class'],
    ),
  ).toEqual([
    'filter selects nothing: one predicate wants af missing and another tests its value',
  ])
})

test('valid: false beside valid: true on one field is refused', () => {
  expect(
    filterProblems(
      [
        { field: 'af', valid: false },
        { field: 'af', valid: true },
      ],
      'filter',
      ['af'],
    ),
  ).toEqual([
    'filter selects nothing: one predicate wants af missing and another tests its value',
  ])
})

test('valid is refused on a distinct column, which reads 0 where no feature falls', () => {
  const transform = [
    {
      type: 'lookup',
      from: { trackId: 'cohort' },
      ops: [{ op: 'distinct', field: 'ALT', as: 'alleles' }],
    },
  ]
  expect(
    filterProblems(
      [{ field: 'alleles', valid: true }],
      'filter',
      columnNamesOf(transform),
      valuedColumnsOf(transform),
    ),
  ).toEqual([
    'filter[0].valid is refused: a distinct reads 0 where no feature falls, so valid tells only whether a residue aligns to the transcript; test equal: 0 for the residues with no feature',
  ])
})
