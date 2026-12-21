// @vitest-environment jsdom
import { OrderedSet } from 'molstar/lib/mol-data/int'
import {
  Structure,
  StructureElement,
  StructureProperties,
} from 'molstar/lib/mol-model/structure'
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms'
import { StateSelection } from 'molstar/lib/mol-state'
import { Color } from 'molstar/lib/mol-util/color'
import { expect, test } from 'vitest'

import { colorSettingOf } from '../test_data/colorSetting'
import { loadCaOnly, loadPocket } from '../test_data/molstarPlugin'
import { residuesOf } from '../test_data/molstarStructure'
import { PROTEIN_COLOR_THEME_PROVIDERS } from './color/proteinColorTheme'
import { viewPresets } from './color/resolve'
import { registerColorThemes } from './colorThemes'
import loadMolstar from './loadMolstar'
import {
  RESIDUE_MARKS_TAG,
  syncResidueMarks,
  unmatchedMarkNotices,
} from './residueMarks'
import { residueTexts, residuesPassing } from './residueSelection'
import { parseSite } from './residueSpec'
import { residueLabels } from './residueTextRepresentation'
import { structureRootCell } from './structureCells'
import { withTemporaryMolstarPlugin } from './withTemporaryMolstarPlugin'

import type { FilterMark, MarkTable } from './residueMarks'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

test('a whole chain parses as chain:*', () => {
  expect(parseSite('G:*')).toEqual({ kind: 'chain', chain: 'G' })
  expect(parseSite('G')).toEqual({ kind: 'component', compId: 'G' })
})

test('a cartoon mark of a chain draws that chain as a cartoon in its color', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structure } = await loadPocket(plugin)
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: [structure] }],
      marks: [
        {
          site: 'A:*',
          mark: 'cartoon',
          encoding: { color: { value: '#2a9d8f' } },
        },
      ],
    })
    const [representation] = plugin.state.data.select(
      StateSelection.Generators.root
        .subtree()
        .withTag(RESIDUE_MARKS_TAG)
        .withTransformer(
          StateTransforms.Representation.StructureRepresentation3D,
        ),
    )
    const params = representation?.transform.params
    expect(params?.type.name).toBe('cartoon')
    expect(params?.colorTheme.params.value).toBe(Color.fromHexStyle('#2a9d8f'))
    expect(representation?.obj?.data.repr.renderObjects.length).toBeGreaterThan(
      0,
    )
  })
})

test("a mark's size multiplies its geometry's own, and no size draws as before", async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structure } = await loadPocket(plugin)
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: [structure] }],
      marks: [
        { site: 'A:12', mark: 'sphere' },
        { site: 'A:12', mark: 'stick' },
        { site: 'A:*', mark: 'cartoon' },
        { site: 'A:12', mark: 'sphere', encoding: { size: { value: 0.5 } } },
        { site: 'A:12', mark: 'stick', encoding: { size: { value: 0.5 } } },
        { site: 'A:*', mark: 'cartoon', encoding: { size: { value: 2 } } },
      ],
      labels: false,
    })
    const drawn = plugin.state.data
      .select(
        StateSelection.Generators.root
          .subtree()
          .withTag(RESIDUE_MARKS_TAG)
          .withTransformer(
            StateTransforms.Representation.StructureRepresentation3D,
          ),
      )
      .map(cell => cell.transform.params?.type)
    expect(drawn.map(type => [type?.name, type?.params.sizeFactor])).toEqual([
      ['spacefill', 1],
      ['ball-and-stick', 0.35],
      ['cartoon', 0.45],
      ['spacefill', 0.5],
      ['ball-and-stick', 0.175],
      ['cartoon', 0.9],
    ])
    expect(drawn[4]?.params.sizeAspectRatio).toBe(0.7)
  })
})

test("a stick mark of a site's side chain draws it out of the CA, as a filter mark's does", async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structure } = await loadPocket(plugin)
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: [structure] }],
      marks: [
        { site: 'A:12', mark: { type: 'stick', atoms: 'sidechain' } },
        { site: 'A:12', mark: 'stick' },
      ],
      labels: false,
    })
    const atoms = plugin.state.data
      .select(
        StateSelection.Generators.root
          .subtree()
          .withTag(RESIDUE_MARKS_TAG)
          .withTransformer(StateTransforms.Model.StructureComponent),
      )
      .map(cell => {
        const drawn = cell.obj?.data
        const names: string[] = []
        if (drawn instanceof Structure) {
          const l = StructureElement.Location.create(drawn)
          for (const unit of drawn.units) {
            l.unit = unit
            OrderedSet.forEach(unit.elements, element => {
              l.element = element
              names.push(StructureProperties.atom.label_atom_id(l))
            })
          }
        }
        return names
      })
    expect(atoms).toEqual([
      ['CA', 'CB', 'SG'],
      ['N', 'CA', 'C', 'O', 'CB', 'SG'],
    ])
  })
})

