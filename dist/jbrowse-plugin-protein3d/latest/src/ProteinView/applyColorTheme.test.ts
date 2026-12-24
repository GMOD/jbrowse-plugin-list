// @vitest-environment jsdom
import {
  StructureElement,
  StructureProperties as SP,
} from 'molstar/lib/mol-model/structure'
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms'
import { StateSelection } from 'molstar/lib/mol-state'
import { Color } from 'molstar/lib/mol-util/color'
import { expect, test } from 'vitest'

import { colorSettingOf } from '../test_data/colorSetting'
import { hostDeal } from '../test_data/hostDeal'
import { loadCaOnly, loadPocket } from '../test_data/molstarPlugin'
import { parseStructure } from '../test_data/molstarStructure'
import { applyColorTheme, drawsUnvaluedResidue } from './applyColorTheme'
import { cssPainterOf } from './color/paint'
import { PROTEIN_COLOR_THEME_PROVIDERS } from './color/proteinColorTheme'
import { resolvedColor, viewPresets } from './color/resolve'
import { registerColorThemes } from './colorThemes'
import {
  registerConfidence,
  registerPlacedValues,
  registerStructureId,
} from './placedValueRegistry'
import { residueSites } from './residueSites'
import { withTemporaryMolstarPlugin } from './withTemporaryMolstarPlugin'

import type { ResolvedColor } from './color/resolve'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

const chain = { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA'] }

// every representation in the plugin, as the color theme it carries
function themes(plugin: PluginContext) {
  return plugin.state.data
    .select(
      StateSelection.Generators.ofTransformer(
        StateTransforms.Representation.StructureRepresentation3D,
      ),
    )
    .map(cell => cell.transform.params?.colorTheme)
}

function recolor(
  plugin: PluginContext,
  color: unknown,
  structures: Parameters<typeof applyColorTheme>[0]['structures'],
) {
  const setting = colorSettingOf(color)
  return applyColorTheme({
    plugin,
    setting,
    presets: viewPresets(setting),
    structures,
  })
}

test('paints every loaded structure through the one theme, its own where Mol* computes a property', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const a = await loadCaOnly(plugin, [chain])
    const b = await loadCaOnly(plugin, [chain])
    const loaded = [...a.structures, ...b.structures].map(molstarStructure => ({
      molstarStructure,
    }))
    await recolor(plugin, { field: 'secondaryStructure' }, loaded)
    expect(new Set(themes(plugin).map(t => t?.name))).toEqual(
      new Set(['protein-color-secondary-structure']),
    )
    await recolor(plugin, { field: 'hydrophobicity' }, loaded)
    expect(new Set(themes(plugin).map(t => t?.name))).toEqual(
      new Set(['protein-color']),
    )
  })
})

test('gives each structure its own mapped chain', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const a = await loadCaOnly(plugin, [chain])
    const b = await loadCaOnly(plugin, [chain])
    await recolor(plugin, { field: 'mappedChain' }, [
      { molstarStructure: a.structures[0]!, entityId: '1' },
      { molstarStructure: b.structures[0]!, entityId: '3' },
    ])
    expect(themes(plugin).map(t => t?.params?.entityId)).toEqual(['1', '3'])
  })
})

test("no field puts each representation's own default theme back", async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, [chain])
    const loaded = structures.map(molstarStructure => ({ molstarStructure }))
    const [original] = themes(plugin)
    await recolor(plugin, { field: 'secondaryStructure' }, loaded)
    await recolor(plugin, {}, loaded)
    expect(themes(plugin)).toEqual([original])
  })
})

// An NMR ensemble loads as one Mol* structure per model. Recoloring only the
// first left the other models on the preset's per-model colors, so on a
// 20-model entry a chosen scheme looked as if it had not applied.
test('recolors every model of an ensemble', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, [chain], { models: 4 })
    await recolor(
      plugin,
      { field: 'chain' },
      structures.map(molstarStructure => ({ molstarStructure })),
    )
    const names = themes(plugin).map(t => t?.name)
    expect(names).toHaveLength(4)
    expect(new Set(names)).toEqual(new Set(['protein-color']))
  })
})

