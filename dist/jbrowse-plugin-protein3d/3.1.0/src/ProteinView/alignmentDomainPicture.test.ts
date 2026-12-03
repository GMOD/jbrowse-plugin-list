// @vitest-environment jsdom
import { getSnapshot, types } from '@jbrowse/mobx-state-tree'
import { OrderedSet } from 'molstar/lib/mol-data/int'
import {
  Structure,
  StructureElement,
  StructureProperties as SP,
} from 'molstar/lib/mol-model/structure'
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms'
import { PluginConfig } from 'molstar/lib/mol-plugin/config'
import { StateSelection } from 'molstar/lib/mol-state'
import { Color } from 'molstar/lib/mol-util/color'
import { expect, test, vi } from 'vitest'

import { POCKET_MMCIF } from '../test_data/pocketStructure'
import { registerColorThemes } from './colorThemes'
import stateModelFactory from './model'
import { withTemporaryMolstarPlugin } from './withTemporaryMolstarPlugin'

import type * as JBrowseCoreUtil from '@jbrowse/core/util'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

const testSession = vi.hoisted(() => {
  const views: unknown[] = []
  return { views }
})

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  return {
    ...actual,
    getSession: () => ({
      hovered: undefined,
      views: testSession.views,
      assemblyManager: {
        get: (name: string) =>
          name === 'hg19'
            ? {
                name,
                initialized: true,
                getCanonicalRefName: (r: string) => r.replace(/^chr/, ''),
              }
            : undefined,
      },
    }),
  }
})

const Session = types.model({ view: stateModelFactory() })

// the 23 residues the 6OIM pocket holds, one codon each from base 1000
const POCKET_SEQUENCE = 'VGACGKPTAGQEERDMHYQIVPF'

const feature = {
  uniqueId: 'tx1',
  refName: 'chr12',
  start: 1000,
  end: 1069,
  strand: 1,
  type: 'mRNA',
  name: 'NM_KRAS_TEST',
  subfeatures: [
    { uniqueId: 'c1', refName: 'chr12', start: 1000, end: 1069, type: 'CDS' },
  ],
}

function codons(...positions: number[]) {
  return positions.map(p => ({
    refName: '12',
    start: 1000 + 3 * p,
    end: 1003 + 3 * p,
  }))
}

// positions on the pocket's sequence: Cys12 (label 26) is 3, His95 (label
// 109) 16, Tyr96 17 and Gln99 18
const nucleotide = {
  name: 'P-loop NTPase',
  accession: 'cd00876',
  kind: 'domain',
  regions: [{ refName: '12', start: 1000, end: 1060 }],
}
const switchII = {
  name: 'switch II',
  accession: 'switchII',
  kind: 'domain',
  regions: codons(5, 6, 7),
}
const pocket = {
  name: 'switch II pocket',
  accession: 'pocket',
  kind: 'site',
  regions: codons(16, 17, 18),
}
const covalent = {
  name: 'covalent site',
  accession: 'covalent',
  kind: 'site',
  regions: codons(3, 16),
}

const CONTRACT_5_22 = {
  features: [nucleotide, switchII, pocket, covalent],
  color: {
    field: 'accession',
    scale: {
      domain: ['cd00876', 'switchII', 'pocket', 'covalent'],
      range: ['#8fb3d9', '#e6a157', '#0f6e52', '#b2182b'],
      names: [
        'P-loop NTPase',
        'switch II',
        'switch II pocket',
        'covalent site',
      ],
    },
  },
}

const MARK_TAGS = new Set(['jbrowse-alignment-sites', 'jbrowse-residue-marks'])

function representationsOf(plugin: PluginContext, marks: boolean) {
  return plugin.state.data
    .select(
      StateSelection.Generators.ofTransformer(
        StateTransforms.Representation.StructureRepresentation3D,
      ),
    )
    .filter(
      cell =>
        !cell.state.isGhost &&
        (cell.transform.tags ?? []).some(tag => MARK_TAGS.has(tag)) === marks,
    )
}

// each residue's color, as `${chain}${label_seq_id}`, one color whichever of
// its atoms and representations reads it
function residueColors(plugin: PluginContext, marks: boolean) {
  const byResidue: Record<string, string> = {}
  for (const cell of representationsOf(plugin, marks)) {
    const structure = cell.obj?.data.sourceData
    const params = cell.transform.params
    if (structure instanceof Structure && params) {
      const theme =
        plugin.representation.structure.themes.colorThemeRegistry.create(
          params.colorTheme.name,
          { structure },
          params.colorTheme.params,
        )
      if ('color' in theme) {
        const l = StructureElement.Location.create(structure)
        for (const unit of structure.units) {
          l.unit = unit
          OrderedSet.forEach(unit.elements, element => {
            l.element = element
            const residue = `${SP.chain.label_asym_id(l)}${SP.residue.label_seq_id(l)}`
            const color = Color.toStyle(theme.color(l, false))
            expect(byResidue[residue] ?? color).toBe(color)
            byResidue[residue] = color
          })
        }
      }
    }
  }
  return byResidue
}