test('a mark whose site selects nothing is reported, one still loading is not', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structure } = await loadPocket(plugin)
    const { unmatched } = await syncResidueMarks({
      plugin,
      structures: [
        { molstarStructures: [structure] },
        { molstarStructures: [] },
      ],
      marks: [
        { site: 'A:12', mark: 'stick' },
        { site: 'A:999', mark: 'sphere' },
        { site: 'Z:*', mark: 'text', encoding: { text: { value: 'gone' } } },
        { site: 'A:999', structure: 1 },
      ],
      labels: false,
    })
    expect(unmatchedMarkNotices(unmatched, 2)).toEqual([
      'marks[1] at A:999 is not in structures[0]',
      'marks[2] at Z:* is not in structures[0]',
    ])
    expect(unmatchedMarkNotices(unmatched, 1)).toEqual([
      'marks[1] at A:999 is not in the structure',
      'marks[2] at Z:* is not in the structure',
    ])
  })
})

test('a mark draws on every model of an NMR ensemble', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(
      plugin,
      [{ asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA'] }],
      { models: 3 },
    )
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: structures }],
      marks: [{ site: 'A:2', mark: 'sphere' }],
      labels: false,
    })
    const drawnOn = plugin.state.data
      .select(
        StateSelection.Generators.root
          .subtree()
          .withTag(RESIDUE_MARKS_TAG)
          .withTransformer(
            StateTransforms.Representation.StructureRepresentation3D,
          ),
      )
      .map(cell => cell.obj?.data.sourceData.model.id)
    expect(structures).toHaveLength(3)
    expect(drawnOn).toEqual(structures.map(s => s.model.id))
  })
})

test('a text mark draws no geometry of its own', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structure } = await loadPocket(plugin)
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: [structure] }],
      marks: [
        { site: 'A:*', mark: 'text', encoding: { text: { value: 'VHL' } } },
      ],
      labels: false,
    })
    expect(
      plugin.state.data.select(
        StateSelection.Generators.root
          .subtree()
          .withTag(RESIDUE_MARKS_TAG)
          .withTransformer(
            StateTransforms.Representation.StructureRepresentation3D,
          ),
      ),
    ).toEqual([])
  })
})

const twoChains = [
  {
    asym: 'A',
    entity: '1',
    residues: Array<string>(12).fill('ALA'),
    bFactors: [95, 40, 92, 30, 91, 90, 55, 93, 94, 95, 20, 96],
  },
  {
    asym: 'B',
    entity: '2',
    residues: Array<string>(12).fill('GLY'),
    bFactors: [95, 95, 45, 95, 95, 95, 95, 95, 95, 95, 95, 95],
  },
]

const CONFIDENT = {
  pending: false,
  table: { entityId: '1', confidence: true, placed: {} },
}

/** The residues each mark's component holds, `chain:auth_seq_id`, by its
 * label. */
function markedResidues(plugin: PluginContext) {
  return Object.fromEntries(
    plugin.state.data
      .select(
        StateSelection.Generators.root
          .subtree()
          .withTag(RESIDUE_MARKS_TAG)
          .withTransformer(StateTransforms.Model.StructureComponent),
      )
      .map(cell => [
        cell.transform.params?.label,
        residuesOf([cell.obj?.data]),
      ]),
  )
}

test('a filter mark draws on the residues its filter and its structure’s both pass', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const filter = [{ field: 'chain', oneOf: ['A'] }]
    const { structures } = await loadCaOnly(plugin, twoChains, { filter })
    const { notices } = await syncResidueMarks({
      plugin,
      structures: [
        { molstarStructures: structures, filter, tables: [CONFIDENT] },
      ],
      marks: [{ mark: 'stick', filter: [{ field: 'plddt', lt: 70 }] }],
      labels: false,
    })
    expect(notices).toEqual([])
    expect(markedResidues(plugin)).toEqual({
      'marks[0]': ['A:2', 'A:4', 'A:7', 'A:11'],
    })
  })
})

