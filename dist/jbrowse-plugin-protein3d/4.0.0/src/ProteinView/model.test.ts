import { getSnapshot, recordPatches, types } from '@jbrowse/mobx-state-tree'
import { expect, test, vi } from 'vitest'

import { parseStructure } from '../test_data/molstarStructure'
import { trackColorSetting } from './color/genomeTrackColor'
import { ALIGNMENT_SITES_MARK, isAlignmentSitesMark } from './color/liftColor'
import { resolvedColor } from './color/resolve'
import { SOURCE_COLORS } from './color/sources'
import { COMPACT_TRACK_HEIGHT, NORMAL_TRACK_HEIGHT } from './constants'
import stateModelFactory from './model'
import { proteinViewSnapshot } from './proteinViewSpec'
import { removeMolstarStructure } from './removeStructure'
import { PERSISTED_SETTINGS } from './storedSettings'

import type { ValuesMapLookup } from './color/setting'
import type { ProteinFigure, ProteinStructureSpec } from './proteinViewSpec'
import type { FilterMark } from './residueMarks'
import type { PersistedSetting, PersistedSettings } from './storedSettings'
import type * as JBrowseCoreUtil from '@jbrowse/core/util'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

vi.mock('./removeStructure', () => ({ removeMolstarStructure: vi.fn() }))
const mockRemove = vi.mocked(removeMolstarStructure)

const notifyError = vi.hoisted(() => vi.fn())

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  return {
    ...actual,
    getSession: () => ({
      hovered: undefined,
      views: [],
      getTrackById: () => undefined,
      notifyError,
    }),
  }
})

const ProteinView = stateModelFactory()

// One cast, where a stand-in stands in for the whole Mol* plugin: the view only
// hands it to removeMolstarStructure, which is mocked.
const plugin = {} as unknown as PluginContext

function makeView(settings: PersistedSettings = {}) {
  return ProteinView.create({
    type: 'ProteinView',
    structures: [
      { url: 'a.cif', userProvidedTranscriptSequence: 'MEEPQ' },
      { url: 'b.cif', userProvidedTranscriptSequence: 'MEEPQ' },
    ],
    ...settings,
  })
}

type View = ReturnType<typeof makeView>

function toggleOf(view: View, key: PersistedSetting) {
  const toggle = view.displayToggles.find(t => t.key === key)
  if (!toggle) {
    throw new Error(`no ${key} toggle`)
  }
  return toggle
}

function stubStorage() {
  const writes: string[] = []
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: (_key: string, value: string) => writes.push(value),
  })
  return writes
}

test('removing a structure leaves the others as they were', () => {
  const view = makeView()
  const [first, second] = view.structures
  second!.setClickedStructureRanges([{ start: 3, end: 7 }])

  view.removeStructure(first!)
  expect(view.structures.length).toBe(1)
  expect(view.structures[0]!.url).toBe('b.cif')
  expect(view.structures[0]!.clickedStructureRanges).toEqual([
    {
      start: 3,
      end: 7,
    },
  ])
  // the pivot a superposition aligned against is gone, so the rest re-align
  expect(view.superposedCount).toBe(0)
})

test('a 2.x hidden structure loads and adds as show: false, and a snapshot writes show only when it is false', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', hidden: true }, { url: 'b.cif' }],
  })
  // @ts-expect-error the 2.x spelling, which the type no longer has
  view.addStructure({ url: 'c.cif', hidden: true })
  // @ts-expect-error the 2.x spelling, which the type no longer has
  view.addStructure({ url: 'd.cif', show: false, hidden: false })
  expect(view.structures.map(s => s.show)).toEqual([false, true, false, false])
  const snapshot = getSnapshot(view)
  expect(snapshot.structures.map(s => Object.hasOwn(s, 'show'))).toEqual([
    true,
    false,
    true,
    true,
  ])
  expect(snapshot.structures.some(s => Object.hasOwn(s, 'hidden'))).toBe(false)
  expect(getSnapshot(ProteinView.create(snapshot))).toEqual(snapshot)
  expect(view.report.structures.map(s => s.show)).toEqual([
    false,
    true,
    false,
    false,
  ])
})

// The removal settles after the action has returned, so reporting its failure
// by writing to `self` throws inside MST where nothing catches it.
test('a removal that fails reports through the notice action', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const view = makeView()
  mockRemove.mockRejectedValueOnce(new Error('plugin disposed'))
  view.setMolstarPluginContext(plugin)
  view.removeStructure(view.structures[0]!)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(view.notices).toEqual([new Error('plugin disposed')])
  logged.mockRestore()
})

test('a removal failing after the view unmounts leaves no notice', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const view = makeView()
  mockRemove.mockRejectedValueOnce(new Error('plugin disposed'))
  view.setMolstarPluginContext(plugin)
  view.removeStructure(view.structures[0]!)
  view.setMolstarPluginContext(undefined)
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(view.notices).toEqual([])
  expect(logged).toHaveBeenCalledWith(new Error('plugin disposed'))
  logged.mockRestore()
})

// A recomputed alignment or a failed recolor once went to the one error slot,
// and the ready marker read any error as finished, so a capture fired while
// the structure was still realigning.
test('a notice leaves the view loading, and repeats once', () => {
  const view = makeView()
  expect(view.showLoading).toBe(true)
  view.addNotice(new Error('the alignment was recomputed'))
  view.addNotice(new Error('the alignment was recomputed'))
  expect(view.notices).toHaveLength(1)
  expect(view.showLoading).toBe(true)
  view.dismissNotice(view.notices[0])
  expect(view.notices).toEqual([])
})

test("a figure notice goes with the sync that no longer finds it, beside the view's own", () => {
  const view = makeView()
  view.addNotice(new Error('superposition failed'))
  view.setFigureNotices('marks', ['mark A:999 is not in the structure'])
  view.setFigureNotices('distances', ['distance A:1 to A:2: no atoms'])
  expect(view.report.notices).toEqual([
    'superposition failed',
    'mark A:999 is not in the structure',
    'distance A:1 to A:2: no atoms',
  ])
  view.applyFigure({ marks: [{ site: 'A:99' }] })
  view.setFigureNotices('marks', [])
  expect(view.report.notices).toEqual([
    'superposition failed',
    'distance A:1 to A:2: no atoms',
  ])
})

// A notice names a mark by the index the view stores it at, what a session
// saved afterwards holds, and the line for a dropped one explains the shift
test('a mark a saved session drops says so, and the notices name the rest where the view stores them', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    marks: [
      // @ts-expect-error the 2.x none mark, which a saved session drops
      { site: 'A:1', mark: 'none' },
      { site: 'A:1', mark: 'sphere', encoding: { size: { value: 5 } } },
    ],
    distances: [{ a: 'A:1', b: 'A:2', structure: 3 }],
  })
  expect(view.report.notices).toEqual([
    'marks[0] was dropped on load, a none mark with no label, which draws nothing; the marks after it are numbered one place lower',
    "distances[0] was dropped on load, its structure 3 is past the view's 1; the distances after it are numbered one place lower",
    "marks[0].encoding.size.value is 5, a multiple of the default thickness, not px as a host display's is: it draws 5 times as thick",
  ])
  expect(getSnapshot(view)).not.toHaveProperty('droppedOnLoad')
  view.applyFigure({ distances: [] })
  expect(view.report.notices).toHaveLength(1)
})

test('a size or strokeWidth above 3 notes that it is a multiple of the default thickness, not px', () => {
  const view = makeView()
  view.applyFigure({
    marks: [
      { site: 'A:1', encoding: { size: { value: 3 } } },
      { site: 'A:2', encoding: { size: { value: 4 } } },
    ],
    distances: [
      { a: 'A:1', b: 'A:2', encoding: { strokeWidth: { value: 8 } } },
    ],
  })
  expect(view.report.notices).toEqual([
    "marks[1].encoding.size.value is 4, a multiple of the default thickness, not px as a host display's is: it draws 4 times as thick",
    "distances[0].encoding.strokeWidth.value is 8, a multiple of the default thickness, not px as a host display's is: it draws 8 times as thick",
  ])
})