// the atoms the marks draw, by residue
function stickAtoms(plugin: PluginContext) {
  const byResidue: Record<string, string[]> = {}
  for (const cell of representationsOf(plugin, true)) {
    const structure = cell.obj?.data.sourceData
    if (structure instanceof Structure) {
      const l = StructureElement.Location.create(structure)
      for (const unit of structure.units) {
        l.unit = unit
        OrderedSet.forEach(unit.elements, element => {
          l.element = element
          const residue = `${SP.chain.label_asym_id(l)}${SP.residue.label_seq_id(l)}`
          byResidue[residue] = [
            ...(byResidue[residue] ?? []),
            SP.atom.label_atom_id(l),
          ]
        })
      }
    }
  }
  return byResidue
}

const CONTRACT_5_23_MARKS = [
  {
    encoding: {
      color: {
        field: 'accession',
        scale: CONTRACT_5_22.color.scale,
        legend: { title: 'Domains' },
      },
    },
  },
]

const blue = 'rgb(143, 179, 217)'
const orange = 'rgb(230, 161, 87)'
const green = 'rgb(15, 110, 82)'
const red = 'rgb(178, 24, 43)'
const grey = 'rgb(204, 204, 204)'

// what main (3.0.0) drew for this fixture as a cartoon, by label_seq_id:
// the domain under every site and switch II over the domain, grey outside
// every domain. The ligands draw no cartoon.
const MAIN_CARTOON: Record<string, string> = {
  A23: blue,
  A24: blue,
  A25: blue,
  A26: blue,
  A27: blue,
  A30: orange,
  A48: orange,
  A72: orange,
  A73: blue,
  A74: blue,
  A75: blue,
  A76: blue,
  A77: blue,
  A82: blue,
  A83: blue,
  A86: blue,
  A109: blue,
  A110: blue,
  A113: blue,
  A114: blue,
  A117: grey,
  A154: grey,
  A155: grey,
}

// what main drew for this fixture as Mol*'s atomic-detail ball-and-stick:
// the cartoon's colors, each site residue in its site's color, the ligands
// grey
const MAIN_BALL_AND_STICK: Record<string, string> = {
  ...MAIN_CARTOON,
  A26: red,
  A109: red,
  A110: green,
  A113: green,
  C0: grey,
  D0: grey,
  E0: grey,
}

// main's site sticks: His95 in the covalent site, the smaller of the two
// over it
const MAIN_STICKS = {
  A26: { color: red, atoms: ['CA', 'CB', 'SG'] },
  A109: {
    color: red,
    atoms: ['CA', 'CB', 'CG', 'ND1', 'CD2', 'CE1', 'NE2'],
  },
  A110: {
    color: green,
    atoms: ['CA', 'CB', 'CG', 'CD1', 'CD2', 'CE1', 'CE2', 'CZ', 'OH'],
  },
  A113: { color: green, atoms: ['CA', 'CB', 'CG', 'CD', 'OE1', 'NE2'] },
}

const MAIN_KEY = [
  {
    title: 'Domains (cartoon)',
    entries: [
      { label: 'P-loop NTPase', color: '#8fb3d9' },
      { label: 'switch II', color: '#e6a157' },
    ],
  },
  {
    title: 'Sites (side chains)',
    entries: [
      { label: 'switch II pocket', color: '#0f6e52' },
      { label: 'covalent site', color: '#b2182b' },
    ],
  },
]

// a 3.0 session colored by alignmentDomain, as it stores after the lift
const LIFTED = {
  encoding: { color: { field: 'alignmentDomain' } },
  transform: [
    {
      type: 'lookup',
      from: { source: 'msa', filter: [{ field: 'kind', equal: 'domain' }] },
      ops: [{ op: 'smallest', field: 'accession', as: 'alignmentDomain' }],
    },
    {
      type: 'lookup',
      from: { source: 'msa', filter: [{ field: 'kind', equal: 'site' }] },
      ops: [{ op: 'smallest', field: 'accession', as: 'alignmentSite' }],
    },
  ],
  marks: [
    {
      mark: { type: 'stick', atoms: 'sidechain' },
      filter: [{ field: 'alignmentSite', valid: true }],
      encoding: { color: { field: 'alignmentSite' } },
    },
  ],
}