test('a filter mark with no structure draws on every one, waits for its table, and says why one cannot be read', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const loads = [
      await loadCaOnly(plugin, [twoChains[1]!]),
      await loadCaOnly(plugin, [twoChains[1]!]),
      await loadCaOnly(plugin, [twoChains[1]!]),
    ]
    const mark: FilterMark = {
      mark: 'sphere',
      filter: [{ field: 'af', gte: 1 }],
    }
    const placed = {
      entityId: '2',
      byLabelSeqId: new Map([
        [3, 2],
        [5, 0.5],
      ]),
    }
    const tables: MarkTable[] = [
      { pending: false, table: { ...CONFIDENT.table, placed: { af: placed } } },
      { pending: true },
      { pending: false, failure: 'The filter on af draws nothing: HTTP 500' },
    ]
    const { notices } = await syncResidueMarks({
      plugin,
      structures: loads.map((load, j) => ({
        molstarStructures: load.structures,
        tables: [tables[j]],
      })),
      marks: [mark],
      labels: false,
    })
    expect(markedResidues(plugin)).toEqual({ 'marks[0]': ['B:3'] })
    expect(notices).toEqual([
      'marks[0] draws nothing on structures[2]: The filter on af draws nothing: HTTP 500',
    ])
  })
})

test('a filter mark waits for its structure to load, and says why its color column cannot be read', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const mark: FilterMark = {
      mark: 'sphere',
      filter: [{ field: 'residue', lte: 2 }],
      encoding: { color: { field: 'af' } },
    }
    const loading = await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: [], tables: [CONFIDENT] }],
      marks: [mark],
      labels: false,
    })
    expect(loading.notices).toEqual([])
    const { structures } = await loadCaOnly(plugin, twoChains)
    const { notices } = await syncResidueMarks({
      plugin,
      structures: [
        {
          molstarStructures: structures,
          tables: [{ ...CONFIDENT, colorFailure: 'HTTP 503' }],
        },
      ],
      marks: [mark],
      labels: false,
    })
    expect(markedResidues(plugin)).toEqual({
      'marks[0]': ['A:1', 'A:2', 'B:1', 'B:2'],
    })
    expect(notices).toEqual([
      'marks[0] colors by af, which draws grey on the structure: HTTP 503',
    ])
  })
})

test('a filter mark colored by pLDDT paints from its table on a first load, before the view color registers the model', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, twoChains)
    const structure = structures[0]!
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: structures, tables: [CONFIDENT] }],
      marks: [
        {
          mark: 'sphere',
          filter: [
            { field: 'residue', equal: 1 },
            { field: 'chain', equal: 'A' },
          ],
          encoding: { color: { field: 'plddt' } },
        },
      ],
      color: { transform: [], presets: viewPresets(colorSettingOf({})) },
      labels: false,
    })
    const [representation] = plugin.state.data.select(
      StateSelection.Generators.root
        .subtree()
        .withTag(RESIDUE_MARKS_TAG)
        .withTransformer(
          StateTransforms.Representation.StructureRepresentation3D,
        ),
    )
    const params = representation?.transform.params?.colorTheme.params
    const provider = PROTEIN_COLOR_THEME_PROVIDERS.find(
      p => p.name === 'protein-color-plddt',
    )
    const theme = provider?.factory(
      { structure },
      { ...provider.defaultValues, ...params },
    )
    const l = StructureElement.Location.create(
      structure,
      structure.units[0],
      structure.units[0]?.elements[0],
    )
    expect(
      theme && 'color' in theme ? Color.toHexStyle(theme.color(l, false)) : '',
    ).toBe('#0053d6')
  })
})

test('a filter mark that passes no residue says so', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, twoChains)
    const { notices } = await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: structures, tables: [CONFIDENT] }],
      marks: [{ mark: 'stick', filter: [{ field: 'plddt', lt: 10 }] }],
      labels: false,
    })
    expect(markedResidues(plugin)).toEqual({})
    expect(notices).toEqual([
      "marks[0]'s filter passes no residue the structure draws",
    ])
  })
})