test('a dismissed figure notice stays dismissed until the figure changes', () => {
  const view = makeView()
  const line = 'mark A:999 is not in the structure'
  view.setFigureNotices('marks', [line])
  view.dismissNotice(line)
  expect(view.shownNotices).toEqual([])
  view.setFigureNotices('marks', [line])
  expect(view.shownNotices).toEqual([])
  view.applyFigure({ marks: [{ site: 'A:999' }, { site: 'A:1' }] })
  view.setFigureNotices('marks', [line])
  expect(view.shownNotices).toEqual([line])
})

test('a Mol* that failed to start settles the view', () => {
  const view = makeView()
  view.setError(new Error('Could not create a WebGL rendering context'))
  expect(view.showLoading).toBe(false)
})

// The view menu used to repeat the header's four toggles, the color menu and
// a third copy of "restore hidden tracks", then bury the rest under "Advanced".
test('the view menu carries actions and the Tune menu carries toggles', () => {
  const view = makeView()
  const labels = view
    .menuItems()
    .map(item => ('label' in item ? item.label : undefined))
  expect(labels).toEqual([
    'Add structure...',
    'Remove structure',
    'Go to residue...',
    'Clear selection',
    'Import manual alignment...',
    'Re-superpose structures (TM-align)',
    'Restore hidden feature tracks',
  ])

  const toggles: string[] = [
    ...view.displayToggles,
    ...view.behaviorToggles,
  ].map(t => t.label)
  expect(toggles).toContain('Show Mol* controls')
  expect(
    labels.some(label => typeof label === 'string' && toggles.includes(label)),
  ).toBe(false)
})

function disabledMenuItems(view: View) {
  return view
    .menuItems()
    .flatMap(item =>
      'label' in item && 'disabled' in item && item.disabled
        ? [item.label]
        : [],
    )
}

test('a view-menu action is disabled until there is something for it to do', () => {
  const view = makeView()
  expect(disabledMenuItems(view)).toEqual([
    'Go to residue...',
    'Clear selection',
    'Restore hidden feature tracks',
  ])

  const [first, second] = view.structures
  first!.setStructureData({
    entities: [{ entityId: '1', seq: 'MEEPQ', seqIds: [], chains: ['A'] }],
  })
  second!.setClickedStructureRanges([{ start: 3, end: 7 }])
  first!.hideFeatureType('Helix')
  expect(disabledMenuItems(view)).toEqual([])

  view.removeStructure(second!)
  expect(disabledMenuItems(view)).toEqual([
    'Clear selection',
    'Re-superpose structures (TM-align)',
  ])
})

test('importing an alignment needs a structure with a transcript', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
  })
  expect(disabledMenuItems(view)).toContain('Import manual alignment...')
})

// the only structure carries the transcript and genome link an added one copies
// from it, and the view's own close button already takes the whole view away
test('a view of one structure offers no Remove structure', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
  })
  const labels = view
    .menuItems()
    .map(item => ('label' in item ? item.label : undefined))
  expect(labels).not.toContain('Remove structure')
})

// Each structure with a choice gets a radio list under its own name
test('the Assembly menu lists only the structures with a choice', async () => {
  const view = makeView()
  const [first, second] = view.structures
  const molstarStructures = [
    await parseStructure([{ asym: 'A', entity: '1', residues: ['MET'] }]),
  ]
  first!.setStructureData({
    molstarStructures,
    assemblies: [{ id: '1', wholeModel: false }],
  })
  second!.setStructureData({
    molstarStructures,
    assemblies: [{ id: '1', wholeModel: true }],
  })
  const menu = view
    .menuItems()
    .find(item => 'label' in item && item.label === 'Assembly')
  expect(menu).toMatchObject({
    subMenu: [
      {
        label: 'a.cif',
        subMenu: [
          { label: 'Assembly 1', type: 'radio', checked: true },
          {
            label: 'Deposited model (every chain)',
            type: 'radio',
            checked: false,
          },
        ],
      },
    ],
  })
})

test('a behavior toggle changes this view and is not remembered', () => {
  const view = makeView()
  const stored: string[] = []
  vi.stubGlobal('localStorage', {
    getItem: () => null,
    setItem: (k: string) => stored.push(k),
  })
  view.behaviorToggles[0]!.toggle()
  expect(view.showHighlight).toBe(true)
  expect(stored).toEqual([])
  vi.unstubAllGlobals()
})

// A view-wide banner reading "Failed to fetch" names neither which structure
// nor what it was fetching, and a structure stuck at loading never settles.
test('a failed structure reports on its own line and stops being pending', () => {
  const view = makeView()
  const [first, second] = view.structures
  first!.setError(new Error('HTTP 404 fetching a.cif'))

  expect(first!.statusMessage).toBe('HTTP 404 fetching a.cif')
  expect(first!.loading).toBe(false)
  expect(second!.statusMessage).toBeUndefined()
  expect(view.notices).toEqual([])
})

// Two copies of one entry are a real thing to open, and their loading lines
// read the same; keyed on the text, React logs a duplicate key, which the e2e
// console gate fails on.
test('two structures loading the same file get one overlay line each', () => {
  const entry: ProteinStructureSpec = { pdbId: '1TUP' }
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [entry, entry],
  })
  const messages = view.loadingMessages
  expect(messages.map(m => m.message)).toEqual(['Loading 1TUP', 'Loading 1TUP'])
  expect(new Set(messages.map(m => m.id)).size).toBe(2)
})

test('clearing the selection puts every structure down', () => {
  const view = makeView()
  for (const structure of view.structures) {
    structure.setClickedStructureRanges([{ start: 1, end: 2 }])
    structure.setSelectedFeatureId('feature-1')
  }

  view.clearSelection()
  for (const structure of view.structures) {
    expect(structure.clickedStructureRanges).toEqual([])
    expect(structure.selectedFeatureId).toBeUndefined()
  }
})

test('a selection made in one alignment panel puts the other structures down', () => {
  const view = makeView()
  const [first, second] = view.structures
  second!.setClickedStructureRanges([{ start: 1, end: 2 }])

  first!.selectResidues(3, 7)
  expect(first!.clickedStructureRanges).toEqual([{ start: 3, end: 7 }])
  expect(second!.clickedStructureRanges).toEqual([])
})

test('a click on an alignment gap puts every structure down', () => {
  const view = makeView()
  const [first, second] = view.structures
  first!.setClickedStructureRanges([{ start: 1, end: 2 }])
  second!.setClickedStructureRanges([{ start: 1, end: 2 }])
  second!.setSelectedFeatureId('feature-1')

  first!.clickAlignmentPosition(0)
  for (const structure of view.structures) {
    expect(structure.clickedStructureRanges).toEqual([])
    expect(structure.selectedFeatureId).toBeUndefined()
  }
})

test('one alignment panel is open: the seeded structure, else the first', () => {
  const plain = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }, { url: 'b.cif' }, { url: 'c.cif' }],
  })
  expect(plain.alignmentStructure?.url).toBe('a.cif')

  const seeded = ProteinView.create({
    type: 'ProteinView',
    structures: [
      { url: 'a.cif' },
      { url: 'b.cif', initialResidues: { start: 248, end: 248 } },
    ],
  })
  expect(seeded.alignmentStructure?.url).toBe('b.cif')

  seeded.openAlignmentOf(seeded.structures[0]!)
  expect(seeded.alignmentStructure?.url).toBe('a.cif')
})

test('removing a structure keeps the open panel on the structure it was on', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }, { url: 'b.cif' }, { url: 'c.cif' }],
  })
  view.openAlignmentOf(view.structures[2]!)
  view.removeStructure(view.structures[0]!)
  expect(view.alignmentStructure?.url).toBe('c.cif')

  view.removeStructure(view.structures[1]!)
  expect(view.alignmentStructure?.url).toBe('b.cif')
})

// 1TUP and 2OCJ have the same chain names, so a distance moved onto the other
// crystal would draw there without a complaint
test("removing a structure drops its marks and distances and keeps the others' on theirs", () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }, { url: 'b.cif' }, { url: 'c.cif' }],
    marks: [{ site: 'A:1' }, { site: 'A:2', structure: 2 }],
    distances: [
      { a: 'A:1', b: 'A:2', structure: 1 },
      { a: 'A:3', b: 'A:4', structure: 2 },
    ],
  })
  view.removeStructure(view.structures[0]!)
  expect(view.marks).toEqual([{ site: 'A:2', structure: 1 }])
  expect(view.distances).toEqual([
    { a: 'A:1', b: 'A:2', structure: 0 },
    { a: 'A:3', b: 'A:4', structure: 1 },
  ])
})