// Mol* publishes its structure hierarchy only on some state events and on none
// while a data transaction is open anywhere in the plugin. Found through it, a
// structure loaded meanwhile was skipped and kept its old colors.
test('recolors a structure the published hierarchy has not caught up with', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    await plugin.dataTransaction(async () => {
      const { structures } = await loadCaOnly(plugin, [chain])
      await recolor(
        plugin,
        { field: 'chain' },
        structures.map(molstarStructure => ({ molstarStructure })),
      )
    })
    expect(themes(plugin).map(t => t?.name)).toEqual(['protein-color'])
  })
})

test('skips a structure molstar no longer holds', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const gone = await loadCaOnly(plugin, [chain])
    await plugin.clear()
    const kept = await loadCaOnly(plugin, [chain])
    await recolor(
      plugin,
      { field: 'chain' },
      [...gone.structures, ...kept.structures].map(molstarStructure => ({
        molstarStructure,
      })),
    )
    expect(themes(plugin).map(t => t?.name)).toEqual(['protein-color'])
  })
})

test('answers what it painted, the chains dealt over every structure as a host track deals them', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const a = await loadCaOnly(plugin, [{ ...chain, asym: 'B' }])
    const b = await loadCaOnly(plugin, [chain])
    const painted = await recolor(
      plugin,
      { field: 'chain' },
      [...a.structures, ...b.structures].map(molstarStructure => ({
        molstarStructure,
      })),
    )
    expect(painted).toMatchObject({
      kind: 'field',
      field: 'chain',
      paint: {
        keyed: ['B', 'A'],
        colors: Object.fromEntries(hostDeal(['A', 'B'])),
      },
    })
  })
})

test('names the structures that draw a residue the field defines but gives no value', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const known = await loadCaOnly(plugin, [chain])
    const unknown = await loadCaOnly(plugin, [
      { asym: 'A', entity: '1', residues: ['MET', 'UNK'] },
    ])
    const loaded = [...known.structures, ...unknown.structures].map(
      molstarStructure => ({ molstarStructure }),
    )
    const hydrophobicity = await recolor(
      plugin,
      { field: 'hydrophobicity' },
      loaded,
    )
    expect(hydrophobicity?.unvalued).toEqual(new Set(unknown.structures))
    const chained = await recolor(plugin, { field: 'chain' }, loaded)
    expect(chained?.unvalued).toEqual(new Set())
  })
})

test('leaves it to the key of a field with a color of its own for a residue with no value', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, [
      { asym: 'A', entity: '1', residues: ['MET', 'UNK'] },
    ])
    const painted = await recolor(
      plugin,
      {
        encoding: {
          color: {
            field: 'hydrophobicity',
            scale: { invalid: '#d9dde3' },
          },
        },
      },
      structures.map(molstarStructure => ({ molstarStructure })),
    )
    expect(painted?.unvalued).toEqual(new Set())
  })
})

test('the structure field gives each structure the color of its id, whatever the order', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const a = await loadCaOnly(plugin, [chain])
    const b = await loadCaOnly(plugin, [chain])
    const setting = colorSettingOf({ field: 'structure' })
    const presets = viewPresets(setting, {
      structures: [
        { id: 'one', label: '1TUP' },
        { id: 'two', label: 'AF-P04637' },
      ],
    })
    const loaded = [
      { molstarStructure: a.structures[0]!, structureId: 'one' },
      { molstarStructure: b.structures[0]!, structureId: 'two' },
    ]
    const paint = async (structures: typeof loaded) => {
      const painted = await applyColorTheme({
        plugin,
        setting,
        presets,
        structures,
      })
      return painted?.kind === 'field' && painted.paint.type === 'ordinal'
        ? painted.paint
        : undefined
    }
    const inOrder = await paint(loaded)
    const reordered = await paint(loaded.toReversed())
    expect(inOrder?.keyed).toEqual(['one', 'two'])
    expect(inOrder?.names).toEqual({ one: '1TUP', two: 'AF-P04637' })
    expect(inOrder?.colors.one).not.toBe(inOrder?.colors.two)
    expect(reordered?.colors).toEqual(inOrder?.colors)
    const removed = await paint(loaded.slice(1))
    expect(removed?.keyed).toEqual(['two'])
    expect(removed?.colors.two).toBe(inOrder?.colors.two)
  })
})

test('paints each residue the color of the structure it belongs to', async () => {
  const first = await parseStructure(chains)
  const second = await parseStructure(chains)
  const unregistered = await parseStructure(chains)
  registerStructureId(first, 'one')
  registerStructureId(second, 'two')
  const resolved = resolvedOf(
    { field: 'structure' },
    { observed: ['one', 'two'] },
  )!
  const colors = (structure: Structure) =>
    new Set(Object.values(colorByResidue(structure, resolved)))
  expect(colors(first)).toHaveProperty('size', 1)
  expect(colors(second)).toHaveProperty('size', 1)
  expect(colors(first)).not.toEqual(colors(second))
  expect(colors(unregistered)).toEqual(new Set(['#cccccc']))
})

