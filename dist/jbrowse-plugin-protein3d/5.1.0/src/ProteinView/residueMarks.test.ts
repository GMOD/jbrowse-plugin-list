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
import {
  RESIDUE_MARKS_TAG,
  syncResidueMarks,
  unmatchedMarkNotices,
} from './residueMarks'
import { parseSite } from './residueSpec'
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