test('minor feature types are omitted until every track is shown', () => {
  const view = makeView()
  const structure = view.structures[0]!
  structure.hideFeatureType('Natural variant')
  expect(structure.omittedFeatureTypes.has('Helix')).toBe(true)
  expect(structure.omittedFeatureTypes.has('Region')).toBe(false)
  expect(structure.omittedFeatureTypes.has('Natural variant')).toBe(true)

  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {} })
  view.toggleSetting('showAllFeatureTracks')
  vi.unstubAllGlobals()
  expect(structure.omittedFeatureTypes.has('Helix')).toBe(false)
  expect(structure.omittedFeatureTypes.has('Natural variant')).toBe(true)
})

test('dragging the track handle resizes every lane, within limits', () => {
  const view = makeView()
  const structure = view.structures[0]!
  expect(structure.laneHeight).toBe(9)

  structure.resizeTracks(6)
  expect(view.trackHeight).toBe(14)
  expect(view.structures[1]!.laneHeight).toBe(16)

  structure.resizeTracks(-100)
  expect(structure.trackHeight).toBe(2)
  structure.resizeTracks(1000)
  expect(structure.trackHeight).toBe(40)
})

// A drag writes `trackHeight` and leaves `compactTracks` alone, so the box read
// checked over 40px lanes and its first click gave 12px rather than 8.
test('the compact toggle reads the lane height, not the flag under it', () => {
  const dragged = makeView()
  dragged.structures[0]!.resizeTracks(1000)
  expect(toggleOf(dragged, 'compactTracks').checked).toBe(false)

  const writes = stubStorage()
  toggleOf(dragged, 'compactTracks').toggle()
  expect(dragged.compactTracks).toBe(true)
  expect(dragged.trackHeight).toBeUndefined()
  expect(dragged.structures[0]!.trackHeight).toBe(COMPACT_TRACK_HEIGHT)
  expect(writes).toEqual([JSON.stringify({ compactTracks: true })])

  const declared = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', userProvidedTranscriptSequence: 'MEEPQ' }],
    trackHeight: 5,
    compactTracks: false,
  })
  expect(toggleOf(declared, 'compactTracks').checked).toBe(true)
  toggleOf(declared, 'compactTracks').toggle()
  vi.unstubAllGlobals()
  expect(declared.trackHeight).toBeUndefined()
  expect(declared.structures[0]!.trackHeight).toBe(NORMAL_TRACK_HEIGHT)
})

const TRACK_TOGGLES = ['showAllFeatureTracks', 'compactTracks'] as const
const PANEL_TOGGLES = ['showProteinTracks', 'autoScrollAlignment'] as const

function disabledKeys(view: View) {
  return view.displayToggles.filter(t => t.disabled).map(t => t.key)
}

// The alignment panel holds the track rows, so with either hidden the toggles
// under it were enabled no-ops that still wrote a preference.
test('a toggle is disabled while a setting it needs is off', () => {
  expect(disabledKeys(makeView())).toEqual([])

  const noPanel = makeView({ showAlignment: false })
  expect(new Set(disabledKeys(noPanel))).toEqual(
    new Set([...PANEL_TOGGLES, ...TRACK_TOGGLES]),
  )

  const noTracks = makeView({ showProteinTracks: false })
  expect(new Set(disabledKeys(noTracks))).toEqual(new Set(TRACK_TOGGLES))
})

const DNA = {
  entityId: '1',
  seq: 'ACGT',
  seqIds: [1, 2, 3, 4],
  chains: ['E'],
  nucleicAcid: true,
}
const PROTEIN = {
  entityId: '2',
  seq: 'MKAA',
  seqIds: [1, 2, 3, 4],
  chains: ['A'],
}

// A structure with no transcript and no protein chain to show has no sequence
// panel, so the toggles for it changed nothing on screen. One still loading
// may yet have one.
test('the panel toggles are disabled, with why, once no structure has a transcript or a protein chain', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
  })
  const structure = view.structures[0]!
  expect(view.noPanelReason).toBeUndefined()
  expect(disabledKeys(view)).toEqual([])

  structure.setStructureData({ entities: [] })
  expect(new Set(disabledKeys(view))).toEqual(
    new Set(['showAlignment', ...PANEL_TOGGLES, ...TRACK_TOGGLES]),
  )
  expect(view.noPanelReason).toBe(
    'No structure in this view has a chain to show',
  )

  structure.setStructureData({ entities: [DNA] })
  expect(structure.panelAlignment).toBeUndefined()
  expect(view.noPanelReason).toBe(
    'The sequence panel draws protein chains, and the chain shown is DNA or RNA',
  )

  structure.setStructureData({ entities: [DNA, PROTEIN] })
  expect(view.noPanelReason).toBeUndefined()
  expect(disabledKeys(view)).toEqual([])

  structure.chooseEntity('1')
  expect(structure.panelAlignment).toBeUndefined()
  expect(view.noPanelReason).toMatch(/DNA or RNA/)
})

test('a failed structure with no transcript leaves no panel to draw', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
  })
  view.structures[0]!.setLoadError(new Error('404'))
  expect(view.noPanelReason).toBe(
    'No structure in this view has a chain to show',
  )
})

// The panel opens on the first structure, but the second's header row offers
// its own once the panel is shown, which a disabled toggle prevented.
test('a panel toggle stays enabled while any structure has a transcript', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    showAlignment: false,
    structures: [
      { url: 'a.cif' },
      { url: 'b.cif', userProvidedTranscriptSequence: 'MEEPQ' },
    ],
  })
  expect(view.noPanelReason).toBeUndefined()
  expect(disabledKeys(view)).not.toContain('showAlignment')
})

test('a disabled toggle changes nothing and stores nothing', () => {
  const view = makeView({ showAlignment: false })
  const writes = stubStorage()
  for (const key of [...PANEL_TOGGLES, ...TRACK_TOGGLES]) {
    const before = view[key]
    toggleOf(view, key).toggle()
    expect(view[key]).toBe(before)
  }
  expect(writes).toEqual([])

  toggleOf(view, 'showAlignment').toggle()
  vi.unstubAllGlobals()
  expect(view.showAlignment).toBe(true)
  expect(writes).toEqual([JSON.stringify({ showAlignment: true })])
})

test('the Tune menu offers exactly the remembered settings', () => {
  expect(new Set(makeView().displayToggles.map(t => t.key))).toEqual(
    new Set(PERSISTED_SETTINGS),
  )
})

// The tutorial links open a multi-chain entry with the panel hidden, where no
// row is the open one and so no row had a picker.
test('every row offers the chain picker while the alignment panel is hidden', () => {
  const structures = [
    { url: 'a.cif', userProvidedTranscriptSequence: 'MEEPQ' },
    { url: 'b.cif', userProvidedTranscriptSequence: 'MEEPQ' },
    { url: 'c.cif' },
  ]
  const shown = ProteinView.create({ type: 'ProteinView', structures })
  expect(shown.structures.map(s => shown.offersChainPicker(s))).toEqual([
    true,
    false,
    true,
  ])

  const hidden = ProteinView.create({
    type: 'ProteinView',
    structures,
    showAlignment: false,
  })
  expect(hidden.structures.map(s => hidden.offersChainPicker(s))).toEqual([
    true,
    true,
    true,
  ])
})

// dragging the resize handle past the top of the canvas used to leave a
// negative height the pointer had to travel all the way back out of
test('the canvas height has a floor', () => {
  const view = makeView()
  view.setHeight(-200)
  expect(view.height).toBe(100)
})

// Sessions and urls written before `color` carry a `colorScheme` name
test('a session that saved a colorScheme loads its color channel', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [],
    // @ts-expect-error the key `color` replaced, which the model no longer declares
    colorScheme: 'clinvar',
  })
  expect(view.colorSetting).toEqual({
    encoding: { color: { field: 'clinvarPathogenicCount' } },
    transform: [SOURCE_COLORS.clinvarPathogenicCount.step],
  })
})