const chains = [
  { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'VAL', 'ALA'] },
  { asym: 'B', entity: '2', residues: ['GLY', 'GLY'] },
]

// `${asym}${label_seq_id}` → the color the theme gives that residue
function colorByResidue(structure: Structure, resolved: ResolvedColor) {
  const provider = PROTEIN_COLOR_THEME_PROVIDERS[0]!
  const theme = provider.factory(
    { structure },
    {
      ...provider.defaultValues,
      ...(resolved.kind === 'field'
        ? { field: resolved.field, paint: resolved.paint }
        : {}),
      entityId: '1',
    },
  )
  if (!('color' in theme)) {
    throw new Error(`expected a location theme, got ${theme.granularity}`)
  }
  const byResidue: Record<string, string> = {}
  const l = StructureElement.Location.create(structure)
  for (const unit of structure.units) {
    l.unit = unit
    for (const element of Array.from(unit.elements)) {
      l.element = element
      byResidue[`${SP.chain.label_asym_id(l)}${SP.residue.label_seq_id(l)}`] =
        Color.toHexStyle(theme.color(l, false))
    }
  }
  return byResidue
}

function resolvedOf(color: unknown, values = {}) {
  const setting = colorSettingOf(color)
  return resolvedColor(setting, viewPresets(setting), values)
}

test('invalid paints a mapped residue with no value; another chain keeps its fixed grey', async () => {
  const structure = await parseStructure(chains)
  registerPlacedValues('color', structure, {
    entityId: '1',
    byLabelSeqId: new Map([
      [1, 'Residue 12'],
      [3, 'Switch II'],
    ]),
  })
  const resolved = resolvedOf(
    {
      encoding: {
        color: {
          field: 'value',
          scale: {
            type: 'ordinal',
            domain: ['Residue 12', 'Switch II'],
            range: ['#d1007a', '#3f8fa6'],
            invalid: '#d9dde3',
          },
        },
      },
      transform: [
        {
          type: 'lookup',
          from: { values: { 12: 'Residue 12', 60: 'Switch II' } },
        },
      ],
    },
    { observed: ['Residue 12', 'Switch II'] },
  )
  expect(colorByResidue(structure, resolved!)).toEqual({
    A1: '#d1007a',
    A2: '#d9dde3',
    A3: '#3f8fa6',
    A4: '#d9dde3',
    B1: '#cccccc',
    B2: '#cccccc',
  })
})

test('hydrophobicity paints amino acids by Kyte-Doolittle and the mapped chain its three levels', async () => {
  const structure = await parseStructure(chains)
  const resolved = resolvedOf({ field: 'hydrophobicity' })!
  const kd = resolved.kind === 'field' ? cssPainterOf(resolved.paint) : String
  expect(colorByResidue(structure, resolved)).toEqual({
    A1: kd(1.9),
    A2: kd(-3.9),
    A3: kd(4.2),
    A4: kd(1.8),
    B1: kd(-0.4),
    B2: kd(-0.4),
  })
  expect(
    colorByResidue(structure, resolvedOf({ field: 'mappedChain' })!),
  ).toEqual({
    A1: '#377eb8',
    A2: '#377eb8',
    A3: '#377eb8',
    A4: '#377eb8',
    B1: '#cccccc',
    B2: '#cccccc',
  })
})

test('residue paints N to C over the polymers’ author numbers by default', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, chains)
    const painted = await recolor(
      plugin,
      { field: 'residue' },
      structures.map(molstarStructure => ({ molstarStructure })),
    )
    expect(painted).toMatchObject({
      kind: 'field',
      field: 'residue',
      title: 'Residue number',
      paint: { type: 'ramp', domainMin: 1, domainMax: 4 },
    })
    const byResidue = colorByResidue(structures[0]!, painted!)
    const ramp =
      painted?.kind === 'field' ? cssPainterOf(painted.paint) : String
    expect(byResidue).toEqual({
      A1: ramp(1),
      A2: ramp(2),
      A3: ramp(3),
      A4: ramp(4),
      B1: ramp(1),
      B2: ramp(2),
    })
    expect(byResidue.A1).not.toBe(byResidue.A4)
  })
})