const CONTRACTS = [
  ['5.22.0', {}],
  ['5.23.0', { connectedMarks: CONTRACT_5_23_MARKS }],
] as const

// Mol*'s auto preset draws a chain this short in atomic detail; size
// thresholds that read it as large draw its polymer as a cartoon instead
const CARTOON_THRESHOLDS = {
  ...Structure.DefaultSizeThresholds,
  smallResidueCount: 1,
  mediumResidueCount: 2,
}

async function drawSession(
  connectedMarks: object,
  thresholds: typeof Structure.DefaultSizeThresholds | undefined,
  check: (
    plugin: PluginContext,
    view: ReturnType<typeof Session.create>['view'],
  ) => void,
) {
  testSession.views = [
    { id: 'lgv', type: 'LinearGenomeView', assemblyNames: ['hg19'] },
    {
      type: 'MsaView',
      connectedViewId: 'lgv',
      connectedDomains: CONTRACT_5_22,
      ...connectedMarks,
    },
  ]
  const { view } = Session.create({
    view: {
      type: 'ProteinView',
      encoding: { color: { field: 'alignmentDomain' } },
      structures: [
        {
          data: POCKET_MMCIF,
          connectedViewId: 'lgv',
          feature,
          pairwiseAlignment: {
            consensus: '|'.repeat(POCKET_SEQUENCE.length),
            alns: [
              { id: 'transcript', seq: POCKET_SEQUENCE },
              { id: 'structure', seq: POCKET_SEQUENCE },
            ],
          },
        },
      ],
    },
  })
  const { encoding, transform, marks } = getSnapshot(view)
  expect({ encoding, transform, marks }).toEqual(LIFTED)
  await withTemporaryMolstarPlugin(async plugin => {
    if (thresholds) {
      plugin.config.set(PluginConfig.Structure.SizeThresholds, thresholds)
    }
    registerColorThemes(plugin)
    view.setMolstarPluginContext(plugin)
    await vi.waitFor(() => {
      expect(Object.keys(residueColors(plugin, true))).toHaveLength(4)
      expect(view.colorKey?.kind).toBe('table')
    })
    check(plugin, view)
    view.setMolstarPluginContext(undefined)
  })
}

function drawnTypes(plugin: PluginContext) {
  return representationsOf(plugin, false).map(cell => ({
    type: cell.transform.params?.type.name,
    drawn: (cell.obj?.data.repr.renderObjects.length ?? 0) > 0,
  }))
}

test.each(CONTRACTS)(
  "a 3.0 session colored by alignmentDomain draws main's cartoon, side-chain sticks and key entries against msaview %s",
  async (_version, connectedMarks) => {
    await drawSession(connectedMarks, CARTOON_THRESHOLDS, (plugin, view) => {
      expect(drawnTypes(plugin)).toEqual([{ type: 'cartoon', drawn: true }])
      expect(residueColors(plugin, false)).toEqual(MAIN_CARTOON)
      expect(residueColors(plugin, true)).toEqual(
        Object.fromEntries(
          Object.entries(MAIN_STICKS).map(([k, { color }]) => [k, color]),
        ),
      )
      expect(stickAtoms(plugin)).toEqual(
        Object.fromEntries(
          Object.entries(MAIN_STICKS).map(([k, { atoms }]) => [k, atoms]),
        ),
      )
      const key = [
        view.colorKey,
        ...view.markColorKeys.map(({ key }) => key),
      ].flatMap(k => (k?.kind === 'table' ? [k] : []))
      expect(key.map(k => k.entries)).toEqual([
        [...MAIN_KEY[0]!.entries, { label: '(no value)', color: '#cccccc' }],
        MAIN_KEY[1]!.entries,
      ])
      expect(key.map(k => k.title)).toEqual([
        'Domains from the alignment',
        'Sites from the alignment',
      ])
    })
  },
)

test.each(CONTRACTS)(
  "Mol*'s atomic-detail ball-and-stick takes the domain color at a site residue, where main took the site's, against msaview %s",
  async (_version, connectedMarks) => {
    await drawSession(connectedMarks, undefined, plugin => {
      expect(drawnTypes(plugin)).toEqual([
        { type: 'ball-and-stick', drawn: true },
      ])
      expect(residueColors(plugin, false)).toEqual({
        ...MAIN_BALL_AND_STICK,
        A26: blue,
        A109: blue,
        A110: blue,
        A113: blue,
      })
    })
  },
)