test('a 2.x session coloring by a field that named a source loads its lookup, and a filter may test the column', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [
      {
        url: 'a.cif',
        filter: [{ field: 'clinvarPathogenicCount', gte: 1 }],
      },
    ],
    encoding: { color: { field: 'clinvarPathogenicCount' } },
  })
  expect(view.transform).toEqual([SOURCE_COLORS.clinvarPathogenicCount.step])
  expect(getSnapshot(view).transform).toEqual([
    SOURCE_COLORS.clinvarPathogenicCount.step,
  ])
  expect(resolvedColor(view.colorSetting, view.colorPresets)).toMatchObject({
    title: 'ClinVar pathogenic variants',
    paint: { type: 'threshold', names: ['0', '1', '2', '3', '4 or more'] },
  })
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      structures: [
        { url: 'a.cif', filter: [{ field: 'alphaMissense', valid: true }] },
      ],
      encoding: { color: { field: 'alphaMissense' } },
    }),
  ).not.toThrow()
})

test('the palette menu writes a source field by name, and it lifts as a saved one does', () => {
  const view = makeView()
  view.chooseColor({
    encoding: { color: { field: 'alphaMissense' } },
    transform: [],
  })
  expect(view.colorSetting).toEqual({
    encoding: { color: { field: 'alphaMissense' } },
    transform: [SOURCE_COLORS.alphaMissense.step],
  })
  expect(resolvedColor(view.colorSetting, view.colorPresets)).toMatchObject({
    title: 'AlphaMissense pathogenicity',
    paint: { type: 'ramp', domainMin: 0, domainMax: 1, domainMid: 0.5 },
  })
  view.chooseColor({
    encoding: { color: { field: 'clinvarPathogenicCount' } },
    transform: [],
  })
  expect(view.transform).toEqual([SOURCE_COLORS.clinvarPathogenicCount.step])
})

test('the hydrophobicity row follows a range the view color sets', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: {
      color: {
        field: 'hydrophobicity',
        scale: { range: ['#000000', '#ffffff'] },
      },
    },
  })
  const [structure] = view.structures
  expect(structure!.hydrophobicityScale?.paint(4.5)).toBe('#ffffff')
  view.setColor({ encoding: { color: { field: 'chain' } } })
  expect(structure!.hydrophobicityScale?.paint(4.5)).toBe('#e68c28')
  expect(() => {
    view.setColor({ encoding: { color: { field: 'chain', scale: 'red' } } })
  }).toThrow('encoding.color.scale is an object')
})

test('what the grammar only questions is a notice, not a refusal', () => {
  const view = makeView()
  view.setColor({
    encoding: { color: { field: 'chain', scale: { unknown: '#888888' } } },
  })
  expect(view.shownNotices).toEqual([
    expect.stringMatching(
      /^encoding\.color\.scale\.unknown: unknown paints every value domain leaves out/,
    ),
  ])
  view.dismissNotice(view.shownNotices[0])
  expect(view.shownNotices).toEqual([])
})

test('a 2.x session writing equal beside oneOf opens and notes the pair, which a fresh input refuses', () => {
  const chainPair = [{ field: 'chain', equal: 'C', oneOf: ['A', 'B'] }]
  const transform = [
    {
      type: 'lookup' as const,
      from: {
        trackId: 'vcf',
        filter: [{ field: 'FILTER', equal: 'PASS', oneOf: ['PASS'] }],
      },
      ops: [{ op: 'count' as const, as: 'n' }],
    },
  ]
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', filter: chainPair }],
    marks: [{ filter: [{ field: 'residue', equal: 12, oneOf: [12] }] }],
    transform,
  })
  expect(view.structures[0]!.filter).toEqual(chainPair)
  expect(view.transform).toEqual(transform)
  expect(view.shownNotices).toEqual([
    'structures[0].filter[0] writes equal "C" beside a oneOf not listing it: both must pass, so no value does; write one of them',
    'marks[0].filter[0] writes equal 12 beside a oneOf listing it: both must pass, so the oneOf adds nothing; write equal alone',
    'transform[0].from.filter[0] writes equal "PASS" beside a oneOf listing it: both must pass, so the oneOf adds nothing; write equal alone',
  ])
  view.setColor({ encoding: { color: { field: 'n' } }, transform })
  expect(() => {
    view.setColor({
      transform: [
        {
          ...transform[0],
          from: {
            trackId: 'vcf',
            filter: [{ field: 'QUAL', equal: 1, oneOf: [2] }],
          },
        },
      ],
    })
  }).toThrow(
    'transform[0].from.filter[0] writes equal 1 beside a oneOf not listing it',
  )
  expect(() => {
    view.addStructure({
      url: 'b.cif',
      filter: [...chainPair, { field: 'residue', gte: 200, lte: 100 }],
    })
  }).toThrow(
    /structures\[1\]\.filter\[0\] writes equal "C" beside a oneOf.*; structures\[1\]\.filter\[1\] selects nothing/,
  )
  expect(() => {
    view.applyFigure({
      marks: [{ filter: [{ field: 'chain', equal: 'A', oneOf: ['A'] }] }],
    })
  }).toThrow('marks[0].filter[0] writes equal "A" beside a oneOf listing it')
})

test('the genome-track dialog keeps a held equal beside oneOf, for either stat and whatever its key order', () => {
  const filter = [{ field: 'FILTER', equal: 'PASS', oneOf: ['PASS'] }]
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: { color: { field: 'count' } },
    transform: [
      {
        ops: [{ op: 'count', as: 'count' }],
        from: { filter, trackId: 'vcf' },
        type: 'lookup',
      },
    ],
  })
  for (const stat of ['max', 'count'] as const) {
    view.setColor(
      trackColorSetting(view.colorSetting, {
        trackId: 'vcf',
        stat,
        read: view.readBesideColor,
      }),
    )
  }
  expect(view.transform).toEqual([
    {
      type: 'lookup',
      from: { trackId: 'vcf', filter },
      ops: [{ op: 'count', as: 'count' }],
    },
  ])
  expect(() => {
    view.setColor({
      ...view.colorSetting,
      transform: [
        {
          type: 'lookup',
          from: {
            trackId: 'vcf',
            filter: [...filter, { field: 'QUAL', equal: 1, oneOf: [1] }],
          },
          ops: [{ op: 'count', as: 'count' }],
        },
      ],
    })
  }).toThrow('transform[0].from.filter[1] writes equal 1 beside a oneOf')
  expect(() => {
    view.setColor({
      ...view.colorSetting,
      transform: [
        {
          type: 'lookup',
          from: { trackId: 'other', filter },
          ops: [{ op: 'count', as: 'count' }],
        },
      ],
    })
  }).toThrow('transform[0].from.filter[0] writes equal "PASS" beside a oneOf')
})

test('a snapshot whose marks use the 1.24 spelling loads in the encoding spelling', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    // @ts-expect-error the spelling 1.24 read, which the type no longer has
    marks: [{ site: 'A:220', style: 'stick', color: '#d1007a' }],
  })
  expect(view.marks).toEqual([
    {
      site: 'A:220',
      mark: 'stick',
      encoding: { color: { value: '#d1007a' } },
    },
  ])
})

test('a 2.x structure’s chains load as the chain predicate in front of its filter, and the view stores no chains', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [
      { url: 'a.cif', chains: ['B'], filter: [{ field: 'residue', lte: 184 }] },
      { url: 'b.cif', chains: [] },
    ],
  })
  expect(view.structures[0]!.filter).toEqual([
    { field: 'chain', oneOf: ['B'] },
    { field: 'residue', lte: 184 },
  ])
  expect(view.structures[1]!.filter).toBeUndefined()
  const snapshot = getSnapshot(view)
  expect(snapshot.structures[0]).not.toHaveProperty('chains')
  expect(getSnapshot(ProteinView.create(snapshot)).structures).toEqual(
    snapshot.structures,
  )
})

test('a structure added at runtime lifts its chains too', () => {
  const view = makeView()
  view.addStructure({ url: 'c.cif', chains: ['A', 'C'] })
  expect(view.structures.at(-1)?.filter).toEqual([
    { field: 'chain', oneOf: ['A', 'C'] },
  ])
})