test('a ramp of placed values keys its grey while a drawn residue of the mapped entity has none', () => {
  const placedValues = {
    entityId: '1',
    byLabelSeqId: new Map([1, 2, 3].map(id => [id, 0.5])),
  }
  const drawn = (byEntity: Record<string, number[]>) =>
    new Map(Object.entries(byEntity).map(([id, ids]) => [id, new Set(ids)]))
  expect(
    drawsUnvaluedResidue([
      { placedValues, drawn: drawn({ '1': [1, 2, 3, 4] }) },
    ]),
  ).toBe(true)
  expect(
    drawsUnvaluedResidue([
      { placedValues, drawn: drawn({ '1': [1, 2, 3], '2': [1] }) },
    ]),
  ).toBe(false)
})

test('numbers a field places paint through an ordinal scale, each its own color', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, [chain])
    const painted = await recolor(
      plugin,
      {
        encoding: { color: { field: 'cluster', scale: { type: 'ordinal' } } },
        transform: [
          {
            type: 'lookup',
            from: { values: { 1: 1, 2: 2 } },
            as: 'cluster',
          },
        ],
      },
      structures.map(molstarStructure => ({
        molstarStructure,
        placedValues: {
          entityId: '1',
          byLabelSeqId: new Map([
            [1, 1],
            [2, 2],
          ]),
        },
      })),
    )
    expect(painted).toMatchObject({
      paint: { keyed: ['1', '2'], colors: { 1: '#4e79a7', 2: '#f28e2c' } },
    })
  })
})

test('pLDDT reads nothing on a structure whose B-factors are no confidence', async () => {
  const structure = await parseStructure(chains)
  const resolved = resolvedOf({
    encoding: { color: { field: 'plddt', scale: { invalid: '#000000' } } },
  })!
  registerConfidence(structure, false)
  expect(new Set(Object.values(colorByResidue(structure, resolved)))).toEqual(
    new Set(['#cccccc']),
  )
  registerConfidence(structure, true)
  expect(new Set(Object.values(colorByResidue(structure, resolved)))).toEqual(
    new Set(['#000000']),
  )
})

test('values keyed by site paint each copy of a protein and the DNA beside it their own, and a residue they leave out the invalid color', async () => {
  const structure = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'LYS'], authFrom: 94 },
    { asym: 'B', entity: '1', residues: ['MET', 'LYS'], authFrom: 94 },
    { asym: 'E', entity: '2', residues: ['DA', 'DT'] },
  ])
  const resolved = resolvedOf(
    {
      encoding: {
        color: {
          field: 'part',
          scale: {
            domain: ['one', 'two', 'dna'],
            range: ['#ff0000', '#00ff00', '#0000ff'],
            invalid: '#123456',
          },
        },
      },
      transform: [
        {
          type: 'lookup',
          from: { key: 'site', values: { 'A:94': 'one' } },
          as: 'part',
        },
      ],
    },
    { observed: ['one', 'two', 'dna'] },
  )!
  registerPlacedValues('color', structure, {
    bySite: new Map([
      ['A:94', 'one'],
      ['B:94', 'two'],
      ['E:2', 'dna'],
    ]),
  })
  expect(colorByResidue(structure, resolved)).toEqual({
    A1: '#ff0000',
    A2: '#123456',
    B1: '#00ff00',
    B2: '#123456',
    E1: '#123456',
    E2: '#0000ff',
  })
})

test('values keyed by site leave a ligand they do not name out of the key, and key the grey of a polymer residue they do not', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structure } = await loadPocket(plugin)
    const sites = residueSites([structure])
    const polymer = [...sites].filter(([, isPolymer]) => isPolymer)
    expect(polymer.length).toBeLessThan(sites.size)
    const paint = (named: typeof polymer) =>
      recolor(
        plugin,
        {
          encoding: { color: { field: 'n' } },
          transform: [
            {
              type: 'lookup',
              from: { key: 'site', values: { 'A:9': 1 } },
              as: 'n',
            },
          ],
        },
        [
          {
            molstarStructure: structure,
            placedValues: {
              bySite: new Map(named.map(([site], i) => [site, i])),
            },
          },
        ],
      )
    expect((await paint(polymer))?.unvalued?.size).toBe(0)
    expect((await paint(polymer.slice(1)))?.unvalued?.size).toBe(1)
  })
})
