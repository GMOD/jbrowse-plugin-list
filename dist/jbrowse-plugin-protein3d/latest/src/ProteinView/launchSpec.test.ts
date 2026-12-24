import { readFileSync } from 'node:fs'

import { getSnapshot } from '@jbrowse/mobx-state-tree'
import { getAlphaFoldStructureUrl } from 'p2s_mapper'
import { expect, test, vi } from 'vitest'

import { launchViewSettings } from '../LaunchProteinViewExtensionPoint/launchProteinView'
import { normalizeLaunch } from '../LaunchProteinViewExtensionPoint/normalizeLaunch'
import stateModelFactory from './model'
import { proteinViewSnapshot } from './proteinViewSpec'

import type { ProteinViewLaunchEntry } from './launchSpec'
import type { ProteinStructureSpec } from './proteinViewSpec'
import type * as JBrowseCoreUtil from '@jbrowse/core/util'
import type { SimpleFeatureSerialized } from '@jbrowse/core/util'

const GENOME_VIEW = {
  id: 'genome',
  assemblyNames: ['hg38'],
  visibleLocStrings: 'chr17:7,668,421-7,687,550',
  tracks: [{ configuration: { trackId: 'genes' } }],
}

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  return {
    ...actual,
    getSession: () => ({
      hovered: undefined,
      views: [GENOME_VIEW],
      getTrackById: () => undefined,
      assemblyManager: { get: () => undefined },
      notifyError: vi.fn(),
    }),
  }
})

const TRANSCRIPT: SimpleFeatureSerialized = {
  uniqueId: 'tx-1',
  refName: 'chr17',
  start: 100,
  end: 200,
  strand: 1,
  type: 'mRNA',
  name: 'TP53-201',
  id: 'ENST00000269305.9',
  subfeatures: [
    { type: 'CDS', refName: 'chr17', start: 100, end: 115, phase: 0 },
  ],
}
const TRANSLATION = 'MEEPQ'

// The genome view's track finds the transcript by its id, as
// resolveShortLaunch does, and by nothing else
const lookUp = vi.hoisted(() =>
  vi.fn((args: { transcriptId: string }) =>
    args.transcriptId === 'ENST00000269305.9'
      ? Promise.resolve({
          feature: TRANSCRIPT,
          userProvidedTranscriptSequence: TRANSLATION,
        })
      : Promise.reject(
          new Error(`transcript "${args.transcriptId}" not found`),
        ),
  ),
)
vi.mock('../LaunchProteinViewExtensionPoint/resolveShortLaunch', () => ({
  resolveShortLaunch: lookUp,
}))

const ProteinView = stateModelFactory()

/**
 * A view as `launchProteinView` builds one, with the transcript lookup's
 * answer standing in for the genome: each structure takes the launch's
 * transcript unless it names its own, and connects to the genome view.
 */
function launched({ type: _type, ...launch }: ProteinViewLaunchEntry) {
  const normalized = normalizeLaunch(launch)
  if ('error' in normalized) {
    throw new Error(normalized.error)
  }
  expect(normalized.warnings).toEqual([])
  const linked = normalized.linkage.transcriptId !== undefined
  return ProteinView.create(
    proteinViewSnapshot({
      ...launchViewSettings(normalized.settings),
      structures: normalized.requested.map(s => ({
        ...s,
        feature: s.feature ?? (linked ? TRANSCRIPT : undefined),
        userProvidedTranscriptSequence:
          s.userProvidedTranscriptSequence ??
          (linked ? TRANSLATION : undefined),
        connectedViewId: GENOME_VIEW.id,
      })),
    }),
  )
}

function created(structures: ProteinStructureSpec[]) {
  return ProteinView.create({ type: 'ProteinView', structures })
}

async function entryOf(view: ReturnType<typeof created>) {
  const { spec, lost } = await view.launchSpec()
  const [entry] = spec.views
  return { entry, lost }
}

function definedKeys(record: object) {
  return Object.entries(record)
    .filter(([, value]) => value !== undefined)
    .map(([key]) => key)
}

function viewState(view: ReturnType<typeof created>) {
  const { id: _id, ...snapshot } = getSnapshot(view)
  return snapshot
}

