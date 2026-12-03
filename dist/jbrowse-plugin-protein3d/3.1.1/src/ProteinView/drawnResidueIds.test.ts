// @vitest-environment jsdom
import { expect, test } from 'vitest'

import { loadCaOnly, loadPocket } from '../test_data/molstarPlugin'
import { drawnResidueIds } from './drawnResidueIds'
import loadMolstar from './loadMolstar'
import { residueKeyTest } from './residueFilter'
import { drawOnlyTableResidues } from './structurePipeline'
import { withTemporaryMolstarPlugin } from './withTemporaryMolstarPlugin'

import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

async function drawn(plugin: PluginContext, structures: Structure[]) {
  const byEntity = drawnResidueIds(plugin, await loadMolstar(), structures)
  return Object.fromEntries(
    [...byEntity].map(([entityId, ids]) => [
      entityId,
      [...ids].sort((a, b) => a - b),
    ]),
  )
}

const lys = (asym: string, entity: string) => ({
  asym,
  entity,
  residues: ['MET', 'LYS', 'ALA'],
})

test('a crystal draws its observed residues and its ligands', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadPocket(plugin)
    expect(await drawn(plugin, structures)).toEqual({
      '1': [
        23, 24, 25, 26, 27, 30, 48, 72, 73, 74, 75, 76, 77, 82, 83, 86, 109,
        110, 113, 114, 117, 154, 155,
      ],
      '3': [0],
      '4': [0],
      '5': [0],
    })
  })
})

test("a spec's chains leave the other chains undrawn", async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(
      plugin,
      [lys('A', '1'), lys('B', '2')],
      { drawChains: ['A'] },
    )
    expect(await drawn(plugin, structures)).toEqual({ '1': [1, 2, 3] })
  })
})

test('an assembly draws only its own chains', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(
      plugin,
      [lys('A', '1'), lys('B', '2')],
      {
        assemblies: [
          { id: '1', asymIds: ['B'], oligomericDetails: 'monomeric' },
        ],
        assembly: '1',
      },
    )
    expect(await drawn(plugin, structures)).toEqual({ '2': [1, 2, 3] })
  })
})

const placedOn = (labelSeqIds: number[]) => ({
  entityId: '1',
  byLabelSeqId: new Map(labelSeqIds.map(id => [id, 1])),
})

test('the residues a filter on a lookup column passes are the only ones drawn once they are placed', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const filter = [{ field: 'af', gte: 0.5 }]
    const { structures } = await loadCaOnly(
      plugin,
      [
        { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA', 'GLY'] },
        { asym: 'B', entity: '2', residues: ['MET', 'LYS'] },
      ],
      { filter },
    )
    expect(await drawn(plugin, structures)).toEqual({
      '1': [1, 2, 3, 4],
      '2': [1, 2],
    })
    const narrow = (labelSeqIds: number[]) =>
      drawOnlyTableResidues({
        plugin,
        structures: [
          {
            molstarStructure: structures[0]!,
            filter,
            table: {
              entityId: '1',
              confidence: false,
              placed: { af: placedOn(labelSeqIds) },
            },
          },
        ],
      })
    const keys = await narrow([2, 4])
    expect(await drawn(plugin, structures)).toEqual({ '1': [2, 4] })
    expect(keys.get(structures[0]!)?.size).toBe(2)
    await narrow([3])
    expect(await drawn(plugin, structures)).toEqual({ '1': [3] })
  })
})

test('a residue filter and a column filter both apply', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const filter = [
      { field: 'residue', gte: 2 },
      { field: 'af', gte: 0.5 },
    ]
    const { structures } = await loadCaOnly(
      plugin,
      [{ asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA', 'GLY'] }],
      { filter },
    )
    expect(await drawn(plugin, structures)).toEqual({ '1': [2, 3, 4] })
    await drawOnlyTableResidues({
      plugin,
      structures: [
        {
          molstarStructure: structures[0]!,
          filter,
          table: {
            entityId: '1',
            confidence: false,
            placed: { af: placedOn([1, 3]) },
          },
        },
      ],
    })
    expect(await drawn(plugin, structures)).toEqual({ '1': [3] })
  })
})

test('an AlphaFold model drawn without its low-confidence residues', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const filter = [{ field: 'plddt', gte: 70 }]
    const { structures } = await loadCaOnly(
      plugin,
      [
        {
          asym: 'A',
          entity: '1',
          residues: Array<string>(12).fill('ALA'),
          bFactors: [92, 91, 90, 85, 60, 45, 50, 88, 89, 93, 30, 20],
        },
      ],
      { filter },
    )
    expect(await drawn(plugin, structures)).toEqual({
      '1': [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    })
    await drawOnlyTableResidues({
      plugin,
      structures: [
        {
          molstarStructure: structures[0]!,
          filter,
          table: { entityId: '1', confidence: true, placed: {} },
        },
      ],
    })
    expect(await drawn(plugin, structures)).toEqual({
      '1': [1, 2, 3, 4, 8, 9, 10],
    })
  })
})

test('a narrowing that passes the same residues leaves the components as they are', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { StateSelection, StateTransforms } = await loadMolstar()
    const filter = [{ field: 'af', gte: 0.5 }]
    const { structures } = await loadCaOnly(
      plugin,
      [{ asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA', 'GLY'] }],
      { filter },
    )
    const versions = () =>
      plugin.state.data
        .select(
          StateSelection.Generators.ofTransformer(
            StateTransforms.Model.StructureComponent,
          ),
        )
        .map(cell => cell.transform.version)
    const narrow = (labelSeqIds: number[]) =>
      drawOnlyTableResidues({
        plugin,
        structures: [
          {
            molstarStructure: structures[0]!,
            filter,
            table: {
              entityId: '1',
              confidence: false,
              placed: { af: placedOn(labelSeqIds) },
            },
          },
        ],
      })
    await narrow([2, 4])
    const first = versions()
    await narrow([4, 2])
    expect(versions()).toEqual(first)
    await narrow([3])
    expect(versions()).not.toEqual(first)
    expect(await drawn(plugin, structures)).toEqual({ '1': [3] })
  })
})

test('a residue set of 200k keys builds a MolScript test', async () => {
  const { MolScriptBuilder: MS } = await loadMolstar()
  const keys = new Set(Array.from({ length: 200_000 }, (_, i) => i))
  expect(() => residueKeyTest(MS, keys)).not.toThrow()
})