test('a structure added at runtime is checked and lifts its lookups as a snapshot’s is, and refused whole', () => {
  const view = makeView()
  expect(() => {
    // @ts-expect-error a chain id string, which is the refusal
    view.addStructure({ url: 'c.cif', chains: 'A' })
  }).toThrow(
    'structures[2].chains is a list of author chain ids such as ["A"], not "A"',
  )
  expect(() => {
    view.addStructure({ url: 'c.cif', filter: [{ field: 'bogus', equal: 1 }] })
  }).toThrow('structures[2].filter[0].field is one of')
  expect(view.structures).toHaveLength(2)
  expect(view.transform).toEqual([])
  view.addStructure({
    url: 'c.cif',
    filter: [{ field: 'alphaMissense', gt: 0.5 }],
  })
  expect(view.transform).toEqual([SOURCE_COLORS.alphaMissense.step])
  expect(view.structures.at(-1)?.filter).toEqual([
    { field: 'alphaMissense', gt: 0.5 },
  ])
})

test('chains that are not a list of chain ids are refused by name', () => {
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      // @ts-expect-error a chain id string, which is the refusal
      structures: [{ url: 'a.cif', chains: 'B' }],
    }),
  ).toThrow(
    'structures[0].chains is a list of author chain ids such as ["A"], not "B"',
  )
})

test('a launch’s chains and filter are checked as written, by their own names', () => {
  const launched = (structure: object) => () =>
    ProteinView.create(
      proteinViewSnapshot({ structures: [{ url: 'a.cif', ...structure }] }),
    )
  expect(
    launched({ chains: ['A'], filter: [{ field: 'resdue', lte: 5 }] }),
  ).toThrow('structures[0].filter[0].field is one of')
  expect(launched({ chains: [1] })).toThrow(
    'structures[0].chains is a list of author chain ids such as ["A"], not [1]',
  )
  expect(launched({ chains: 5 })).toThrow(
    'structures[0].chains is a list of author chain ids such as ["A"], not 5',
  )
})

const AF_LOOKUP = {
  type: 'lookup',
  from: { trackId: 'af' },
  ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
} as const

test('a structure filters on a lookup column of the view’s color setting', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', filter: [{ field: 'af', gte: 0.01 }] }],
    encoding: { color: { field: 'chain' } },
    transform: [AF_LOOKUP],
  })
  expect(view.structures[0]!.filter).toEqual([{ field: 'af', gte: 0.01 }])
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      structures: [{ url: 'a.cif', filter: [{ field: 'af', gte: 0.01 }] }],
    }),
  ).toThrow(
    'structures[0].filter[0].field is one of plddt, chain, secondaryStructure, hydrophobicity, residueName, bFactor, moleculeType, mappedChain, exon, residue, position, not "af"',
  )
})

test('a menu choice the view refuses goes to the session’s notifications, and leaves the color alone', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', filter: [{ field: 'af', gte: 0.01 }] }],
    encoding: { color: { field: 'af' } },
    transform: [AF_LOOKUP],
  })
  view.chooseColor({ encoding: { color: { field: 'chain' } }, transform: [] })
  expect(notifyError).toHaveBeenCalledWith(
    'structures[0].filter[0].field is one of plddt, chain, secondaryStructure, hydrophobicity, residueName, bFactor, moleculeType, mappedChain, exon, residue, position, not "af"',
    expect.any(Error),
  )
  expect(view.encoding.color?.field).toBe('af')
  view.chooseColor({
    transform: [AF_LOOKUP],
    encoding: { color: { field: 'chain' } },
  })
  expect(view.encoding.color?.field).toBe('chain')
})

test('a saved color that is refused opens with no color, and the filter on a lookup column still reads', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', filter: [{ field: 'af', gte: 0.01 }] }],
    encoding: { color: { field: 'af', scale: { type: 'nonsense' } } },
    transform: [AF_LOOKUP],
  })
  expect(view.encoding).toEqual({})
  expect(view.transform).toEqual([AF_LOOKUP])
  expect(view.structures[0]!.filter).toEqual([{ field: 'af', gte: 0.01 }])
})

test('a saved 3.x session whose chains contradict its filter opens, drawing nothing there under a banner line', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [
      {
        url: 'a.cif',
        chains: ['A'],
        filter: [{ field: 'chain', oneOf: ['B'] }],
      },
    ],
  })
  expect(view.shownNotices).toContain(
    'structures[0].filter selects nothing: no chain passes every predicate on it',
  )
  expect(() => {
    view.addStructure({
      url: 'b.cif',
      chains: ['A'],
      filter: [{ field: 'chain', oneOf: ['B'] }],
    })
  }).toThrow(
    'structures[1].filter selects nothing: no chain passes every predicate on it',
  )
})

test('a saved session whose lookups do not read still opens, its filter named for the column it tests', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', filter: [{ field: 'af', gte: 0.01 }] }],
    transform: [AF_LOOKUP, { ...AF_LOOKUP, ops: [{ op: 'min', as: 'af' }] }],
  })
  expect(view.transform).toEqual([])
  expect(view.structures[0]!.statusMessage).toBe(
    'The filter on af draws nothing: no lookup gives af',
  )
  expect(view.shownNotices).toContain(
    'encoding.color and transform were dropped on load: transform[1] gives the column af, which transform[0] already gives; give one of them another name with `as` or `fields`',
  )
  view.setColor({ encoding: { color: { field: 'chain' } } })
  expect(view.encoding.color?.field).toBe('chain')
})

test('a color that drops a column a structure’s filter tests is refused', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', filter: [{ field: 'af', gte: 0.01 }] }],
    transform: [AF_LOOKUP],
  })
  expect(() => {
    view.setColor({ encoding: { color: { field: 'chain' } } })
  }).toThrow(
    'structures[0].filter[0].field is one of plddt, chain, secondaryStructure, hydrophobicity, residueName, bFactor, moleculeType, mappedChain, exon, residue, position, not "af"',
  )
  view.setColor({
    transform: [AF_LOOKUP],
    encoding: { color: { field: 'af' } },
  })
  expect(view.encoding.color?.field).toBe('af')
})

test('a filter or a mark that names a source lifts its lookup into transform, on load, setColor and applyFigure', () => {
  const amStep = SOURCE_COLORS.alphaMissense.step
  const clinVarStep = SOURCE_COLORS.clinvarPathogenicCount.step
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [
      { url: 'a.cif', filter: [{ field: 'alphaMissense', gte: 0.564 }] },
    ],
  })
  expect(view.transform).toEqual([amStep])
  expect(getSnapshot(ProteinView.create(getSnapshot(view))).transform).toEqual([
    amStep,
  ])
  view.setColor({ encoding: { color: { field: 'chain' } }, transform: [] })
  expect(view.transform).toEqual([amStep])
  view.applyFigure({
    marks: [
      { mark: 'stick', filter: [{ field: 'clinvarPathogenicCount', gte: 1 }] },
    ],
  })
  expect(view.transform).toEqual([amStep, clinVarStep])
})

test("3.0's alignmentDomain color lifts to the alignment's two lookups and the mark drawing its sites, after the marks written", () => {
  const { alignmentDomain, alignmentSite } = SOURCE_COLORS
  const written = { site: 'A:1', mark: 'sphere' } as const
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: { color: { field: 'alignmentDomain' } },
    marks: [written],
  })
  expect(view.transform).toEqual([alignmentDomain.step, alignmentSite.step])
  expect(view.marks).toEqual([written, ALIGNMENT_SITES_MARK])
  expect(getSnapshot(ProteinView.create(getSnapshot(view)))).toEqual(
    getSnapshot(view),
  )
  expect(view.alignmentSitesToggle).toEqual({ checked: true })

  // the menu's other colors keep the mark and the lookup it reads
  view.chooseColor({ encoding: { color: { field: 'chain' } }, transform: [] })
  expect(view.marks).toEqual([written, ALIGNMENT_SITES_MARK])
  expect(view.transform).toEqual([alignmentSite.step])
  expect(view.alignmentSitesToggle).toEqual({ checked: true })

  view.toggleAlignmentSites()
  expect(view.marks).toEqual([written])
  expect(view.alignmentSitesToggle).toBeUndefined()

  // the menu's entry draws the sites again, once
  view.chooseColor({
    encoding: { color: { field: 'alignmentDomain' } },
    transform: [],
  })
  view.chooseColor({
    encoding: { color: { field: 'alignmentDomain' } },
    transform: [],
  })
  expect(view.marks).toEqual([written, ALIGNMENT_SITES_MARK])
  expect(view.transform).toEqual([alignmentDomain.step, alignmentSite.step])
  view.toggleAlignmentSites()
  expect(view.alignmentSitesToggle).toEqual({ checked: false })
  view.toggleAlignmentSites()
  expect(view.marks).toEqual([written, ALIGNMENT_SITES_MARK])
  expect(notifyError).not.toHaveBeenCalled()
})

