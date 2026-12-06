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
import { DEPOSITED_MODEL, parseStructureTrajectory } from './structurePipeline'
import { withTemporaryMolstarPlugin } from './withTemporaryMolstarPlugin'

import type { FilterPredicate } from './residueFilter'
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
