// @vitest-environment jsdom
import { createServer } from 'node:http'

import {
  StructureElement,
  StructureProperties,
} from 'molstar/lib/mol-model/structure'
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms'
import { PluginCommands } from 'molstar/lib/mol-plugin/commands'
import { StateSelection } from 'molstar/lib/mol-state'
import { expect, test, vi } from 'vitest'

import { loadCaOnly } from '../test_data/molstarPlugin'
import { caOnlyMmcif, residuesOf } from '../test_data/molstarStructure'
import { loadStructureData } from './loadStructureData'
import {
  DEPOSITED_MODEL,
  loadStructure,
  parseStructureTrajectory,
} from './structurePipeline'
import { withTemporaryMolstarPlugin } from './withTemporaryMolstarPlugin'

import type { FilterPredicate, StructureFilter } from './residueFilter'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

const chain = { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA'] }

// The load used to build a model of its own before the preset built another
// over the same Model object: a second "Model 1" in Mol*'s state tree, and a
// node whose removal would dispose the live model's custom properties.
test('a load leaves one model per model of the file', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const loaded = await loadCaOnly(plugin, [chain])
    expect(plugin.managers.structure.hierarchy.current.models).toHaveLength(1)
    expect(loaded.structures).toHaveLength(1)
    expect(loaded.model?.obj?.data).toBe(loaded.structures[0]?.model)
  })
})

// Only the first of an NMR ensemble's structures used to come back, so
// everything addressed through it reached one model in twenty.
test('an ensemble load returns every model it made', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const loaded = await loadCaOnly(plugin, [chain], { models: 4 })
    expect(plugin.managers.structure.hierarchy.current.models).toHaveLength(4)
    expect(loaded.structures).toHaveLength(4)
    expect(
      new Set(loaded.structures.flatMap(s => s.models.map(m => m.id))).size,
    ).toBe(4)
  })
})

test('a preset that builds no structure says so, and names the preset', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    vi.spyOn(
      plugin.builders.structure.hierarchy,
      'applyPreset',
    ).mockImplementation(async () => undefined)
    await expect(loadCaOnly(plugin, [chain])).rejects.toThrow(
      "No structure could be built from the structure data by Mol*'s all-models preset",
    )
  })
})

// Mol* reverts a parse that fails and resolves with no trajectory, which used
// to surface as "Cannot read properties of undefined (reading 'ref')".
test('a file with no model says so, and names the parser it tried', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await expect(
      parseStructureTrajectory({
        plugin,
        data: 'data_EMPTY\n_entry.id EMPTY\n',
      }),
    ).rejects.toThrow('No model could be read from the structure data as mmcif')
    await expect(
      parseStructureTrajectory({ plugin, data: 'not a structure\n' }),
    ).rejects.toThrow('No model could be read from the structure data as pdb')
  })
})