const LAUNCH: ProteinViewLaunchEntry = {
  type: 'ProteinView',
  transcriptId: 'ENST00000269305.9',
  connectedView: {
    assembly: 'hg38',
    loc: GENOME_VIEW.visibleLocStrings,
    tracks: ['genes'],
  },
  structures: [
    { uniprotId: 'P04637' },
    {
      pdbId: '1TUP',
      initialResidues: { start: 248, end: 248 },
      mappedEntityId: '3',
    },
    {
      url: 'https://example.org/model.cif',
      show: false,
      filter: [{ field: 'residue', lte: 184 }],
      initialTranscriptResidues: [{ start: 17, end: 19 }],
    },
  ],
  height: 400,
  showHighlight: true,
  alignmentZoom: 'fit',
  encoding: { color: { field: 'alphaMissense' } },
  camera: { position: [0, 0, 50], target: [0, 0, 0], up: [0, 1, 0] },
  surface: { show: true, encoding: { opacity: { value: 0.3 } } },
  marks: [{ site: 'A:248', mark: 'sphere', structure: 1 }],
  distances: [{ a: 'A:46', b: 'A:80', structure: 1 }],
  silhouettes: { show: true },
}

test('a launched view reads back as a short launch that re-opens the same view', async () => {
  const view = launched(LAUNCH)
  const { entry, lost } = await entryOf(view)
  expect(lost).toEqual([])
  expect(entry).toMatchObject({
    transcriptId: 'ENST00000269305.9',
    connectedView: LAUNCH.connectedView,
    structures: [
      { uniprotId: 'P04637' },
      { pdbId: '1TUP', mappedEntityId: '3' },
      { url: 'https://example.org/model.cif', show: false },
    ],
    height: 400,
    showHighlight: true,
    alignmentZoom: 'fit',
    encoding: LAUNCH.encoding,
  })
  // the color's lookup step is the launch's to add again, and the transcript
  // goes by its id rather than spelled out
  expect(entry?.transform).toBeUndefined()
  expect(JSON.stringify(entry)).not.toContain('subfeatures')
  expect(JSON.stringify(entry)).not.toContain(TRANSLATION)

  expect(viewState(launched(entry!))).toEqual(viewState(view))
})

test('the readback takes only keys the launch schema lists', async () => {
  const schema: {
    properties: object
    $defs: Record<string, { properties: object }>
  } = JSON.parse(readFileSync('schema/ProteinViewLaunch.schema.json', 'utf8'))
  const { entry } = await entryOf(launched(LAUNCH))
  const allowed = (definition: object) => Object.keys(definition)
  expect(allowed(schema.properties)).toEqual(
    expect.arrayContaining(definedKeys(entry!)),
  )
  for (const structure of entry!.structures ?? []) {
    expect(allowed(schema.$defs.ProteinStructureSpec!.properties)).toEqual(
      expect.arrayContaining(definedKeys(structure)),
    )
  }
  expect(allowed(schema.$defs.ConnectedViewSpec!.properties)).toEqual(
    expect.arrayContaining(definedKeys(entry!.connectedView!)),
  )
})

test("a view at the defaults reads back as its structures and the remembered settings, which a reader's preference would otherwise fill", async () => {
  const { entry } = await entryOf(
    created([{ url: 'https://example.org/a.cif' }]),
  )
  expect(definedKeys(entry!)).toEqual([
    'type',
    'structures',
    'showControls',
    'showAlignment',
    'showProteinTracks',
    'compactTracks',
    'showAllFeatureTracks',
    'autoScrollAlignment',
    'alignmentZoom',
  ])
  expect(entry!.structures).toEqual([{ url: 'https://example.org/a.cif' }])
})

test('every member of the view is read back or is not a launch argument', () => {
  const readBack = [
    'displayName',
    'structures',
    'height',
    'showControls',
    'showAlignment',
    'showHighlight',
    'showProteinTracks',
    'compactTracks',
    'trackHeight',
    'showAllFeatureTracks',
    'zoomToBaseLevel',
    'autoScrollAlignment',
    'alignmentZoom',
    'alignmentAlgorithm',
    'encoding',
    'transform',
    'camera',
    'superposeOn',
    'surface',
    'distances',
    'marks',
    'silhouettes',
    'occlusion',
  ]
  // `alignmentStructureIndex` is which panel is open, `minimized` the host's
  // and `loadNotices` never saved; none is something a launch sets
  const notLaunched = [
    'id',
    'type',
    'minimized',
    'alignmentStructureIndex',
    'loadNotices',
  ]
  expect(Object.keys(ProteinView.properties).toSorted()).toEqual(
    [...readBack, ...notLaunched].toSorted(),
  )
})

