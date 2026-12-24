import { expect, test } from 'vitest'

import {
  caOnlyMmcif,
  parseMmcif,
  parseStructure,
} from '../test_data/molstarStructure'
import {
  residueColorValues,
  residueTexts,
  residuesPassing,
} from './residueSelection'

import type { FieldPredicate } from './fieldPredicates'
import type { ResidueTable } from './residueSelection'
import type { Structure } from 'molstar/lib/mol-model/structure'

// An AlphaFold-like model: chain A, the mapped protein, with pLDDT in its
// B-factors and an unknown residue at 5; chain B, a partner; chain C, a
// ligand
const model = await parseStructure([
  {
    asym: 'A',
    entity: '1',
    residues: ['MET', 'LYS', 'VAL', 'ALA', 'UNK', 'LEU'],
    bFactors: [95, 88, 72, 64, 40, 91],
  },
  {
    asym: 'B',
    entity: '2',
    residues: ['GLY', 'ARG', 'GLY'],
    bFactors: [30, 80, 75],
  },
  { asym: 'C', entity: '3', residues: ['MOV'], bFactors: [99] },
])

const CONFIDENT: ResidueTable = { entityId: '1', confidence: true, placed: {} }

/** The residues a key set names, as `chain:auth_seq_id`, in order. */
function labelsOf(structure: Structure, keys: ReadonlySet<number>) {
  const { residues, chains, residueAtomSegments, chainAtomSegments } =
    structure.model.atomicHierarchy
  return [...keys]
    .map(key => {
      const chain = chainAtomSegments.index[residueAtomSegments.offsets[key]!]!
      return `${chains.auth_asym_id.value(chain)}:${residues.auth_seq_id.value(key)}`
    })
    .sort()
}

async function passing(
  filter: FieldPredicate[],
  table: ResidueTable = CONFIDENT,
) {
  return labelsOf(model, await residuesPassing(model, filter, table))
}

test('an AlphaFold model drawn without its low-confidence residues keeps those of pLDDT 70 or more', async () => {
  expect(await passing([{ field: 'plddt', gte: 70 }])).toEqual([
    'A:1',
    'A:2',
    'A:3',
    'A:6',
    'B:2',
    'B:3',
    'C:1',
  ])
})

test('pLDDT reads nothing on a structure whose B-factors are not confidence, so it passes no residue', async () => {
  expect(
    await passing([{ field: 'plddt', gte: 0 }], {
      ...CONFIDENT,
      confidence: false,
    }),
  ).toEqual([])
  expect(
    await passing([{ field: 'bFactor', gte: 90 }], {
      ...CONFIDENT,
      confidence: false,
    }),
  ).toEqual(['A:1', 'A:6', 'C:1'])
})

test('a field of the residue itself reads every chain, not only the mapped one', async () => {
  expect(
    await passing([{ field: 'residueName', oneOf: ['GLY', 'LYS'] }]),
  ).toEqual(['A:2', 'B:1', 'B:3'])
  expect(
    await passing([
      { field: 'chain', equal: 'B' },
      { field: 'residue', gte: 2 },
    ]),
  ).toEqual(['B:2', 'B:3'])
})

test('hydrophobicity says nothing of a ligand, and gives an unknown residue no value', async () => {
  expect(await passing([{ field: 'hydrophobicity', gte: 1.8 }])).toEqual([
    'A:1',
    'A:3',
    'A:4',
    'A:6',
  ])
  expect(await passing([{ field: 'hydrophobicity', valid: false }])).toEqual([
    'A:5',
  ])
})

test('mappedChain reads the mapped entity, ligands and the rest', async () => {
  expect(await passing([{ field: 'mappedChain', equal: 'mapped' }])).toEqual([
    'A:1',
    'A:2',
    'A:3',
    'A:4',
    'A:5',
    'A:6',
  ])
  expect(
    await passing([{ field: 'mappedChain', equal: 'mapped' }], {
      ...CONFIDENT,
      entityId: '2',
    }),
  ).toEqual(['B:1', 'B:2', 'B:3'])
  expect(await passing([{ field: 'moleculeType', equal: 'protein' }])).toEqual(
    await passing([{ field: 'chain', oneOf: ['A', 'B'] }]),
  )
})

const placed = (values: [number, number | string][]) => ({
  entityId: '1',
  byLabelSeqId: new Map<number, number | string>(values),
})

test('a placed field reads the mapped entity alone, and a residue it gives no value passes only valid: false', async () => {
  const table = {
    ...CONFIDENT,
    placed: {
      af: placed([
        [1, 0.02],
        [2, 0.001],
        [3, 0.5],
        [4, 0.3],
      ]),
      exon: placed([
        [1, 1],
        [2, 1],
        [3, 2],
        [4, 3],
        [5, 3],
      ]),
    },
  }
  expect(await passing([{ field: 'af', gte: 0.01 }], table)).toEqual([
    'A:1',
    'A:3',
    'A:4',
  ])
  expect(await passing([{ field: 'af', valid: false }], table)).toEqual([
    'A:5',
    'A:6',
  ])
  expect(
    await passing(
      [
        { field: 'exon', gte: 2 },
        { field: 'af', gte: 0.01 },
        { field: 'plddt', gte: 70 },
      ],
      table,
    ),
  ).toEqual(['A:3'])
})

test('a placed field that placed nothing passes no residue, valid: false included', async () => {
  expect(await passing([{ field: 'af', valid: false }])).toEqual([])
  expect(
    await passing([{ field: 'exon', valid: false }], {
      ...CONFIDENT,
      placed: { exon: placed([]) },
    }),
  ).toEqual([])
})