// A server answering every request with `status`, as AlphaFold DB answers 429
// when hit hard
async function withStatusServer(
  status: number,
  callback: (url: string) => Promise<void>,
) {
  const server = createServer((_req, res) => {
    res.writeHead(status, { 'access-control-allow-origin': '*' }).end()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' ? address?.port : undefined
  try {
    await callback(`http://127.0.0.1:${port}/AF-P04637-4-F1-model_v6.cif`)
  } finally {
    server.close()
  }
}

// Mol* reverts a failed download, and the parse after it said only "Invalid
// data cell", which reads as a broken file rather than AlphaFold DB's 429.
test('a download that fails names the url and the status', async () => {
  await withStatusServer(429, async url => {
    await withTemporaryMolstarPlugin(async plugin => {
      await expect(parseStructureTrajectory({ plugin, url })).rejects.toThrow(
        `Could not download ${url}: Download failed with status code 429`,
      )
      const { tree } = plugin.state.data
      expect(tree.children.get(tree.root.ref).size).toBe(0)
    })
  })
})

// A failed update left in the tree flags the data transaction open beside it,
// which then rolls back everything it did.
test('a failed download leaves a data transaction beside it standing', async () => {
  await withStatusServer(429, async url => {
    await withTemporaryMolstarPlugin(async plugin => {
      await plugin.dataTransaction(async () => {
        await plugin.builders.data.rawData({ data: 'kept' })
        await expect(parseStructureTrajectory({ plugin, url })).rejects.toThrow(
          'Could not download',
        )
      })
      const { tree } = plugin.state.data
      expect(tree.children.get(tree.root.ref).size).toBe(1)
    })
  })
})

// The download ran in the plugin's lane, so one stalled server froze every
// recolor, highlight and removal of the structures already open
test('a stalled download holds up neither another load nor the plugin', async () => {
  let release = () => {}
  const stalled = new Promise<void>(resolve => {
    release = resolve
  })
  const server = createServer((req, res) => {
    void (async () => {
      if (req.url === '/slow.cif') {
        await stalled
      }
      res.writeHead(200, { 'access-control-allow-origin': '*' })
      res.end(caOnlyMmcif([chain]))
    })()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' ? address?.port : undefined
  try {
    await withTemporaryMolstarPlugin(async plugin => {
      const load = (file: string) =>
        loadStructure({ plugin, url: `http://127.0.0.1:${port}/${file}` })
      const slow = load('slow.cif')
      const { structures } = await load('fast.cif')
      expect(structures).toHaveLength(1)
      await plugin.builders.data.rawData({ data: 'an edit beside it' })
      release()
      expect((await slow).structures).toHaveLength(1)
      // the state tree holds what is drawn; the fetches let go of theirs
      expect(plugin.managers.asset.assets).toHaveLength(2)
    })
  } finally {
    release()
    server.close()
  }
})

// A plugin disposed mid-load fails the clean-up too, which used to replace
// the parse's own error.
test('a clean-up that fails after a bad parse still reports the parse', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const removal = vi
      .spyOn(PluginCommands.State, 'RemoveObject')
      .mockRejectedValue(new Error('plugin disposed'))
    await expect(
      parseStructureTrajectory({ plugin, data: 'not a structure\n' }),
    ).rejects.toThrow('No model could be read from the structure data as pdb')
    removal.mockRestore()
  })
})

// A crystal's waters drew as a cloud of dots over the cartoon and the sites.
// Twelve residues make the structure medium-sized, which Mol*'s preset draws
// as polymer, ligand and water components.
test('a load builds no water component', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(plugin, [
      { asym: 'A', entity: '1', residues: Array(12).fill('ALA') },
      { asym: 'W', entity: '2', residues: ['HOH', 'HOH', 'HOH'] },
    ])
    const components = plugin.state.data
      .select(
        StateSelection.Generators.ofTransformer(
          StateTransforms.Model.StructureComponent,
        ),
      )
      .map(c => c.transform.params?.type.params)
    expect(components).toContain('polymer')
    expect(components).not.toContain('water')
  })
})

// 2HBS deposits two haemoglobin tetramers, A-D and E-H, and lists each as an
// assembly; the sickle contact lies between them, in neither assembly.
const twoTetramers = ['A', 'B', 'C', 'D'].map((asym, i) => ({
  asym,
  entity: String((i % 2) + 1),
  residues: ['VAL', 'HIS', 'LEU'],
}))
const assemblies = [
  { id: '1', asymIds: ['A', 'B'], oligomericDetails: 'dimeric' },
  { id: '2', asymIds: ['C', 'D'], oligomericDetails: 'dimeric' },
]

function chainsOf(structures: Structure[]) {
  return structures
    .flatMap(structure =>
      structure.units.map(unit =>
        StructureProperties.chain.auth_asym_id(
          StructureElement.Location.create(structure, unit, unit.elements[0]),
        ),
      ),
    )
    .sort()
}

test('a load builds the first assembly by default', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, twoTetramers, {
      assemblies,
    })
    expect(chainsOf(structures)).toEqual(['A', 'B'])
  })
})

test('the deposited model builds every chain the file holds', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, twoTetramers, {
      assemblies,
      assembly: DEPOSITED_MODEL,
    })
    expect(chainsOf(structures)).toEqual(['A', 'B', 'C', 'D'])
  })
})

test('an assembly id builds that assembly', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, twoTetramers, {
      assemblies,
      assembly: '2',
    })
    expect(chainsOf(structures)).toEqual(['C', 'D'])
  })
})

// Two helices of twelve residues each, numbered auth_seq_id 1..12, which is
// the size Mol*'s preset draws as a polymer component of its own
const helices = ['A', 'B'].map((asym, i) => ({
  asym,
  entity: String(i + 1),
  residues: Array<string>(12).fill('ALA'),
}))

/** Every residue the components draw, `chain:auth_seq_id`, in order. */
function drawnResidues(plugin: PluginContext) {
  return residuesOf(
    plugin.state.data
      .select(
        StateSelection.Generators.ofTransformer(
          StateTransforms.Model.StructureComponent,
        ),
      )
      .map(cell => cell.obj?.data as Structure | undefined),
  )
}