test('a filter mark over a column its source leaves empty as a matter of course draws nothing and says nothing', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, twoChains)
    const { notices } = await syncResidueMarks({
      plugin,
      structures: [
        {
          molstarStructures: structures,
          tables: [{ ...CONFIDENT, quietFields: ['alignmentSite'] }],
        },
      ],
      marks: [
        {
          mark: 'stick',
          filter: [{ field: 'alignmentSite', valid: true }],
          encoding: { color: { field: 'alignmentSite' } },
        },
      ],
      labels: false,
    })
    expect(markedResidues(plugin)).toEqual({})
    expect(notices).toEqual([])
  })
})

test('a filter mark over an empty column still says it passes nothing where the rest of its filter passes nothing, or another structure draws nothing for another reason', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const quiet: MarkTable = { ...CONFIDENT, quietFields: ['alignmentDomain'] }
    const domains: MarkTable = {
      pending: false,
      table: {
        ...CONFIDENT.table,
        placed: {
          alignmentDomain: {
            entityId: '1',
            byLabelSeqId: new Map([[1, 'cd08925']]),
          },
        },
      },
    }
    const typo: FilterMark = {
      mark: 'stick',
      filter: [{ field: 'alignmentDomain', equal: 'cd0876' }],
    }
    const a = await loadCaOnly(plugin, twoChains)
    const b = await loadCaOnly(plugin, twoChains)
    const twoStructures = await syncResidueMarks({
      plugin,
      structures: [
        { molstarStructures: a.structures, tables: [domains] },
        { molstarStructures: b.structures, tables: [quiet] },
      ],
      marks: [typo],
      labels: false,
    })
    expect(twoStructures.notices).toEqual([
      "marks[0]'s filter passes no residue the structures draw",
    ])
    const bothQuiet = await syncResidueMarks({
      plugin,
      structures: [
        { molstarStructures: a.structures, tables: [quiet] },
        { molstarStructures: b.structures, tables: [quiet] },
      ],
      marks: [typo],
      labels: false,
    })
    expect(bothQuiet.notices).toEqual([])
    const restPassesNothing = await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: a.structures, tables: [quiet] }],
      marks: [
        {
          mark: 'stick',
          filter: [...typo.filter, { field: 'plddt', lt: 10 }],
        },
      ],
      labels: false,
    })
    expect(restPassesNothing.notices).toEqual([
      "marks[0]'s filter passes no residue the structure draws",
    ])
  })
})

test('a filter mark colored by a field paints each residue through the view color’s channel and keys it', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    registerColorThemes(plugin)
    const { structures } = await loadCaOnly(plugin, twoChains)
    const { keys } = await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: structures, tables: [CONFIDENT] }],
      marks: [
        {
          mark: 'sphere',
          filter: [{ field: 'plddt', lt: 70 }],
          encoding: {
            color: { field: 'plddt', legend: { title: 'Low confidence' } },
          },
        },
      ],
      color: { transform: [], presets: viewPresets(colorSettingOf({})) },
      labels: false,
    })
    const [representation] = plugin.state.data.select(
      StateSelection.Generators.root
        .subtree()
        .withTag(RESIDUE_MARKS_TAG)
        .withTransformer(
          StateTransforms.Representation.StructureRepresentation3D,
        ),
    )
    const theme = representation?.transform.params?.colorTheme
    expect(theme?.name).toBe('protein-color-plddt')
    expect(theme?.params.field).toBe('plddt')
    expect(theme?.params.placed).toBe('mark-0')
    expect(keys).toEqual([
      {
        index: 0,
        key: {
          kind: 'table',
          title: 'Low confidence',
          entries: [
            { label: 'Very low (< 50)', color: '#ff7d45' },
            { label: 'Low (50–70)', color: '#ffdb13' },
            { label: 'Confident (70–90)', color: '#65cbf3' },
            { label: 'Very high (≥ 90)', color: '#0053d6' },
          ],
        },
      },
    ])
  })
})

const named = [
  {
    asym: 'A',
    entity: '1',
    residues: ['MET', 'ARG', 'GLY', 'ARG', 'TRP'],
    bFactors: [95, 45.2, 90, 30.7, 91],
  },
]