test("the alignment's sites checkbox holds one mark however its keys are ordered, through off, on, another color and a reload", () => {
  const sitesMarks = (marks: readonly unknown[] | undefined) =>
    (marks ?? []).filter(m => isAlignmentSitesMark(m)).length
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: { color: { field: 'alignmentDomain' } },
  })
  expect(view.alignmentSitesToggle).toEqual({ checked: true })
  view.toggleAlignmentSites()
  expect(view.alignmentSitesToggle).toEqual({ checked: false })
  expect(sitesMarks(view.marks)).toBe(0)
  view.toggleAlignmentSites()
  expect(view.alignmentSitesToggle).toEqual({ checked: true })
  expect(sitesMarks(view.marks)).toBe(1)
  view.toggleAlignmentSites()
  expect(view.alignmentSitesToggle).toEqual({ checked: false })
  expect(sitesMarks(view.marks)).toBe(0)
  view.toggleAlignmentSites()
  view.chooseColor({ encoding: { color: { field: 'chain' } }, transform: [] })
  view.chooseColor({
    encoding: { color: { field: 'alignmentDomain' } },
    transform: [],
  })
  expect(sitesMarks(view.marks)).toBe(1)
  const reloaded = ProteinView.create(getSnapshot(view))
  expect(sitesMarks(reloaded.marks)).toBe(1)
  reloaded.toggleAlignmentSites()
  expect(reloaded.alignmentSitesToggle).toEqual({ checked: false })
  expect(reloaded.marks).toEqual([])
  expect(notifyError).not.toHaveBeenCalled()
})

test("the color menu keeps a session's own alignmentSite column a mark reads, and the sites checkbox is disabled over it", () => {
  const own: ValuesMapLookup = {
    type: 'lookup',
    from: { values: { 3: 'mine' } },
    as: 'alignmentSite',
  }
  const mine: FilterMark = {
    mark: 'sphere',
    filter: [{ field: 'alignmentSite', valid: true }],
  }
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: { color: { field: 'alignmentDomain' } },
    transform: [own],
    marks: [mine],
  })
  expect(view.transform).toEqual([own, SOURCE_COLORS.alignmentDomain.step])
  expect(view.alignmentSitesToggle).toEqual({
    checked: false,
    disabled:
      "The session's own alignmentSite column holds its values, not the alignment's sites",
  })
  const menuPicks = (field: string) => {
    view.chooseColor({
      encoding: { color: { field } },
      transform: view.stepsKeptBesideColor,
    })
  }
  menuPicks('chain')
  expect(view.transform).toEqual([own])
  menuPicks('alignmentDomain')
  expect(view.transform).toEqual([own, SOURCE_COLORS.alignmentDomain.step])
  expect(view.marks).toEqual([mine])
  expect(notifyError).not.toHaveBeenCalled()
})

test('the sites checkbox takes away the mark a session holds over its own alignmentSite column', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: { color: { field: 'chain' } },
    transform: [
      { type: 'lookup', from: { values: { 3: 'mine' } }, as: 'alignmentSite' },
    ],
    marks: [ALIGNMENT_SITES_MARK],
  })
  expect(view.alignmentSitesToggle).toEqual({ checked: true })
  view.toggleAlignmentSites()
  expect(view.marks).toEqual([])
  expect(view.alignmentSitesToggle).toBeUndefined()
})

test('the toggle takes away every copy of the sites mark a saved session holds', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    encoding: { color: { field: 'alignmentDomain' } },
    transform: [
      SOURCE_COLORS.alignmentDomain.step,
      SOURCE_COLORS.alignmentSite.step,
    ],
    marks: [
      ALIGNMENT_SITES_MARK,
      { site: 'A:1', mark: 'sphere' },
      {
        encoding: { color: { field: 'alignmentSite' } },
        filter: [{ valid: true, field: 'alignmentSite' }],
        mark: { atoms: 'sidechain', type: 'stick' },
      },
    ],
  })
  expect(view.alignmentSitesToggle).toEqual({ checked: true })
  view.toggleAlignmentSites()
  expect(view.marks).toEqual([{ site: 'A:1', mark: 'sphere' }])
  expect(view.alignmentSitesToggle).toEqual({ checked: false })
})

test('a color that drops a column a mark’s filter or color reads is refused', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    transform: [AF_LOOKUP],
    marks: [
      { mark: 'stick', filter: [{ field: 'af', gte: 0.01 }] },
      {
        mark: 'sphere',
        filter: [{ field: 'plddt', lt: 50 }],
        encoding: { color: { field: 'af' } },
      },
    ],
  })
  expect(() => {
    view.setColor({ encoding: { color: { field: 'chain' } } })
  }).toThrow(
    'marks[0].filter[0].field is one of plddt, chain, secondaryStructure, hydrophobicity, residueName, bFactor, moleculeType, mappedChain, exon, residue, position, not "af"; marks[1].encoding.color.field is a field of the view or a lookup column, not "af"',
  )
  expect(() => {
    view.applyFigure({
      marks: [{ mark: 'stick', filter: [{ field: 'gnomad', gte: 0.01 }] }],
    })
  }).toThrow('marks[0].filter[0].field is one of')
})

test('a filter mark that names no structure draws on every one, and outlives a removal', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }, { url: 'b.cif' }],
    marks: [
      { mark: 'stick', filter: [{ field: 'plddt', lt: 50 }] },
      { mark: 'stick', filter: [{ field: 'plddt', lt: 50 }], structure: 1 },
      { site: 'A:1' },
    ],
  })
  const [first, second] = view.structures
  expect(view.filterMarksOn(first)).toHaveLength(1)
  expect(view.filterMarksOn(second)).toHaveLength(2)
  view.removeStructure(first!)
  expect(view.marks).toEqual([
    { mark: 'stick', filter: [{ field: 'plddt', lt: 50 }] },
    { mark: 'stick', filter: [{ field: 'plddt', lt: 50 }], structure: 0 },
  ])
})

test('a snapshot and setColor refuse valid on a column a default fills', () => {
  const site: ValuesMapLookup = {
    type: 'lookup',
    from: { values: { 12: 'G12C' } },
    as: 'site',
  }
  const structures = [
    { url: 'a.cif', filter: [{ field: 'site', valid: false }] },
  ]
  const message =
    'structures[0].filter[0].valid is refused: the default of the lookup making site gives every residue a value; leave the default out to test the residues the lookup leaves out'
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      structures,
      transform: [{ ...site, default: 'other' }],
    }),
  ).toThrow(message)
  const view = ProteinView.create({
    type: 'ProteinView',
    structures,
    transform: [site],
  })
  expect(() => {
    view.setColor({
      transform: [{ ...site, default: 'other' }],
      encoding: { color: { field: 'site' } },
    })
  }).toThrow(message)
})

test('a snapshot whose filter does not read is refused with the reason', () => {
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      structures: [
        // @ts-expect-error a residue bound is a number, which is the refusal
        { url: 'a.cif', filter: [{ field: 'residue', lte: '184' }] },
      ],
    }),
  ).toThrow('structures[0].filter[0].lte is a number, not "184"')
})

test('a snapshot whose marks do not parse is refused with the reason', () => {
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      structures: [{ url: 'a.cif' }],
      marks: [{ site: 'not a site' }],
    }),
  ).toThrow('marks[0].site is a site such as')
})

test('a saved session keeps the marks on its structures and drops one past them', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }, { url: 'b.cif' }],
    marks: [
      { site: 'A:1', structure: 1 },
      { site: 'A:2', structure: 2 },
    ],
    distances: [{ a: 'A:1', b: 'A:2', structure: 2 }],
  })
  expect(view.marks).toEqual([{ site: 'A:1', structure: 1 }])
  expect(view.distances).toEqual([])
})