test('each source reads back as the shortest a launch resolves to the same file', async () => {
  const alphaFold = getAlphaFoldStructureUrl('P04637')
  const { entry } = await entryOf(
    created([
      { url: alphaFold, uniprotId: 'P04637' },
      { url: 'https://files.rcsb.org/download/1TUP.cif' },
      { url: 'https://files.rcsb.org/download/1tup.bcif' },
      { url: 'https://example.org/1TUP.cif', uniprotId: 'P04637' },
      { alphaFoldComplexId: 'AF-0000000066211449' },
      {
        url: 'https://alphafold.ebi.ac.uk/files/AF-P04637-2-F1-model_v6.cif',
        uniprotId: 'P04637-2',
      },
      {
        url: 'https://alphafold.ebi.ac.uk/files/AF-P04637-2-F1-model_v6.cif',
        uniprotId: 'P04637',
      },
    ]),
  )
  expect(entry!.structures).toEqual([
    { uniprotId: 'P04637' },
    { pdbId: '1TUP' },
    { url: 'https://files.rcsb.org/download/1tup.bcif' },
    { url: 'https://example.org/1TUP.cif', uniprotId: 'P04637' },
    { alphaFoldComplexId: 'AF-0000000066211449' },
    { uniprotId: 'P04637-2' },
    {
      url: 'https://alphafold.ebi.ac.uk/files/AF-P04637-2-F1-model_v6.cif',
      uniprotId: 'P04637',
    },
  ])
})

test('a transcript no name of it finds again is spelled out on its structure', async () => {
  const edited = { ...TRANSCRIPT, end: 210 }
  const { entry } = await entryOf(
    created([
      {
        pdbId: '1TUP',
        feature: edited,
        userProvidedTranscriptSequence: TRANSLATION,
        connectedViewId: GENOME_VIEW.id,
      },
    ]),
  )
  expect(entry!.transcriptId).toBeUndefined()
  expect(entry!.connectedView).toEqual(LAUNCH.connectedView)
  expect(entry!.structures).toEqual([
    {
      pdbId: '1TUP',
      feature: edited,
      userProvidedTranscriptSequence: TRANSLATION,
    },
  ])
})

test('a structure with a transcript of its own carries it beside the launch-wide one', async () => {
  const other = { ...TRANSCRIPT, uniqueId: 'tx-2', id: 'ENST0000000002.1' }
  const view = launched({
    ...LAUNCH,
    structures: [
      { pdbId: '1TUP' },
      {
        pdbId: '1YCR',
        feature: other,
        userProvidedTranscriptSequence: 'MKKV',
      },
      { pdbId: '2OCJ', userProvidedTranscriptSequence: '' },
    ],
  })
  const { entry } = await entryOf(view)
  expect(entry!.transcriptId).toBe('ENST00000269305.9')
  expect(entry!.structures).toEqual([
    { pdbId: '1TUP' },
    { pdbId: '1YCR', feature: other, userProvidedTranscriptSequence: 'MKKV' },
    { pdbId: '2OCJ', userProvidedTranscriptSequence: '' },
  ])
  expect(viewState(launched(entry!))).toEqual(viewState(view))
})

test('a structure opened from inline data is left out, said so, and the marks after it renumbered', async () => {
  const view = created([
    { pdbId: '1TUP' },
    { data: 'data_x\n', fileName: 'mine.cif' },
    { pdbId: '1YCR' },
  ])
  view.applyFigure({
    marks: [
      { site: 'A:20', mark: 'sphere', structure: 1 },
      { site: 'A:22', mark: 'sphere', structure: 2 },
    ],
    distances: [{ a: 'A:46', b: 'A:80', structure: 1 }],
  })
  view.setColor({
    encoding: { color: { field: 'copy' } },
    transform: [
      {
        type: 'lookup',
        from: {
          key: 'site',
          values: [
            { site: 'A:20', copy: 'mine', structure: 1 },
            { site: 'A:22', copy: 'theirs', structure: 2 },
          ],
        },
        fields: ['copy'],
      },
    ],
  })
  const { entry, lost } = await entryOf(view)
  expect(entry!.transform).toEqual([
    expect.objectContaining({
      from: {
        key: 'site',
        values: [{ site: 'A:22', copy: 'theirs', structure: 1 }],
      },
    }),
  ])
  expect(entry!.structures).toEqual([{ pdbId: '1TUP' }, { pdbId: '1YCR' }])
  expect(entry!.marks).toEqual([
    expect.objectContaining({ site: 'A:22', structure: 1 }),
  ])
  expect(entry!.distances).toBeUndefined()
  expect(lost).toEqual([
    expect.stringContaining(
      'structures[1] (mine.cif) was opened from inline data',
    ),
  ])
})
