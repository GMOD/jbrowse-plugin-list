import { expect, test } from 'vitest'

import { columnNamesOf, valuedColumnsOf } from './color/setting'
import {
  checkedStructureFilters,
  drawnChains,
  filterColumns,
  filterPairLines,
  filterProblems,
  liftChains,
  tablePredicates,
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
  [
    'filter[0].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position, not undefined',
    [{ lte: 184 }],
  ],
  [
    'filter[0].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position, not "residues"',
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

test('chains lifts to exactly the chain predicate, in front of the filter', () => {
  expect(
    liftChains({
      url: 'a.cif',
      chains: ['B', 'C'],
      filter: [{ field: 'residue', lte: 184 }],
    }),
  ).toEqual({
    url: 'a.cif',
    filter: [
      { field: 'chain', oneOf: ['B', 'C'] },
      { field: 'residue', lte: 184 },
    ],
  })
  expect(liftChains({ url: 'a.cif', chains: [] })).toEqual({ url: 'a.cif' })
  const lifted = liftChains({ url: 'a.cif', chains: ['A'] })
  expect(liftChains(lifted)).toEqual(lifted)
})

test('the chains a filter draws are the ones every chain predicate passes', () => {
  expect(drawnChains(undefined)).toBeUndefined()
  expect(drawnChains([{ field: 'residue', lte: 4 }])).toBeUndefined()
  expect(
    drawnChains([
      { field: 'chain', oneOf: ['A', 'B', 'C'] },
      { field: 'residue', lte: 4 },
      { field: 'chain', equal: 'B' },
    ]),
  ).toEqual(['B'])
  // one predicate ANDs its operators, as passesPredicate does
  expect(
    drawnChains([{ field: 'chain', equal: 'A', oneOf: ['A', 'B', 'B'] }]),
  ).toEqual(['A'])
  expect(drawnChains([{ field: 'chain', equal: 'C', oneOf: ['A'] }])).toEqual(
    [],
  )
  expect(drawnChains([{ field: 'chain', oneOf: ['A', 'A'] }])).toEqual(['A'])
})

test('structures with no filter pass through', () => {
  const structures = [
    { url: 'a.cif' },
    { filter: [{ field: 'chain', equal: 'B' }] },
  ]
  expect(checkedStructureFilters(structures)).toEqual(structures)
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
    'filter[0].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position or a lookup column (af, class), not "afs"',
  ])
  expect(filterProblems([{ field: 'af', gte: 0.01 }])).toEqual([
    'filter[0].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position, not "af"',
  ])
})

test('every structure of a view is checked against the same columns', () => {
  const structures = [{ filter: [{ field: 'af', gte: 0.01 }] }]
  expect(checkedStructureFilters(structures, ['af'])).toEqual(structures)
  expect(() => checkedStructureFilters(structures)).toThrow(
    'structures[0].filter[0].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position, not "af"',
  )
})

test('the predicates read per residue are every one a MolScript test cannot hold, and the columns are the ones that name no field of the view', () => {
  const filter = [
    { field: 'residue', lte: 184 },
    { field: 'af', gte: 0.01 },
    { field: 'plddt', gte: 70 },
    { field: 'chain', equal: 'A' },
    { field: 'af', lte: 0.5 },
  ]
  expect(tablePredicates(filter)).toEqual([
    { field: 'af', gte: 0.01 },
    { field: 'plddt', gte: 70 },
    { field: 'af', lte: 0.5 },
  ])
  expect(filterColumns(filter)).toEqual(['af'])
  expect(tablePredicates(undefined)).toEqual([])
})

test('a filter reads every field of the residue table, each with the tests its values take', () => {
  expect(
    filterProblems([
      { field: 'plddt', gte: 70 },
      { field: 'bFactor', lt: 80 },
      { field: 'hydrophobicity', range: [-1, 1] },
      { field: 'residueName', oneOf: ['LYS', 'ARG'] },
      { field: 'secondaryStructure', equal: 'alphaHelix' },
      { field: 'moleculeType', equal: 'protein' },
      { field: 'mappedChain', equal: 'mapped' },
      { field: 'exon', oneOf: [3, 4] },
      { field: 'plddt', valid: true },
      { field: 'hydrophobicity', valid: true },
      { field: 'exon', valid: true },
      { field: 'position', lte: 184 },
      { field: 'position', valid: true },
    ]),
  ).toEqual([])
  expect(
    filterProblems([
      { field: 'residueName', gte: 2 },
      { field: 'exon', equal: '3' },
    ]),
  ).toEqual([
    'filter[0].gte is refused: residueName is a string, so it takes equal or oneOf',
    'filter[1].equal is a number, not "3"',
  ])
})

test.each([
  ['residueName', 'residueName is never missing'],
  [
    'secondaryStructure',
    'secondaryStructure names every residue of a polymer and says nothing of a ligand',
  ],
  [
    'moleculeType',
    'moleculeType is never missing; a type Mol* cannot tell reads unknown',
  ],
  ['mappedChain', 'mappedChain is never missing'],
  ['chain', 'chain is never missing'],
])('valid is refused on %s, which is never missing', (field, reason) => {
  expect(filterProblems([{ field, valid: false }])).toEqual([
    `filter[0].valid is refused: ${reason}`,
  ])
})

test('a field of names refuses a name its reader never gives', () => {
  expect(
    filterProblems([
      { field: 'moleculeType', equal: 'ligand' },
      { field: 'mappedChain', oneOf: ['mapped', 'partner'] },
      { field: 'secondaryStructure', equal: 'helix' },
      { field: 'moleculeType', oneOf: ['protein', 'DNA', 'unknown'] },
      { field: 'residueName', equal: 'XYZ' },
    ]),
  ).toEqual([
    'filter[0].equal names "ligand", which moleculeType never reads; it reads protein, DNA, RNA, PNA, saccharide, water, ion, lipid, other, unknown',
    'filter[1].oneOf names "partner", which mappedChain never reads; it reads mapped, ligand, other',
    'filter[2].equal names "helix", which secondaryStructure never reads; it reads alphaHelix, threeTenHelix, piHelix, betaStrand, turn, bend, coil, dna, rna, carbohydrate',
  ])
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

test('a field only the color reads is refused with the reason', () => {
  expect(
    filterProblems([
      { field: 'structure', equal: 'structure-1' },
      { field: 'alignmentDomain', equal: 'PF00870' },
    ]),
  ).toEqual([
    'filter[0].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position, not "structure": structure is a color field: a structure\'s filter reads its own residues, and a mark names its structure with structure',
    'filter[1].field is one of residue, chain, plddt, bFactor, hydrophobicity, residueName, secondaryStructure, moleculeType, mappedChain, exon, position, not "alignmentDomain": alignmentDomain is a color field, which a filter does not read',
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

test('equal beside oneOf is a line of its own, not a filter problem, and a number beside text alike is none', () => {
  const filter = [
    { field: 'chain', equal: 'A', oneOf: ['A', 'B'] },
    { field: 'chain', equal: 'C', oneOf: ['A'] },
    { field: 'af', equal: 5, oneOf: ['5'] },
  ]
  expect(filterProblems(filter.slice(0, 2))).toEqual([])
  expect(filterPairLines([{ filter }], 'structures', 2)).toEqual([
    'structures[2].filter[0] writes equal "A" beside a oneOf listing it: both must pass, so the oneOf adds nothing; write equal alone',
    'structures[2].filter[1] writes equal "C" beside a oneOf not listing it: both must pass, so no value does; write one of them',
  ])
})