const everyResidue = helices.flatMap(({ asym }) =>
  Array.from({ length: 12 }, (_, i) => `${asym}:${i + 1}`),
)

test('a load with neither chains nor a filter draws every residue', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(plugin, helices)
    expect(drawnResidues(plugin)).toEqual(everyResidue)
  })
})

test('chains draws those chains whole', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(plugin, helices, { drawChains: ['B'] })
    expect(drawnResidues(plugin)).toEqual(
      everyResidue.filter(r => r.startsWith('B')),
    )
  })
})

// Under ten residues Mol*'s preset draws one atomic-detail component of
// everything, which the narrowing once kept only the ligands of
test('chains draws those chains of a peptide', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(
      plugin,
      helices.map(h => ({ ...h, residues: h.residues.slice(0, 3) })),
      { drawChains: ['B'] },
    )
    expect(drawnResidues(plugin)).toEqual(['B:1', 'B:2', 'B:3'])
  })
})

test.each([
  ['equal', { equal: 3 }, [3]],
  ['lt', { lt: 3 }, [1, 2]],
  ['lte', { lte: 3 }, [1, 2, 3]],
  ['gt', { gt: 10 }, [11, 12]],
  ['gte', { gte: 10 }, [10, 11, 12]],
  ['gte and lte', { gte: 4, lte: 6 }, [4, 5, 6]],
  ['noneOf', { noneOf: [2, 9] }, [1, 3, 4, 5, 6, 7, 8, 10, 11, 12]],
  ['oneOf', { oneOf: [2, 9] }, [2, 9]],
] satisfies [string, Omit<FilterPredicate, 'field'>, number[]][])(
  'a filter on residue %s draws the residues it names',
  async (_operator, bound, expected) => {
    await withTemporaryMolstarPlugin(async plugin => {
      await loadCaOnly(plugin, [helices[0]!], {
        filter: [{ field: 'residue', ...bound }],
      })
      expect(drawnResidues(plugin)).toEqual(expected.map(seq => `A:${seq}`))
    })
  },
)

test('a filter on chain draws only those chains', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(plugin, helices, {
      filter: [{ field: 'chain', equal: 'B' }],
    })
    expect(drawnResidues(plugin)).toEqual(
      everyResidue.filter(r => r.startsWith('B')),
    )
  })
})

test('a filter of several predicates draws what all of them pass', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(plugin, helices, {
      filter: [
        { field: 'residue', gte: 3 },
        { field: 'residue', lte: 5 },
        { field: 'chain', oneOf: ['B'] },
      ],
    })
    expect(drawnResidues(plugin)).toEqual(['B:3', 'B:4', 'B:5'])
  })
})

// CCR5's Δ32 allele frameshifts after residue 184: the figure draws the part
// the truncation leaves of one chain, beside the whole receptor
test('a filter narrows the chains chains names', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    await loadCaOnly(plugin, helices, {
      drawChains: ['B'],
      filter: [{ field: 'residue', lte: 2 }],
    })
    expect(drawnResidues(plugin)).toEqual(['B:1', 'B:2'])
  })
})