test('a saved session whose color cannot be painted still opens, uncolored', () => {
  const unknown = ProteinView.create({
    type: 'ProteinView',
    structures: [],
    // @ts-expect-error a color no CSS names
    color: { field: 'alphaMissense', range: ['bleu', '#0000ff'] },
  })
  // the lookup the field lifted to reads alone, so it stays for a filter
  expect(unknown.colorSetting).toEqual({
    encoding: {},
    transform: [SOURCE_COLORS.alphaMissense.step],
  })
  const unknownField = ProteinView.create({
    type: 'ProteinView',
    structures: [],
    encoding: { color: { field: 'nonesuch' } },
  })
  expect(unknownField.encoding).toEqual({ color: { field: 'nonesuch' } })
  expect(unknownField.shownNotices[0]).toMatch(/"nonesuch" is none of/)
})

test('applyFigure refuses a mark on a structure the view lacks', () => {
  const view = makeView()
  expect(() => {
    view.applyFigure({ marks: [{ site: 'A:1', structure: 2 }] })
  }).toThrow(
    "marks[0].structure is the index of one of the view's 2 structures, not 2",
  )
})

const FIGURE: ProteinFigure = {
  camera: {
    position: [10, 20, 30],
    target: [1, 2, 3],
    up: [0, 1, 0],
    radius: 12,
    mode: 'orthographic',
  },
  surface: { encoding: { opacity: { value: 0.4 } } },
  marks: [{ site: 'A:248', mark: 'sphere' }],
  distances: [{ a: 'A:46@NZ', b: 'A:80@NZ' }],
  silhouettes: { show: true },
  occlusion: { show: true },
}

test('applyFigure sets each figure property and the snapshot carries it', () => {
  const view = makeView()
  view.applyFigure(FIGURE)
  const snapshot = getSnapshot(view)
  expect(snapshot).toMatchObject(FIGURE)
  expect(ProteinView.create(snapshot)).toMatchObject(FIGURE)
})

test('a 1.x surface opacity lifts to the channel when a session loads', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [],
    // @ts-expect-error the 1.x spelling, which the model no longer declares
    surface: { opacity: 0.3 },
  })
  expect(view.surface).toEqual({ encoding: { opacity: { value: 0.3 } } })
})

test('applyFigure refuses a thickness not above 0 and at most 10, and a saved session drops it', () => {
  const view = makeView()
  expect(() => {
    view.applyFigure({
      marks: [{ site: 'A:1', encoding: { size: { value: 0 } } }],
    })
  }).toThrow('marks[0].encoding.size.value is a number above 0')
  expect(view.marks).toBeUndefined()
  expect(
    ProteinView.create({
      type: 'ProteinView',
      structures: [{ url: 'a.cif' }],
      distances: [
        { a: 'A:1', b: 'A:2', encoding: { strokeWidth: { value: 11 } } },
      ],
    }).distances,
  ).toEqual([{ a: 'A:1', b: 'A:2' }])
})

test('a surface member the view does not read is refused by name', () => {
  const view = makeView()
  expect(() => {
    view.applyFigure({
      // @ts-expect-error a surface reads an encoding, which is the refusal
      surface: { colour: 'red', encoding: { fill: {}, opacity: { alpha: 1 } } },
    })
  }).toThrow(
    'surface.colour is not a member of a surface, which takes show and an encoding; surface.encoding.fill is not a channel of a surface, which reads opacity; surface.encoding.opacity.alpha is not a member of an opacity, which takes a value; surface.encoding.opacity.value is a number from 0 to 1, not undefined',
  )
})

const TWO_X_FLAGS = { silhouettes: true, occlusion: false }

test('a boolean silhouettes or occlusion is shorthand for the part it stands for, on every input', () => {
  // @ts-expect-error the stored spelling is the part
  const view = ProteinView.create({ type: 'ProteinView', ...TWO_X_FLAGS })
  expect(view.silhouettes).toEqual({ show: true })
  expect(view.occlusion).toEqual({ show: false })
  const snapshot = getSnapshot(view)
  expect(getSnapshot(ProteinView.create(snapshot))).toEqual(snapshot)
  view.applyFigure({ silhouettes: false, occlusion: true })
  expect(view.silhouettes).toEqual({ show: false })
  expect(view.occlusion).toEqual({ show: true })
  expect(() => {
    // @ts-expect-error a part takes show alone, which is the refusal
    view.applyFigure({ occlusion: { show: 'yes', strength: 2 } })
  }).toThrow(
    'occlusion.strength is not a member of a part, which takes show; occlusion.show is true or false, not "yes"',
  )
  view.applyFigure({ occlusion: { show: false } })
  expect(view.occlusion).toEqual({ show: false })
})

test('applyFigure leaves the properties it does not name, and clears an undefined one', () => {
  const view = makeView()
  view.applyFigure({ marks: [{ site: 'A:1' }], silhouettes: { show: true } })
  view.applyFigure({ surface: {} })
  expect(view.marks).toEqual([{ site: 'A:1' }])
  expect(view.silhouettes).toEqual({ show: true })
  expect(view.surface).toEqual({})
  view.applyFigure({ marks: undefined, silhouettes: undefined })
  expect(view.marks).toBeUndefined()
  expect(view.silhouettes).toBeUndefined()
  expect(view.surface).toEqual({})
})

test('a figure change is one set of patches, which undo reverts', () => {
  const view = makeView()
  view.applyFigure({ marks: [{ site: 'A:1' }] })
  const before = getSnapshot(view)
  const recorder = recordPatches(view)
  view.applyFigure({ marks: [{ site: 'A:2' }], occlusion: { show: true } })
  recorder.stop()
  expect(recorder.patches.map(p => p.path).sort()).toEqual([
    '/marks',
    '/occlusion',
  ])
  recorder.undo()
  expect(getSnapshot(view)).toEqual(before)
})

test('applyFigure refuses a camera that does not place the eye, with every reason', () => {
  const view = makeView()
  expect(() => {
    view.applyFigure({
      camera: {
        // @ts-expect-error two numbers is not a point, which is the refusal
        position: [1, 2],
        target: [0, 0, 0],
        up: [0, 0, 0],
        radius: -1,
        // @ts-expect-error not a projection Mol* has
        mode: 'fisheye',
      },
    })
  }).toThrow(
    'camera.position is three numbers such as [0, 1, 0], not [1,2]; camera.up is [0, 0, 0], which points nowhere; camera.radius is a positive number, not -1; camera.mode is perspective or orthographic, not "fisheye"',
  )
  expect(() => {
    view.applyFigure({
      camera: { position: [1, 1, 1], target: [1, 1, 1], up: [0, 1, 0] },
    })
  }).toThrow('camera.position is camera.target, so the eye looks nowhere')
  expect(view.camera).toBeUndefined()
})

test('applyFigure refuses the whole change when any of it does not read', () => {
  const view = makeView()
  expect(() => {
    view.applyFigure({
      marks: [{ site: 'A:1' }],
      surface: { encoding: { opacity: { value: 2 } } },
      // @ts-expect-error a part is an object, which is the refusal
      silhouettes: 'yes',
      distances: [{ a: 'A:1', b: '??' }],
    })
  }).toThrow(
    'distances[0].b is a site such as A:248, A:248@NH2, MOV or G:*, not ??; surface.encoding.opacity.value is a number from 0 to 1, not 2; silhouettes is an object such as { show: true }, not "yes"',
  )
  expect(view.marks).toBeUndefined()
  expect(view.silhouettes).toBeUndefined()
})

const TWO_X_MARKS = [
  { site: 'A:*', mark: 'none', label: 'VHL' },
  {
    site: 'A:12',
    mark: 'spheres',
    label: 'G12',
    encoding: { color: { value: '#d62728' } },
  },
  { site: 'A:13', mark: 'none' },
]

test('a 2.x session’s labelled marks load as text marks and save that way', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
    // @ts-expect-error the 2.x spelling, which the type no longer has
    marks: TWO_X_MARKS,
  })
  expect(view.marks).toEqual([
    { site: 'A:*', mark: 'text', encoding: { text: { value: 'VHL' } } },
    {
      site: 'A:12',
      mark: 'sphere',
      encoding: { color: { value: '#d62728' } },
    },
    {
      site: 'A:12',
      mark: 'text',
      encoding: { text: { value: 'G12' }, color: { value: '#d62728' } },
    },
  ])
  const snapshot = getSnapshot(view)
  expect(getSnapshot(ProteinView.create(snapshot)).marks).toEqual(
    snapshot.marks,
  )
  // @ts-expect-error the 2.x spelling, which the type no longer has
  view.applyFigure({ marks: [{ site: 'A:1', mark: 'stick', label: 'x' }] })
  expect(view.marks).toEqual([
    { site: 'A:1', mark: 'stick' },
    { site: 'A:1', mark: 'text', encoding: { text: { value: 'x' } } },
  ])
})