test('a text mark with a filter writes each residue’s value of its field, on the first model of an ensemble', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, named, { models: 2 })
    const filter = [{ field: 'plddt', lt: 70 }]
    const { notices } = await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: structures, tables: [CONFIDENT] }],
      marks: [
        { mark: 'text', filter, encoding: { text: { field: 'residueName' } } },
      ],
      labels: false,
    })
    expect(notices).toEqual([])
    const drawnOn = plugin.state.data
      .select(
        StateSelection.Generators.root
          .subtree()
          .withTag(RESIDUE_MARKS_TAG)
          .withTransformer(StateTransforms.Model.StructureComponent),
      )
      .map(cell => cell.obj?.data.model.id)
    expect(drawnOn).toEqual([structures[0]?.model.id])
    expect(markedResidues(plugin)).toEqual({ 'marks[0]': ['A:2', 'A:4'] })

    const first = structures[0]!
    const passing = await residuesPassing(first, filter, CONFIDENT.table)
    const written = async (field: string) =>
      (await residueTexts(first, passing, field, CONFIDENT.table)).map(
        ([, text]) => text,
      )
    expect(await written('residueName')).toEqual(['ARG', 'ARG'])
    expect(await written('residue')).toEqual(['2', '4'])
    expect(await written('plddt')).toEqual(['45', '31'])
  })
})

test('a text mark whose field gives no residue it passes a value says it writes nothing', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structures } = await loadCaOnly(plugin, named)
    const placed = { entityId: '1', byLabelSeqId: new Map([[1, 0.9]]) }
    const table = {
      ...CONFIDENT,
      table: { ...CONFIDENT.table, placed: { af: placed } },
    }
    const { notices } = await syncResidueMarks({
      plugin,
      structures: [
        {
          molstarStructures: structures,
          tables: [table, table],
        },
      ],
      marks: [
        {
          mark: 'text',
          filter: [{ field: 'residueName', equal: 'ARG' }],
          encoding: { text: { field: 'af' } },
        },
        {
          mark: 'text',
          filter: [{ field: 'residueName', equal: 'ARG' }],
          encoding: { text: { value: 'R' } },
        },
      ],
      labels: false,
    })
    expect(notices).toEqual([
      'marks[0] writes no text: no residue its filter passes has a value of af',
    ])
    expect(markedResidues(plugin)).toEqual({ 'marks[1]': ['A:2', 'A:4'] })
  })
})

test('a residue’s label sits at its bounding sphere, as a site text mark’s at its site', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const { structure } = await loadPocket(plugin)
    const table = { entityId: '1', confidence: false, placed: {} }
    const [residue] = await residuesPassing(
      structure,
      [
        { field: 'chain', equal: 'A' },
        { field: 'residue', equal: 12 },
      ],
      table,
    )
    const labels = residueLabels(structure, [[residue!, 'C12']])
    expect(labels).toHaveLength(1)
    const [label] = labels
    expect(label?.text).toBe('C12')
    // CYS's six atoms reach about 2 Å from their middle
    expect(label?.radius).toBeGreaterThan(1)
    expect(label?.radius).toBeLessThan(4)
    expect(residueLabels(structure, [])).toEqual([])
  })
})

// superposition inserts a TransformStructureConformation under the root, so a
// mark added afterwards must hang below it to draw where the structure is
test('a mark on a superposed structure draws on the moved atoms', async () => {
  await withTemporaryMolstarPlugin(async plugin => {
    const molstar = await loadMolstar()
    const { structure } = await loadPocket(plugin)
    const root = structureRootCell(plugin, molstar, structure)!
    const fileX = structure.units[0]!.conformation.x(
      structure.units[0]!.elements[0]!,
    )
    await plugin.runTask(
      plugin.state.data.updateTree(
        plugin.state.data
          .build()
          .to(root)
          .insert(StateTransforms.Model.TransformStructureConformation, {
            transform: {
              name: 'matrix',
              params: {
                data: molstar.Mat4.fromTranslation(
                  molstar.Mat4(),
                  molstar.Vec3.create(100, 0, 0),
                ),
                transpose: false,
              },
            },
          }),
      ),
    )
    await syncResidueMarks({
      plugin,
      structures: [{ molstarStructures: [structure] }],
      marks: [{ site: 'A:*', mark: 'sphere' }],
      labels: false,
    })
    const [component] = plugin.state.data.select(
      StateSelection.Generators.root
        .subtree()
        .withTag(RESIDUE_MARKS_TAG)
        .withTransformer(StateTransforms.Model.StructureComponent),
    )
    const drawn = component?.obj?.data
    const unit = drawn?.units[0]
    expect(unit && unit.conformation.x(unit.elements[0]!)).toBeCloseTo(
      fileX + 100,
    )
  })
})