// A chain with a selenomethionine, and beside it a ligand bonded to residue 3,
// a sugar bonded to residue 8 and a zinc, each its own component in Mol*'s
// preset. The hetero groups sit on author chain `het`.
function heteroMmcif(het: string) {
  const place = (turns: number, radius: number) => {
    const angle = (turns * 100 * Math.PI) / 180
    return [radius * Math.cos(angle), radius * Math.sin(angle), 1.5 * turns]
      .map(v => v.toFixed(3))
      .join(' ')
  }
  // a backbone, since Mol* finds no bonds in a trace of CA alone
  const polymer = Array.from({ length: 12 }, (_, i) => i + 1).flatMap(seq =>
    [
      ['N', 'N', place(seq - 0.35, 1.55)],
      ['C', 'CA', place(seq, 2.3)],
      ['C', 'C', place(seq + 0.3, 1.65)],
      ['O', 'O', place(seq + 0.45, 2.1)],
    ].map(
      ([element, atom, xyz]) =>
        `${seq === 6 ? 'HETATM' : 'ATOM'} ${element} ${atom} ${seq === 6 ? 'MSE' : 'ALA'} A 1 ${seq} ${xyz} ${seq} A 1`,
    ),
  )
  const rows = [
    ...polymer,
    `HETATM C C1 LIG B 2 . ${place(3, 3.7)} 101 ${het} 1`,
    `HETATM ZN ZN ZN C 3 . 30 30 30 102 ${het} 1`,
    `HETATM C C1 NAG D 4 . ${place(8, 3.7)} 103 ${het} 1`,
  ].map((row, i) => row.replace(' ', ` ${i + 1} `))
  return `data_HET
loop_
_entity.id
_entity.type
_entity.pdbx_description
1 polymer protein
2 non-polymer ligand
3 non-polymer 'ZINC ION'
4 branched sugar
loop_
_chem_comp.id
_chem_comp.type
_chem_comp.name
_chem_comp.mon_nstd_flag
ALA 'L-peptide linking' ALANINE y
MSE 'L-peptide linking' SELENOMETHIONINE n
LIG non-polymer LIGAND .
ZN non-polymer 'ZINC ION' .
NAG 'D-saccharide, beta linking' NAG .
loop_
_struct_conn.id
_struct_conn.conn_type_id
_struct_conn.ptnr1_label_asym_id
_struct_conn.ptnr1_label_comp_id
_struct_conn.ptnr1_label_seq_id
_struct_conn.ptnr1_label_atom_id
_struct_conn.ptnr1_auth_asym_id
_struct_conn.ptnr1_auth_comp_id
_struct_conn.ptnr1_auth_seq_id
_struct_conn.ptnr2_label_asym_id
_struct_conn.ptnr2_label_comp_id
_struct_conn.ptnr2_label_seq_id
_struct_conn.ptnr2_label_atom_id
_struct_conn.ptnr2_auth_asym_id
_struct_conn.ptnr2_auth_comp_id
_struct_conn.ptnr2_auth_seq_id
_struct_conn.ptnr1_symmetry
_struct_conn.ptnr2_symmetry
_struct_conn.pdbx_dist_value
_struct_conn.pdbx_value_order
covale1 covale A ALA 3 CA A ALA 3 B LIG . C1 ${het} LIG 101 1_555 1_555 1.4 sing
covale2 covale A ALA 8 CA A ALA 8 D NAG . C1 ${het} NAG 103 1_555 1_555 1.4 sing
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
${rows.join('\n')}
`
}

/** What each of the preset's components draws, by its static type */
async function componentsOf(het: string, filter?: StructureFilter) {
  return withTemporaryMolstarPlugin(async plugin => {
    await loadStructure({ plugin, data: heteroMmcif(het), filter })
    return Object.fromEntries(
      plugin.state.data
        .select(
          StateSelection.Generators.ofTransformer(
            StateTransforms.Model.StructureComponent,
          ),
        )
        .map(cell => [
          cell.transform.tags
            ?.find(t => t.startsWith('structure-component-static-'))
            ?.replace('structure-component-static-', ''),
          residuesOf([cell.obj?.data as Structure | undefined]),
        ]),
    )
  })
}

// Each was widened to every ligand, ion and sugar at once, which drew them all
// three times over and dropped the sticks of modified and bonded residues
test('a filter leaves each component the residues of its own kind', async () => {
  const whole = await componentsOf('A')
  expect(whole).toMatchObject({
    ligand: ['A:3', 'A:101'],
    'non-standard': ['A:6'],
    branched: ['A:8', 'A:103'],
    ion: ['A:102'],
  })
  expect(await componentsOf('A', [{ field: 'chain', equal: 'A' }])).toEqual(
    whole,
  )
})

test('a ligand or sugar left out takes its bonded residues with it', async () => {
  const { polymer, ...rest } = await componentsOf('H', [
    { field: 'chain', equal: 'A' },
  ])
  expect(polymer).toHaveLength(12)
  expect(rest).toEqual({
    ligand: [],
    'non-standard': ['A:6'],
    branched: [],
    ion: [],
  })
})

test('a load lists the assemblies and which one is the whole model', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const loaded = await loadStructureData({
      structure: {
        data: caOnlyMmcif(twoTetramers, {
          assemblies: [
            ...assemblies,
            {
              id: '3',
              asymIds: ['A', 'B', 'C', 'D'],
              oligomericDetails: 'tetrameric',
            },
          ],
        }),
        assembly: '2',
      },
      plugin,
    })
    expect(loaded.assembly).toBe('2')
    expect(loaded.assemblies).toEqual([
      { id: '1', oligomericDetails: 'dimeric', wholeModel: false },
      { id: '2', oligomericDetails: 'dimeric', wholeModel: false },
      { id: '3', oligomericDetails: 'tetrameric', wholeModel: true },
    ])
  })
})