test('applyFigure lifts a 2.x plural mark type to the singular, as a saved session does', () => {
  const view = makeView()
  // @ts-expect-error the 2.x spelling, which the type no longer has
  view.applyFigure({ marks: [{ site: 'A:1', mark: 'spheres' }] })
  expect(view.marks).toEqual([{ site: 'A:1', mark: 'sphere' }])
})

test('applyFigure takes a mark as the host’s { type } and stores the type', () => {
  const view = makeView()
  view.applyFigure({ marks: [{ site: 'A:1', mark: { type: 'stick' } }] })
  expect(view.marks).toEqual([{ site: 'A:1', mark: 'stick' }])
})

test('a typed figure takes the 3.0 shorthands, and the view stores them in full', () => {
  const view = makeView()
  view.applyFigure({
    marks: [
      { site: 'A:1', mark: { type: 'sphere' }, encoding: { size: 0.5 } },
      {
        site: 'A:1',
        mark: { type: 'text' },
        encoding: { text: { value: 'G12' }, size: 2 },
      },
      { filter: [{ field: 'plddt', lt: 50 }], encoding: { size: 0.8 } },
    ],
    distances: [{ a: 'A:1', b: 'A:2', encoding: { strokeWidth: 2 } }],
    surface: { encoding: { opacity: 0.3 } },
    silhouettes: true,
  })
  expect(view.marks).toEqual([
    { site: 'A:1', mark: 'sphere', encoding: { size: { value: 0.5 } } },
    {
      site: 'A:1',
      mark: 'text',
      encoding: { text: { value: 'G12' }, size: { value: 2 } },
    },
    {
      filter: [{ field: 'plddt', lt: 50 }],
      encoding: { size: { value: 0.8 } },
    },
  ])
  expect(view.distances).toEqual([
    { a: 'A:1', b: 'A:2', encoding: { strokeWidth: { value: 2 } } },
  ])
  expect(view.surface).toEqual({ encoding: { opacity: { value: 0.3 } } })
  expect(view.silhouettes).toEqual({ show: true })
})

const TWO_X_LEGEND = [
  { site: 'A:57', legend: 'active site' },
  {
    site: 'A:58',
    legend: 'active site',
    encoding: { color: { value: 'red' } },
  },
]

test('a 2.x mark legend loads and applies as its color’s name, which keys the mark', () => {
  const view = ProteinView.create({ type: 'ProteinView', marks: TWO_X_LEGEND })
  const named = [
    {
      site: 'A:57',
      encoding: { color: { value: '#f28e2b', name: 'active site' } },
    },
    {
      site: 'A:58',
      encoding: { color: { value: 'red', name: 'active site' } },
    },
  ]
  expect(view.marks).toEqual(named)
  expect(view.markKey).toEqual([{ label: 'active site', color: '#f28e2b' }])
  view.applyFigure({ marks: [] })
  view.applyFigure({ marks: TWO_X_LEGEND })
  expect(view.marks).toEqual(named)
})

test('applyFigure checks a mark against the structure it draws on', () => {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif', chains: ['B', 'G'] }],
  })
  expect(() => {
    view.applyFigure({ marks: [{ site: 'G:*', mark: 'cartoon' }] })
  }).toThrow('marks[0] draws chain G as a cartoon over the one the structure')
})

test('applyFigure names a key that is not a figure property', () => {
  const view = makeView()
  expect(() => {
    // @ts-expect-error a misspelled key, which is the refusal
    view.applyFigure({ marcs: [] })
  }).toThrow(
    'a figure sets camera, surface, marks, distances, silhouettes, occlusion, not marcs',
  )
})

test('a snapshot whose camera does not read is refused with the reason', () => {
  expect(() =>
    ProteinView.create({
      type: 'ProteinView',
      structures: [{ url: 'a.cif' }],
      camera: {
        position: [0, 0, 1],
        target: [0, 0, 0],
        up: [0, 1, 0],
        radius: 0,
      },
    }),
  ).toThrow('camera.radius is a positive number, not 0')
})

test('reading the camera before Mol* has a canvas says so', () => {
  expect(() => makeView().currentCamera()).toThrow(
    'the view has no Mol* canvas yet',
  )
})

test('the key is of what the structures were last painted by', () => {
  const view = makeView()
  expect(view.colorKey).toBeUndefined()
  view.setPaintedColor({
    kind: 'field',
    field: 'plddt',
    title: 'pLDDT',
    paint: {
      type: 'threshold',
      cuts: [70],
      colors: ['#ff7d45', '#0053d6'],
      names: ['low', 'high'],
    },
  })
  expect(view.colorKey).toEqual({
    kind: 'table',
    title: 'pLDDT',
    entries: [
      { label: 'low', color: '#ff7d45' },
      { label: 'high', color: '#0053d6' },
    ],
  })
})

test('a structure that draws a residue its field gives no value puts the (no value) row in the key', async () => {
  const view = makeView()
  const molstarStructure = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'UNK'] },
  ])
  view.structures[0]!.setStructureData({
    molstarStructures: [molstarStructure],
  })
  const painted = {
    kind: 'field',
    field: 'hydrophobicity',
    title: 'Hydrophobicity',
    paint: { type: 'ramp', scale: 'linear', domainMin: -4.5, domainMax: 4.5 },
  } as const
  view.setPaintedColor(painted)
  expect(view.colorKey).toMatchObject({ kind: 'ramp', noValue: undefined })
  view.setPaintedColor({ ...painted, unvalued: new Set([molstarStructure]) })
  expect(view.colorKey).toMatchObject({
    kind: 'ramp',
    noValue: { label: '(no value)', color: '#cccccc' },
  })
})

test('each structure has an id of its own, and the structure color deals them first seen first, keeping one that leaves', () => {
  const view = makeView()
  const ids = view.structures.map(s => s.structureId)
  expect(new Set(ids)).toHaveProperty('size', 2)
  view.dealStructureIds([ids[1]!])
  view.dealStructureIds(ids)
  expect(view.dealtStructureIds).toEqual([ids[1], ids[0]])
  expect(view.colorPresets.structure?.scale).toMatchObject({
    type: 'ordinal',
    domain: [ids[1], ids[0]],
    names: ['b.cif', 'a.cif'],
  })
  view.removeStructure(view.structures[1]!)
  expect(view.colorPresets.structure?.scale).toMatchObject({
    domain: [ids[1], ids[0]],
    names: ['', 'a.cif'],
  })
})

test('the structure color keeps each structure’s color as another is added and one is removed', () => {
  const Session = types.model({ views: types.array(ProteinView) })
  const [view] = Session.create({
    views: [
      {
        type: 'ProteinView',
        structures: [{ url: 'a.cif' }, { url: 'b.cif' }],
      },
    ],
  }).views
  view!.setColor({ encoding: { color: { field: 'structure' } } })
  const colors = () => {
    const resolved = resolvedColor(view!.colorSetting, view!.colorPresets, {
      observed: view!.structures.map(s => s.structureId),
    })
    return resolved?.kind === 'field' && resolved.paint.type === 'ordinal'
      ? resolved.paint.colors
      : {}
  }
  const [first, second] = view!.structures.map(s => s.structureId)
  const before = colors()
  expect(before[first!]).not.toBe(before[second!])
  view!.addStructure({ url: 'c.cif' })
  const third = view!.structures[2]!.structureId
  expect(colors()).toEqual({ ...before, [third]: colors()[third] })
  view!.removeStructure(view!.structures[0]!)
  expect(colors()[second!]).toBe(before[second!])
  view!.addStructure({ url: 'd.cif' })
  expect(colors()[second!]).toBe(before[second!])
  expect(colors()[third]).not.toBe(colors()[view!.structures[2]!.structureId])
})

test('removing the last structure clears what the key shows', () => {
  const view = makeView()
  view.setPaintedColor({ kind: 'value', color: '#ff0000' })
  for (const structure of [...view.structures]) {
    view.removeStructure(structure)
  }
  expect(view.paintedColor).toBeUndefined()
})