test('secondary structure reads what the color reads: a polymer residue a type, a ligand nothing', async () => {
  const typed = await passing([
    {
      field: 'secondaryStructure',
      oneOf: [
        'alphaHelix',
        'threeTenHelix',
        'piHelix',
        'betaStrand',
        'turn',
        'bend',
        'coil',
      ],
    },
  ])
  expect(typed).toEqual(await passing([{ field: 'chain', oneOf: ['A', 'B'] }]))
})

// three alanines whose N and CA carry different B-factors: the cartoon colors
// each by its CA, the trace atom
const backboneB = [
  [29, 31],
  [31, 29],
  [10, 10],
]
const nAndCa = await parseMmcif(`data_NCA
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_entity_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.auth_seq_id
_atom_site.auth_asym_id
_atom_site.pdbx_PDB_model_num
_atom_site.B_iso_or_equiv
${backboneB
  .flatMap(([n, ca], i) => [
    `ATOM ${2 * i + 1} N N ALA A 1 ${i + 1} ${3.8 * i} 1.0 0.0 ${i + 1} A 1 ${n}`,
    `ATOM ${2 * i + 2} C CA ALA A 1 ${i + 1} ${3.8 * i + 1.2} 0.0 0.0 ${i + 1} A 1 ${ca}`,
  ])
  .join('\n')}
`)

test('a per-atom field reads the trace atom the cartoon colors by, in the filter and in a mark’s scale', async () => {
  const keys = await residuesPassing(
    nAndCa,
    [{ field: 'bFactor', lt: 30 }],
    CONFIDENT,
  )
  expect(labelsOf(nAndCa, keys)).toEqual(['A:2', 'A:3'])
  const all = await residuesPassing(
    nAndCa,
    [{ field: 'chain', equal: 'A' }],
    CONFIDENT,
  )
  expect(
    (await residueColorValues(nAndCa, all, 'bFactor', CONFIDENT)).numbers,
  ).toEqual([31, 29, 10])
})

test('residueCitation is the residue as a paper cites it, its one letter and author number, a modified residue by its parent', async () => {
  // 1TUP's chains start at author residue 94; selenomethionine is MSE
  const cited = await parseStructure([
    {
      asym: 'A',
      entity: '1',
      residues: ['SER', 'SER', 'SER', 'VAL', 'PRO', 'MSE', 'ARG'],
      canonical: 'SSSVPMR',
      authFrom: 94,
    },
    { asym: 'C', entity: '2', residues: ['ZN'] },
  ])
  const table: ResidueTable = { entityId: '1', confidence: false, placed: {} }
  const every = await residuesPassing(
    cited,
    [{ field: 'residue', gte: 0 }],
    table,
  )
  expect(
    (await residueTexts(cited, every, 'residueCitation', table)).map(
      ([, text]) => text,
    ),
  ).toEqual(['S94', 'S95', 'S96', 'V97', 'P98', 'M99', 'R100'])
  expect(
    labelsOf(
      cited,
      await residuesPassing(
        cited,
        [{ field: 'residueCitation', oneOf: ['M99', 'R100', 'R248'] }],
        table,
      ),
    ),
  ).toEqual(['A:100', 'A:99'])
  expect(
    (await residueColorValues(cited, every, 'residueCitation', table)).observed,
  ).toEqual(['S94', 'S95', 'S96', 'V97', 'P98', 'M99', 'R100'])
})

test('a column keyed by site passes the residues it names on any chain, and its missing ones by valid: false, never a ligand', async () => {
  const table: ResidueTable = {
    ...CONFIDENT,
    placed: {
      part: {
        bySite: new Map([
          ['A:2', 'contact'],
          ['B:2', 'contact'],
          ['B:3', 'far'],
        ]),
      },
    },
  }
  expect(await passing([{ field: 'part', equal: 'contact' }], table)).toEqual([
    'A:2',
    'B:2',
  ])
  expect(await passing([{ field: 'part', valid: false }], table)).toEqual([
    'A:1',
    'A:3',
    'A:4',
    'A:5',
    'A:6',
    'B:1',
  ])
})

test('valid: false passes a whole structure the values by site are not for, and nothing where they all miss it', async () => {
  const none = [{ field: 'part', valid: false }]
  const table = (missed: boolean) => ({
    ...CONFIDENT,
    placed: { part: { bySite: new Map<string, string>(), missed } },
  })
  const drawn = await passing(none, table(false))
  expect(drawn).toHaveLength(9)
  expect(drawn).not.toContain('C:1')
  expect(await passing([{ field: 'part', valid: true }], table(false))).toEqual(
    [],
  )
  expect(await passing(none, table(true))).toEqual([])
})

test("a default is the polymer residue's alone where a ligand shares its number, and a value named is both's", async () => {
  const docked = await parseMmcif(
    caOnlyMmcif([
      { asym: 'A', entity: '1', residues: ['MET', 'LYS'] },
      { asym: 'C', entity: '3', residues: ['MOV'] },
    ]).replace(/(MOV C 3 .*) C 1$/m, '$1 A 1'),
  )
  const passed = async (filled: string[]) =>
    labelsOf(
      docked,
      await residuesPassing(docked, [{ field: 'part', equal: 'y' }], {
        ...CONFIDENT,
        placed: {
          part: {
            bySite: new Map([
              ['A:1', 'y'],
              ['A:2', 'x'],
            ]),
            filled: new Set(filled),
          },
        },
      }),
    )
  expect(await passed(['A:1'])).toEqual(['A:1'])
  expect(await passed([])).toEqual(['A:1', 'A:1'])
})
