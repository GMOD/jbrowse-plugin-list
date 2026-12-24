import { lazy } from 'react'

import { BaseViewModel } from '@jbrowse/core/pluggableElementTypes'
import { getSession, getTrackName } from '@jbrowse/core/util'
import { ElementId } from '@jbrowse/core/util/types/mst'
import { addDisposer, getPath, isAlive, types } from '@jbrowse/mobx-state-tree'
import { autorun } from 'mobx'
import {
  ALIGNMENT_ALGORITHM_VALUES,
  DEFAULT_ALIGNMENT_ALGORITHM,
} from 'p2s_mapper'

import { isRecord } from '../LaunchProteinView/utils/isRecord'
import { resolveShortLaunch } from '../LaunchProteinViewExtensionPoint/resolveShortLaunch'
import { alignmentScaleOf } from './alignmentDomains'
import { applyColorTheme, drawsUnvaluedResidue } from './applyColorTheme'
import {
  ALIGNMENT_SITES_MARK,
  fieldsRead,
  isAlignmentSitesMark,
  expandedColor,
  storedColorSetting,
  withColorMarks,
  writtenColumns,
} from './color/expandedColor'
import { isProteinField } from './color/presets'
import { colorKeyOf, viewPresets } from './color/resolve'
import {
  checkedColorSetting,
  colorNotices,
  columnNamesOf,
  keptBesideColor,
  lookupColumns,
  missingStructureNotices,
  transformWithoutStructure,
  valuedColumnsOf,
} from './color/setting'
import {
  MAX_TRACK_HEIGHT,
  MIN_TRACK_HEIGHT,
  NORMAL_TRACK_HEIGHT,
  trackHeightOf,
} from './constants'
import { drawnResidueIds } from './drawnResidueIds'
import { exonGroupLabel, exonTitle } from './exons'
import { applyFigureStyle } from './figureStyle'
import { makeSelectionFramer, structuresSettled } from './frameSelection'
import { readLaunchSpec, withoutStructure } from './launchSpec'
import loadMolstar from './loadMolstar'
import { makeLociChannel } from './lociChannel'
import { thicknessNotices } from './markEncoding'
import { markLegend } from './markLegend'
import {
  checkedFigureChange,
  checkedStoredFigure,
  markProblems,
  partDrawn,
} from './markProblems'
import { measurementNotices, syncMeasurements } from './measurements'
import { watchMolstarActivity } from './molstarActivity'
import { defaultDisplayName } from './proteinViewSpec'
import {
  noFigureNotices,
  reportFigureNotices,
  reportPluginFailure,
} from './reportPluginFailure'
import {
  checkedStructureFilters,
  filterPairLines,
  filterProblems,
  pairNotices,
  transformPairLines,
} from './residueFilter'
import {
  drawsOn,
  isFilterMark,
  syncResidueMarks,
  unmatchedMarkNotices,
} from './residueMarks'
import { applySavedCamera, keepSavedCamera, liveCamera } from './savedCamera'
import {
  highlightCameraSnapshot,
  syncSessionHighlightMarks,
} from './sessionHighlights'
import { countedPaint, showLoading } from './showLoading'
import {
  type PersistedSetting,
  type PersistedSettings,
  readStoredSettings,
  storeSetting,
  withStoredSettings,
} from './storedSettings'
import { makeStructureLoader } from './structureLoader'
import Structure from './structureModel'
import { drawOnlyTableResidues } from './structurePipeline'
import { makeStructureSuperposer } from './structureSuperposer'
import { setStructuresHidden } from './structureVisibility'
import { superposeOnProblems } from './superposeOn'
import { syncSurfaces } from './surface'
import { upgradeSnapshot } from './upgradeSnapshot'
import { errorMessage } from './util'
import { attachViewInteractions } from './viewInteractions'

import type { PaintedColor } from './applyColorTheme'
import type { ColorChannel, ColorSetting, LookupStep } from './color/setting'
import type { FigurePart } from './markProblems'
import type { DistanceMeasurement } from './measurements'
import type {
  AlignmentZoom,
  ProteinFigure,
  ProteinStructureSpec,
} from './proteinViewSpec'
import type { FigureNoticeKind } from './reportPluginFailure'
import type { FilterMark, MarkColorKey, ResidueMark } from './residueMarks'
import type { SavedCamera } from './savedCamera'
import type { JBrowsePluginProteinStructureModel } from './structureModel'
import type { SuperpositionKey } from './structureSuperposer'
import type { SuperposeOn } from './superposeOn'
import type { ProteinSurface } from './surface'
import type { Instance } from '@jbrowse/mobx-state-tree'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'
import type { AlignmentAlgorithm } from 'p2s_mapper'

const MIN_HEIGHT = 100

function isStructureList(x: unknown): x is ProteinStructureSpec[] {
  return Array.isArray(x) && x.every(isRecord)
}

// a saved view's color, filters and figure, checked as a launch's are
function checkedStoredView(snapshot: Record<string, unknown>) {
  const { encoding, transform, ...rest } = snapshot
  const {
    marks: colorMarks,
    written: { columns, valued },
    ...setting
  } = storedColorSetting({ encoding, transform }, fieldsRead(rest))
  const structures = checkedStructureFilters(
    isStructureList(rest.structures) ? rest.structures : undefined,
    columns,
    valued,
  )
  const marks = Array.isArray(rest.marks)
    ? withColorMarks(rest.marks, colorMarks)
    : (colorMarks ?? rest.marks)
  return {
    ...checkedStoredFigure({ ...rest, marks, structures }, structures, {
      columns,
      valued,
    }),
    ...setting,
  }
}

function storedView(snapshot: Record<string, unknown>) {
  try {
    return { view: checkedStoredView(snapshot), problem: undefined }
  } catch (e) {
    return { view: bareView(snapshot), problem: errorMessage(e) }
  }
}

// a saved view whose color, filters or figure do not read, without them
function bareView({
  encoding: _encoding,
  transform: _transform,
  marks: _marks,
  distances: _distances,
  camera: _camera,
  surface: _surface,
  silhouettes: _silhouettes,
  occlusion: _occlusion,
  superposeOn: _superposeOn,
  structures,
  ...rest
}: Record<string, unknown>) {
  return {
    ...rest,
    ...(isStructureList(structures)
      ? {
          structures: structures.map(
            ({ filter: _filter, chains: _chains, ...structure }) => structure,
          ),
        }
      : {}),
  }
}

const NO_STRUCTURE_IDS: readonly string[] = []

function noPaintedColor(): PaintedColor | undefined {
  return undefined
}

const NO_MARK_KEYS: readonly MarkColorKey[] = []

// Queued on the session rather than mounted in the view's body, which is not
// there while Mol* loads, after it fails, or while the view is minimized
const AddStructureDialog = lazy(() => import('./components/AddStructureDialog'))
const ManualAlignmentDialog = lazy(
  () => import('./components/ManualAlignmentDialog'),
)
const GoToResidueDialog = lazy(() => import('./components/GoToResidueDialog'))

interface DisplaySetting {
  key: PersistedSetting
  label: string
  requires?: readonly PersistedSetting[]
}

// `requires` names the settings a toggle does nothing without: the alignment
// panel holds the track rows, and the track rows are all the track settings
// change.
const DISPLAY_SETTINGS: readonly DisplaySetting[] = [
  { key: 'showAlignment', label: 'Show alignment' },
  {
    key: 'showProteinTracks',
    label: 'Show feature tracks',
    requires: ['showAlignment'],
  },
  {
    key: 'showAllFeatureTracks',
    label: 'Show minor features and hydrophobicity',
    requires: ['showAlignment', 'showProteinTracks'],
  },
  {
    key: 'compactTracks',
    label: 'Compact tracks',
    requires: ['showAlignment', 'showProteinTracks'],
  },
  {
    key: 'autoScrollAlignment',
    label: 'Auto-scroll alignment to hovered position',
    requires: ['showAlignment'],
  },
  { key: 'showControls', label: 'Show Mol* controls' },
]

// What a click and a highlight do, as opposed to what the panel shows. Named
// here rather than in storedSettings because the view deliberately does not
// remember them for the next one.
const BEHAVIOR_SETTINGS = [
  ['showHighlight', 'Shade aligned residues (3D and panel)'],
  ['zoomToBaseLevel', 'Zoom to base level on click'],
] as const

type BehaviorSetting = (typeof BEHAVIOR_SETTINGS)[number][0]

function assemblyItems(structure: JBrowsePluginProteinStructureModel) {
  return structure.assemblyChoices.map(({ value, label, checked }) => ({
    label,
    type: 'radio' as const,
    checked,
    onClick: () => {
      structure.setAssembly(value)
    },
  }))
}

// A structure with one way to build it offers no choice; with several
// structures open, each choice sits under its structure's name.
function assemblyMenu(structures: JBrowsePluginProteinStructureModel[]) {
  const choosable = structures.filter(s => s.assemblyChoices.length > 1)
  const [only] = choosable
  return only === undefined
    ? []
    : [
        {
          label: 'Assembly',
          subMenu:
            structures.length === 1
              ? assemblyItems(only)
              : choosable.map(s => ({
                  label: s.label,
                  subMenu: assemblyItems(s),
                })),
        },
      ]
}

/**
 * #stateModel ProteinView
 * A Mol* view of one or more structures, each mapped to a transcript, linked to
 * a LinearGenomeView residue to codon
 *
 * extends
 * - BaseViewModel
 */
function stateModelFactory() {
  return types
    .compose(
      'ProteinView',
      BaseViewModel,
      types.model({
        /**
         * #property
         * id of the view, generated when a snapshot leaves it out
         */
        id: ElementId,
        /**
         * #property
         * the view type
         */
        type: types.literal('ProteinView'),
        /**
         * #property
         * the structures the view shows, each with the transcript feature it
         * connects to and their pairwise alignment
         */
        structures: types.array(Structure),

        /**
         * #property
         * show Mol*'s own controls in the 3D view
         */
        showControls: false,
        /**
         * #property
         * height of the view, px
         */
        height: types.optional(types.number, 650),

        /**
         * #property
         * shade the residues aligned to the connected transcript, in 3D and in
         * the alignment panel
         */
        showHighlight: false,
        /**
         * #property
         * a residue click zooms the connected genome view to the codon, where off
         * it only centers the view there
         */
        zoomToBaseLevel: true,
        /**
         * #property
         * scroll the alignment panel to the position hovered in the genome view
         * or the structure
         */
        autoScrollAlignment: false,
        /**
         * #property
         * how the alignment panel spends its width: `residues` draws a letter
         * per column and scrolls, `fit` shares the panel's width among every
         * column so the whole protein shows, its letters dropped once a column
         * is narrower than one
         */
        alignmentZoom: types.optional(
          types.enumeration(['residues', 'fit']),
          'residues',
        ),
        /**
         * #property
         * the channels every loaded structure is drawn by: `color`, the
         * host's color channel over a protein field (see PROTEIN_FIELDS) or
         * a lookup column; no color is Mol*'s default
         */
        encoding: types.optional(types.frozen<{ color?: ColorChannel }>(), {}),
        /**
         * #property
         * the lookup steps that join a genome track's features or a
         * session's values to each residue, as columns a channel reads
         */
        transform: types.optional(types.frozen<readonly LookupStep[]>(), []),
        /**
         * #property
         * a fixed camera (see SavedCamera) that load and Reset Zoom both
         * restore, in place of framing the whole scene or the labelled
         * highlights
         */
        camera: types.frozen<SavedCamera | undefined>(),
        /**
         * #property
         * a translucent molecular surface over each structure's polymer (see
         * ProteinSurface), colored as the cartoon is; absent draws none
         */
        surface: types.frozen<ProteinSurface | undefined>(),
        /**
         * #property
         * dashed distances drawn between two sites of a structure, each
         * labelled in angstroms (see DistanceMeasurement); `structure` is the
         * index into `structures`, the first by default
         */
        distances: types.frozen<DistanceMeasurement[] | undefined>(),
        /**
         * #property
         * sites, or the residues a filter passes, drawn on their own as
         * spheres, sticks, a cartoon or text (see ResidueMark): a partner's
         * residue, a ligand, a pocket, a partner protein, every pathogenic
         * residue
         */
        marks: types.frozen<ResidueMark[] | undefined>(),
        /**
         * #property
         * what a saved session lost on load, one line each for the banner;
         * never saved
         */
        loadNotices: types.frozen<readonly string[]>([]),
        /**
         * #property
         * silhouettes around every object, a part (see FigurePart,
         * applyFigureStyle)
         */
        silhouettes: types.frozen<FigurePart | undefined>(),
        /**
         * #property
         * ambient occlusion, darkening crevices and folds, a part (see
         * applyFigureStyle)
         */
        occlusion: types.frozen<FigurePart | undefined>(),
        /**
         * #property
         * the residues every fit of two chains of the transcript's protein is
         * made on (see SuperposeOn), in place of the rigid core of all their
         * pairs; absent fits on that core. A structure with too few pairs
         * there is placed as with no region, and says so in a notice
         */
        superposeOn: types.frozen<SuperposeOn | undefined>(),
        /**
         * #property
         * show the alignment panel of transcript and structure sequences under
         * the 3D view
         */
        showAlignment: true,
        /**
         * #property
         * show the feature tracks under the alignment, such as UniProt's
         * domains and sites
         */
        showProteinTracks: true,
        /**
         * #property
         * render the feature/residue tracks at reduced height
         */
        compactTracks: true,
        /**
         * #property
         * px height of one feature-track row once the tracks' resize handle
         * has been dragged; unset, `compactTracks` decides
         */
        trackHeight: types.maybe(types.number),
        /**
         * #property
         * also draw the feature types in MINOR_FEATURE_TYPES and the
         * hydrophobicity track
         */
        showAllFeatureTracks: false,
        /**
         * #property
         * which structure's alignment panel is open; unset opens the seeded
         * structure, else the first
         */
        alignmentStructureIndex: types.maybe(types.number),
        /**
         * #property
         * the algorithm that aligns the connected transcript's protein to each
         * structure's sequence
         */
        alignmentAlgorithm: types.optional(
          types.enumeration<AlignmentAlgorithm>(
            'AlignmentAlgorithm',
            ALIGNMENT_ALGORITHM_VALUES,
          ),
          DEFAULT_ALIGNMENT_ALGORITHM,
        ),
      }),
    )
    .preProcessSnapshot(
      (
        written: PersistedSettings & {
          displayName?: string
          structures?: ProteinStructureSpec[]
        } & Record<string, unknown>,
      ) => {
        const { snapshot, notices } = upgradeSnapshot(
          withStoredSettings(written, readStoredSettings()),
        )
        const { view, problem } = storedView(snapshot)
        return {
          ...view,
          displayName:
            written.displayName ?? defaultDisplayName(written.structures ?? []),
          loadNotices: problem
            ? [
                ...notices,
                `The saved view's color, filters and figure could not be read, so it opens without them: ${problem}`,
              ]
            : notices,
        }
      },
    )
    .postProcessSnapshot(({ loadNotices: _notices, ...snapshot }) => snapshot)
    .volatile(() => ({
      /**
       * #volatile
       * the view cannot draw at all: Mol* failed to start
       */
      error: undefined as unknown,
      /**
       * #volatile
       * failures worth reporting that leave the view working, such as a
       * superposition, a recolor or a navigation; the banner lists them and
       * the ready marker does not wait on them
       */
      notices: [] as unknown[],
      /**
       * #volatile
       * what the last recolor painted, which the key shows
       */
      paintedColor: noPaintedColor(),
      /**
       * #volatile
       * the marks and distances that draw nothing on their loaded structure,
       * one line each, as the last sync of each kind found them
       */
      figureNotices: noFigureNotices(),
      /**
       * #volatile
       * the figure notices dismissed since marks or distances last changed
       */
      dismissedFigureNotices: new Array<string>(),
      /**
       * #volatile
       */
      molstarPluginContext: undefined as PluginContext | undefined,
      /**
       * #volatile
       * the loads the last superposition covered, see
       * makeStructureSuperposer
       */
      superposedKeys: [] as readonly SuperpositionKey[],
      /**
       * #volatile
       * a superposition is under way in the current plugin
       */
      superposing: false,
      /**
       * #volatile
       * color and surface runs queued or in flight; the ready marker waits
       * for zero (see showLoading.ts)
       */
      paintsPending: 0,
      /**
       * #volatile
       * Mol* is running a task it reports or has renderables left to commit,
       * as its toast over the canvas says; the ready marker waits for it
       */
      molstarBusy: false,
      /**
       * #volatile
       * the ids of the structures the `structure` color has dealt a color,
       * first seen first and kept after a structure leaves, so neither a
       * reorder nor a removal recolors the rest
       */
      dealtStructureIds: NO_STRUCTURE_IDS,
      /**
       * #volatile
       * the keys of the filter marks colored by a field, as the last sync
       * of the marks resolved them
       */
      markColorKeys: NO_MARK_KEYS,
    }))

    .actions(self => ({
      /**
       * #action
       */
      countPaint(delta: number) {
        self.paintsPending += delta
      },
      /**
       * #action
       */
      setMolstarBusy(busy: boolean) {
        self.molstarBusy = busy
      },
    }))

    .actions(self => ({
      /**
       * #action
       */
      setHeight(n: number) {
        self.height = Math.max(n, MIN_HEIGHT)
      },
      /**
       * #action
       * Every lane of every feature track grows by the same px, so the track
       * area scales in proportion.
       */
      resizeTracks(distance: number) {
        self.trackHeight = Math.min(
          MAX_TRACK_HEIGHT,
          Math.max(MIN_TRACK_HEIGHT, trackHeightOf(self) + distance),
        )
      },
      /**
       * #action
       */
      setError(e: unknown) {
        self.error = e
      },
      /**
       * #action
       */
      addNotice(notice: unknown) {
        if (!self.notices.some(n => `${n}` === `${notice}`)) {
          self.notices = [...self.notices, notice]
        }
      },
      /**
       * #action
       */
      dismissNotice(notice: unknown) {
        const added = self.notices.includes(notice)
        self.notices = self.notices.filter(n => n !== notice)
        if (typeof notice === 'string' && !added) {
          self.dismissedFigureNotices = [...self.dismissedFigureNotices, notice]
        }
      },
      /**
       * #action
       */
      setFigureNotices(kind: FigureNoticeKind, notices: readonly string[]) {
        self.figureNotices = { ...self.figureNotices, [kind]: notices }
      },
      /**
       * #action
       */
      dealStructureIds(ids: readonly string[]) {
        self.dealtStructureIds = [
          ...self.dealtStructureIds,
          ...ids.filter(id => !self.dealtStructureIds.includes(id)),
        ]
      },
      /**
       * #action
       */
      setPaintedColor(color: PaintedColor | undefined) {
        self.paintedColor = color
      },
      /**
       * #action
       */
      setMarkColorKeys(keys: readonly MarkColorKey[]) {
        self.markColorKeys = keys
      },

      /**
       * #action
       * The view's color as `{ encoding: { color }, transform }`, or a color
       * channel alone. Throws on a setting it cannot paint.
       */
      setColor(color: unknown) {
        const lifted = expandedColor(color, fieldsRead(self))
        const { encoding, transform } = checkedColorSetting(lifted)
        const marks = withColorMarks(self.marks, lifted.marks)
        const held = lookupColumns(self.transform).map(column => column.name)
        // a column the view already lacks is no column this color drops
        const columns = [
          ...lookupColumns(transform).map(column => column.name),
          ...fieldsRead(self).filter(
            (field): field is string =>
              typeof field === 'string' &&
              !isProteinField(field) &&
              !held.includes(field),
          ),
        ]
        const valued = valuedColumnsOf(transform)
        const problems = [
          ...self.structures.flatMap((structure, i) =>
            filterProblems(
              structure.filter,
              `structures[${i}].filter`,
              columns,
              valued,
            ),
          ),
          ...markProblems(marks, self.structures, {
            freshlyWritten: false,
            columns,
            valued,
          }),
          ...transformPairLines(transform, self.transform),
        ]
        if (problems.length > 0) {
          throw new Error(problems.join('; '))
        }
        self.encoding = encoding
        self.transform = transform
        if (marks !== self.marks) {
          self.marks = marks
        }
      },
      /**
       * #action
       */
      setMolstarPluginContext(p?: PluginContext) {
        // The handles belong to the old plugin, so every structure is unloaded
        // and the loader loads it again when the view is moved or remounted
        if (p !== self.molstarPluginContext) {
          for (const structure of self.structures) {
            structure.clearMolstarStructures()
          }
        }
        self.molstarPluginContext = p
      },
      setSuperposedKeys(keys: readonly SuperpositionKey[]) {
        self.superposedKeys = keys
      },
      setSuperposing(superposing: boolean) {
        self.superposing = superposing
      },
      /**
       * #action
       * Adds a structure at runtime (e.g. the Add-structure dialog). Takes the
       * full declarative spec so a dialog-added structure is a first-class
       * citizen, identical to one hydrated from a launch snapshot: its
       * `chains` and `filter` are checked as a snapshot's are, a filter field
       * naming a source adds its lookup to `transform`, and a structure that
       * does not read is refused whole.
       */
      addStructure(structure: ProteinStructureSpec) {
        const { transform } = checkedColorSetting(
          expandedColor(
            { encoding: self.encoding, transform: self.transform },
            fieldsRead({ structures: [structure] }),
          ),
        )
        const checked = checkedStructureFilters(
          [structure],
          columnNamesOf(transform),
          valuedColumnsOf(transform),
          self.structures.length,
          filterPairLines([structure], 'structures', self.structures.length),
        )
        if (transform !== self.transform) {
          self.transform = transform
        }
        self.structures.push(...checked.map(spec => Structure.create(spec)))
      },
      /**
       * #action
       * Puts every structure's persistent selection down. The Mol* selection
       * is derived from it, so clearing the range clears the magenta.
       */
      clearSelection() {
        for (const structure of self.structures) {
          structure.setClickedStructureRanges([])
          structure.setSelectedFeatureId(undefined)
        }
      },
      /**
       * #action
       */
      openAlignmentOf(structure: JBrowsePluginProteinStructureModel) {
        self.alignmentStructureIndex = self.structures.indexOf(structure)
      },
    }))
    .actions(self => ({
      /**
       * #action
       * Takes a structure out of the view, and the loader takes what it drew
       * out of Mol*. The superposed
       * keys reset so the remaining structures are re-aligned against a
       * pivot that still exists, and every derived highlight follows the
       * structures array, so nothing is left pointing at a removed model.
       */
      removeStructure(structure: JBrowsePluginProteinStructureModel) {
        const removed = self.structures.indexOf(structure)
        const open = self.alignmentStructureIndex
        if (open !== undefined) {
          self.alignmentStructureIndex =
            removed === open ? undefined : removed < open ? open - 1 : open
        }
        self.marks = self.marks && withoutStructure(self.marks, removed)
        self.distances =
          self.distances && withoutStructure(self.distances, removed)
        self.transform = transformWithoutStructure(self.transform, removed)
        self.structures.remove(structure)
        if (self.structures.length === 0) {
          self.paintedColor = undefined
        }
        self.setSuperposedKeys([])
      },
      /**
       * #action
       * Sets the figure properties `change` names, checked as a snapshot's
       * are, and leaves the rest; a key given as undefined clears it. Refuses
       * the whole change, with every reason, if any of it does not read. A
       * mark that reads a field naming a source adds its lookup to
       * `transform`, as the color's field does.
       */
      applyFigure(change: ProteinFigure) {
        const { transform } = checkedColorSetting(
          expandedColor(
            { encoding: self.encoding, transform: self.transform },
            fieldsRead({ marks: change.marks }),
          ),
        )
        const figure = checkedFigureChange(change, self.structures, {
          columns: lookupColumns(transform).map(column => column.name),
          valued: valuedColumnsOf(transform),
        })
        if (transform !== self.transform) {
          self.transform = transform
        }
        if (Object.hasOwn(figure, 'camera')) {
          self.camera = figure.camera
        }
        if (Object.hasOwn(figure, 'surface')) {
          self.surface = figure.surface
        }
        if (Object.hasOwn(figure, 'marks')) {
          self.marks = figure.marks
        }
        if (Object.hasOwn(figure, 'distances')) {
          self.distances = figure.distances
        }
        if (
          Object.hasOwn(figure, 'marks') ||
          Object.hasOwn(figure, 'distances')
        ) {
          self.dismissedFigureNotices = []
        }
        if (Object.hasOwn(figure, 'silhouettes')) {
          self.silhouettes = figure.silhouettes
        }
        if (Object.hasOwn(figure, 'occlusion')) {
          self.occlusion = figure.occlusion
        }
        if (Object.hasOwn(figure, 'superposeOn')) {
          self.superposeOn = figure.superposeOn
        }
      },
      /**
       * #action
       * Fits every same-protein superposition on `superposeOn`'s residues,
       * or with undefined on each pair's rigid core, and superposes again;
       * throws, naming every reason, on a region that does not read.
       */
      setSuperposeOn(superposeOn: SuperposeOn | undefined) {
        const problems = superposeOnProblems(superposeOn)
        if (problems.length > 0) {
          throw new Error(problems.join('; '))
        }
        self.superposeOn = superposeOn
      },
    }))
    .views(self => ({
      /**
       * #getter
       * Whether the track lanes are drawn compact, read from their height
       * because a drag on the resize handle overrides `compactTracks`.
       */
      get tracksCompact() {
        return trackHeightOf(self) < NORMAL_TRACK_HEIGHT
      },
      /**
       * #method
       * The filter marks that draw on `structure`: those naming it, and those
       * naming no structure
       */
      filterMarksOn(structure: unknown): readonly FilterMark[] {
        const j = self.structures.findIndex(s => s === structure)
        return (self.marks ?? [])
          .filter(isFilterMark)
          .filter(mark => drawsOn(mark, j))
      },
      /**
       * #method
       * The index a mark, a distance or a row of values names `structure` by
       */
      indexOfStructure(structure: unknown) {
        return self.structures.findIndex(s => s === structure)
      },
      /**
       * #getter
       * The view's color setting, its channel and the lookups it reads
       */
      get colorSetting(): ColorSetting {
        return { encoding: self.encoding, transform: self.transform }
      },
      /**
       * #getter
       * The color menu's checkbox for the mark that draws the alignment's
       * sites as side chains, offered while the view holds it or colors by
       * the alignment's domains; unchecked, it is disabled while a step of
       * the session's own gives `alignmentSite`, which the mark would draw
       * instead, and checked it always takes the mark away
       */
      get alignmentSitesToggle() {
        return (self.marks ?? []).some(isAlignmentSitesMark)
          ? { checked: true }
          : self.encoding.color?.field === 'alignmentDomain'
            ? writtenColumns(self.transform).includes('alignmentSite')
              ? {
                  checked: false,
                  disabled:
                    "The session's own alignmentSite column holds its values, not the alignment's sites",
                }
              : { checked: false }
            : undefined
      },
      /**
       * #getter
       * The fields the view's structure filters and marks read
       */
      get readBesideColor() {
        return fieldsRead(self)
      },
      /**
       * #getter
       * The steps the color menu keeps under whatever color it picks; see
       * keptBesideColor
       */
      get stepsKeptBesideColor() {
        return keptBesideColor(self.transform, fieldsRead(self))
      },
      /**
       * #getter
       * The presets the color reads under: each protein field's, the exons'
       * numbering, and each lookup column's, titled by the track it reads or
       * in the colors the connected alignment deals the field it reads
       */
      get colorPresets() {
        const session = getSession(self)
        const exons = self.structures.find(
          s => s.transcriptExons,
        )?.transcriptExons
        return viewPresets(
          { encoding: self.encoding, transform: self.transform },
          {
            alignmentScale: alignmentScaleOf(
              self.structures.find(s => s.alignmentDomains)?.alignmentDomains,
            ),
            exonTitle: exons ? exonTitle(exons.numbering) : undefined,
            structures: self.dealtStructureIds.map(id => ({
              id,
              label:
                self.structures.find(s => s.structureId === id)?.label ?? '',
            })),
            trackName: trackId => {
              const conf = session.getTrackById(trackId)
              return conf ? getTrackName(conf, session) : trackId
            },
          },
        )
      },
    }))
    .actions(self => ({
      /**
       * #action
       * A menu toggle, remembered for views opened later. Only a toggle
       * persists: a spec's value is not the reader's preference.
       */
      toggleSetting(key: PersistedSetting) {
        const value = key === 'compactTracks' ? !self.tracksCompact : !self[key]
        self[key] = value
        if (key === 'compactTracks') {
          self.trackHeight = undefined
        }
        storeSetting(key, value)
      },
      /**
       * #action
       * The same for a toggle that changes behavior, which stays with this
       * view rather than following the reader to the next one.
       */
      toggleBehavior(key: BehaviorSetting) {
        self[key] = !self[key]
      },
      /**
       * #action
       */
      setAlignmentZoom(zoom: AlignmentZoom) {
        self.alignmentZoom = zoom
      },
      /**
       * #action
       * The Tune menu's fit toggle, remembered for views opened later as the
       * other panel toggles are
       */
      toggleAlignmentFit() {
        const zoom = self.alignmentZoom === 'fit' ? 'residues' : 'fit'
        self.alignmentZoom = zoom
        storeSetting('alignmentZoom', zoom)
      },
      /**
       * #action
       * What a menu or dialog sets the color through: a setting the view
       * refuses goes to the session's notifications, naming the reason.
       */
      chooseColor(color: unknown) {
        try {
          self.setColor(color)
        } catch (e) {
          getSession(self).notifyError(errorMessage(e), e)
        }
      },
      /**
       * #action
       * Adds the mark that draws the alignment's sites as side chains, or
       * takes it away
       */
      toggleAlignmentSites() {
        const marks = self.marks ?? []
        try {
          self.applyFigure({
            marks: marks.some(isAlignmentSitesMark)
              ? marks.filter(mark => !isAlignmentSitesMark(mark))
              : [...marks, ALIGNMENT_SITES_MARK],
          })
        } catch (e) {
          getSession(self).notifyError(errorMessage(e), e)
        }
      },
    }))
    .actions(self => ({
      afterAttach() {
        // Apply the chosen color theme whenever it changes, a structure
        // finishes loading (its Mol* structures arrive once their
        // representation is built, so the theme has something to recolor),
        // the mapped chain changes, or a placed-value source answers; the
        // surface is built first so it takes the same theme.
        // runs queue so two surface builds never overlap, and only the
        // latest run paints, since an earlier one can finish last
        addDisposer(
          self,
          autorun(() => {
            const unseen = self.structures
              .map(s => s.structureId)
              .filter(id => !self.dealtStructureIds.includes(id))
            if (unseen.length > 0) {
              self.dealStructureIds(unseen)
            }
          }),
        )
        let colorRun = 0
        let colorQueue: Promise<unknown> = Promise.resolve()
        addDisposer(
          self,
          autorun(() => {
            const {
              molstarPluginContext,
              colorSetting: setting,
              colorPresets: presets,
              surface,
            } = self
            const exonCount =
              self.structures.find(s => s.transcriptExons)?.transcriptExons
                ?.blocks.length ?? 0
            const exons = Array.from(
              { length: exonCount },
              (_, i) => `${i + 1}`,
            )
            const structures = self.structures.flatMap(s =>
              s.molstarStructures.map(molstarStructure => ({
                molstarStructure,
                entityId: s.mappedEntity?.entityId,
                structureId: s.structureId,
                placedValues: s.placedValues,
                confidence: !!s.structureConfidence,
              })),
            )
            const narrowing = self.structures.flatMap(structure => {
              const table = structure.residueTable
              return table
                ? [
                    {
                      structure,
                      molstarStructures: structure.molstarStructures,
                      filter: structure.filter,
                      table,
                    },
                  ]
                : []
            })
            if (molstarPluginContext && structures.length > 0) {
              const run = ++colorRun
              self.countPaint(1)
              colorQueue = colorQueue
                .then(async () => {
                  // a later run is queued behind this one and redraws all of
                  // it from newer state, so an outdated run does nothing
                  if (run !== colorRun) {
                    return
                  }
                  const keys = await drawOnlyTableResidues({
                    plugin: molstarPluginContext,
                    structures: narrowing.flatMap(
                      ({ molstarStructures, filter, table }) =>
                        molstarStructures.map(molstarStructure => ({
                          molstarStructure,
                          filter,
                          table,
                        })),
                    ),
                  })
                  const molstar = await loadMolstar()
                  for (const { structure, molstarStructures } of narrowing) {
                    if (isAlive(structure)) {
                      structure.setFilterResidueKeys(
                        new Map(
                          molstarStructures.flatMap(m => {
                            const passing = keys.get(m)
                            return passing ? [[m, passing] as const] : []
                          }),
                        ),
                      )
                      structure.setDrawnResidueIds(
                        drawnResidueIds(
                          molstarPluginContext,
                          molstar,
                          molstarStructures,
                        ),
                      )
                    }
                  }
                  await syncSurfaces({
                    plugin: molstarPluginContext,
                    structures: structures.map(s => s.molstarStructure),
                    surface,
                  })
                  if (run === colorRun) {
                    const painted = await applyColorTheme({
                      plugin: molstarPluginContext,
                      setting,
                      presets,
                      exons,
                      structures,
                    })
                    if (run === colorRun && isAlive(self)) {
                      self.setPaintedColor(painted)
                    }
                  }
                })
                .catch(reportPluginFailure(self, molstarPluginContext))
                .finally(() => {
                  if (isAlive(self)) {
                    self.countPaint(-1)
                  }
                })
            }
          }),
        )

        // The session's highlights on the residues each genome region codes
        // for. A plugin's first labelled sync turns the camera toward them,
        // unless a seeded selection frames its own residues
        let orientedPlugin: PluginContext | undefined
        addDisposer(
          self,
          autorun(() => {
            const plugin = self.molstarPluginContext
            const structures = self.structures.flatMap(s =>
              s.molstarStructures.map(molstarStructure => ({
                molstarStructure,
                marks: s.sessionHighlightMarks,
                filter: s.filter,
                residueKeys: s.filterResidueKeys.get(molstarStructure),
              })),
            )
            const seeded = self.structures.some(s => s.seededSelection)
            if (plugin && structures.length > 0) {
              syncSessionHighlightMarks({ plugin, structures })
                .then(async () => {
                  if (orientedPlugin !== plugin && !seeded && !self.camera) {
                    const snapshot = highlightCameraSnapshot(
                      plugin,
                      await loadMolstar(),
                    )
                    if (snapshot) {
                      orientedPlugin = plugin
                      plugin.canvas3d?.requestCameraReset({
                        snapshot: (_, camera) => snapshot(camera),
                      })
                    }
                  }
                })
                .catch(reportPluginFailure(self, plugin))
            }
          }),
        )

        // Reset Zoom frames the scene from the labelled residues' side too.
        // Mol*'s own handler runs first and requests a plain reset, which
        // this request's snapshot then overrides
        let stopTurningResets: (() => void) | undefined
        addDisposer(self, () => stopTurningResets?.())
        addDisposer(
          self,
          autorun(() => {
            stopTurningResets?.()
            stopTurningResets = undefined
            const plugin = self.molstarPluginContext
            if (!plugin) {
              return
            }
            let stopped = false
            stopTurningResets = () => {
              stopped = true
            }
            loadMolstar()
              .then(molstar => {
                if (stopped) {
                  return
                }
                const subscription =
                  molstar.PluginCommands.Camera.Reset.subscribe(
                    plugin,
                    ({ snapshot: requested }) => {
                      if (!requested && self.camera) {
                        applySavedCamera(plugin.canvas3d, molstar, self.camera)
                        return
                      }
                      const snapshot = requested
                        ? undefined
                        : highlightCameraSnapshot(plugin, molstar)
                      if (snapshot) {
                        plugin.canvas3d?.requestCameraReset({
                          snapshot: (_, camera) => snapshot(camera),
                        })
                      }
                    },
                  )
                stopTurningResets = () => {
                  subscription.unsubscribe()
                }
              })
              .catch(reportPluginFailure(self, plugin))
          }),
        )

        addDisposer(
          self,
          autorun(() => {
            const plugin = self.molstarPluginContext
            for (const s of self.structures) {
              const { show, molstarStructures: structures } = s
              if (plugin && structures.length > 0) {
                setStructuresHidden({
                  plugin,
                  structures,
                  hidden: !show,
                }).catch(reportPluginFailure(self, plugin))
              }
            }
          }),
        )

        // Load structures into Molstar as they appear or whenever the plugin
        // context changes. See makeStructureLoader for why the autorun body is
        // synchronous and how it guards against duplicate/stale loads.
        addDisposer(self, autorun(makeStructureLoader(self)))

        // Superpose whenever the set of loaded structures grows past
        // one. Keeping this reactive means adding a structure only pushes it and
        // lets the loader load it; see makeStructureSuperposer.
        addDisposer(self, autorun(makeStructureSuperposer(self)))

        // Frame a declared selection once everything is loaded and superposed;
        // see makeSelectionFramer.
        addDisposer(self, autorun(makeSelectionFramer(self)))

        // The declared distances, once their structures have loaded
        addDisposer(
          self,
          autorun(() => {
            const plugin = self.molstarPluginContext
            const distances = self.distances ?? []
            const structures = self.structures.map(s => s.molstarStructure)
            if (plugin && structures.some(Boolean)) {
              syncMeasurements({
                plugin,
                structures,
                measurements: distances,
              })
                .then(results => {
                  reportFigureNotices(
                    self,
                    plugin,
                    'distances',
                  )(measurementNotices(results, structures.length))
                })
                .catch(reportPluginFailure(self, plugin))
            }
          }),
        )

        // The declared residue marks, on the structures that have loaded. An
        // unloaded structure still syncs, so its notices clear with it. A
        // filter mark waits for the fields it reads on each structure
        let marksRun = 0
        addDisposer(
          self,
          autorun(() => {
            const plugin = self.molstarPluginContext
            const marks = self.marks ?? []
            const structures = self.structures.map((s, j) => ({
              molstarStructures: s.molstarStructures,
              filter: s.filter,
              tables: marks.map(mark =>
                isFilterMark(mark) && drawsOn(mark, j)
                  ? s.markTable(mark)
                  : undefined,
              ),
            }))
            const color = {
              transform: self.transform,
              presets: self.colorPresets,
            }
            if (plugin && structures.length > 0) {
              const run = ++marksRun
              countedPaint(self, () =>
                syncResidueMarks({ plugin, structures, marks, color }),
              )
                .then(({ unmatched, notices, keys }) => {
                  reportFigureNotices(
                    self,
                    plugin,
                    'marks',
                  )([
                    ...unmatchedMarkNotices(unmatched, structures.length),
                    ...notices,
                  ])
                  if (run === marksRun && isAlive(self)) {
                    self.setMarkColorKeys(keys)
                  }
                })
                .catch(reportPluginFailure(self, plugin))
            }
          }),
        )

        addDisposer(
          self,
          autorun(() => {
            const {
              molstarPluginContext: plugin,
              silhouettes,
              occlusion,
            } = self
            if (plugin) {
              loadMolstar()
                .then(({ Color }) => {
                  applyFigureStyle(plugin, Color, {
                    silhouettes: partDrawn(silhouettes),
                    occlusion: partDrawn(occlusion),
                  })
                })
                .catch(reportPluginFailure(self, plugin))
            }
          }),
        )

        addDisposer(
          self,
          autorun(
            keepSavedCamera(
              {
                get plugin() {
                  return self.molstarPluginContext
                },
                get camera() {
                  return self.camera
                },
                get settled() {
                  return structuresSettled(self)
                },
              },
              plugin => reportPluginFailure(self, plugin),
            ),
          ),
        )

        addDisposer(self, autorun(makeLociChannel(self, 'select')))
        addDisposer(self, autorun(makeLociChannel(self, 'highlight')))

        // Mol*'s click and hover, heard once for the whole view
        attachViewInteractions(self)

        let unwatch = () => {}
        addDisposer(self, () => {
          unwatch()
        })
        addDisposer(
          self,
          autorun(() => {
            const plugin = self.molstarPluginContext
            unwatch()
            self.setMolstarBusy(false)
            unwatch = plugin
              ? watchMolstarActivity(plugin, busy => {
                  if (isAlive(self)) {
                    self.setMolstarBusy(busy)
                  }
                })
              : () => {}
          }),
        )
      },
    }))
    .views(self => ({
      /**
       * #getter
       * The banner's lines: the notices added, then the figure notices not
       * dismissed.
       */
      get shownNotices() {
        return [
          ...self.notices,
          ...[
            ...colorNotices(self.colorSetting, self.colorPresets),
            ...missingStructureNotices(self.transform, self.structures.length),
            ...self.loadNotices,
            ...thicknessNotices(self.marks, self.distances),
            ...pairNotices({
              structures: self.structures,
              marks: self.marks,
              transform: self.transform,
            }),
            ...self.figureNotices.marks,
            ...self.figureNotices.distances,
          ].filter(n => !self.dismissedFigureNotices.includes(n)),
        ]
      },
    }))
    .views(self => ({
      get primaryStructure() {
        return self.structures[0]
      },
      /**
       * #getter
       * JBrowse's per-view readiness hook, see showLoading.ts
       */
      get showLoading() {
        return showLoading(self)
      },
      /**
       * #getter
       * Every structure loaded, aligned and, with several, superposed.
       */
      get settled() {
        return structuresSettled(self)
      },
      /**
       * #getter
       */
      get superposedCount() {
        return self.superposedKeys.length
      },
      /**
       * #getter
       * What the view resolved, as plain data: whether it is still loading,
       * what failed, the notices its banner lists, and each structure's
       * report. The header shows the same things to a reader.
       */
      get report() {
        return {
          loading: showLoading(self),
          error:
            self.error === undefined ? undefined : errorMessage(self.error),
          notices: self.shownNotices.map(n => errorMessage(n)),
          structures: self.structures.map(s => s.report),
        }
      },
      /**
       * #method
       * The camera on screen as a SavedCamera, for
       * `applyFigure({ camera: view.currentCamera() })` to keep a view a
       * person arranged. Read once a move has landed: Mol* animates one.
       */
      currentCamera() {
        const canvas = self.molstarPluginContext?.canvas3d
        if (!canvas) {
          throw new Error('the view has no Mol* canvas yet')
        }
        return liveCamera(canvas)
      },
      /**
       * #method
       * The session spec that re-opens this view, `{ views: [entry] }`, and
       * `lost`, a line for each thing the view has that the spec does not
       * carry. Structures go by their source, the transcript by the
       * `transcriptId` a re-launch finds it by on the connected genome view,
       * else spelled out, and the settings and figure where they differ from
       * the defaults; see docs/launching.md
       */
      launchSpec() {
        const session = getSession(self)
        return readLaunchSpec(self, (transcriptId, connectedView) =>
          resolveShortLaunch({ session, transcriptId, connectedView }),
        )
      },
      /**
       * #method
       * Each structure's residues under a 0-based half-open genome region; see
       * the structure's locateGenomeRegion
       */
      locateGenomeRegion(region: {
        refName: string
        start: number
        end: number
      }) {
        return self.structures.map(s => ({
          label: s.label,
          residues: s.locateGenomeRegion(region),
        }))
      },
      /**
       * #getter
       * What each still-settling structure is doing, for the canvas overlay.
       * Each line carries its structure's path as an id: two copies of one
       * entry say the same thing, and keying the overlay on the text alone
       * made React complain about duplicate keys — which the e2e's console
       * gate reads as a failure, rightly.
       */
      get loadingMessages() {
        return self.structures.flatMap(s =>
          s.loadingMessage === undefined
            ? []
            : [{ id: getPath(s), message: s.loadingMessage }],
        )
      },
      /**
       * #getter
       * The one structure whose alignment panel is open.
       */
      get alignmentStructure() {
        const { structures, alignmentStructureIndex } = self
        return (
          (alignmentStructureIndex === undefined
            ? undefined
            : structures[alignmentStructureIndex]) ??
          structures.find(s => s.seededSelection) ??
          structures[0]
        )
      },
      /**
       * #getter
       * The key of what the structures were last painted by, with its
       * no-value row while a shown structure draws a residue of the mapped
       * entity the field placed no value on; undefined for Mol*'s default
       * and a constant
       */
      get colorKey() {
        const painted = self.paintedColor
        const exons = self.structures.find(
          s => s.transcriptExons,
        )?.transcriptExons
        const shown = self.structures.filter(s => s.loadedToMolstar && s.show)
        return painted?.kind === 'field'
          ? colorKeyOf(painted, {
              noValue:
                shown.some(s =>
                  s.molstarStructures.some(m => painted.unvalued?.has(m)),
                ) ||
                drawsUnvaluedResidue(
                  shown.map(s => ({
                    placedValues: s.placedValues,
                    drawn: s.drawnResidueIds,
                  })),
                ),
              groupLabel:
                painted.field === 'exon'
                  ? exonGroupLabel(exonTitle(exons?.numbering ?? 'transcript'))
                  : undefined,
            })
          : undefined
      },
      /**
       * #getter
       * The key entries of the marks that name their color with `legend`
       */
      get markKey() {
        return markLegend(self.marks)
      },
      /**
       * #getter
       * Why the view can draw no sequence panel, once every structure has
       * loaded or failed and none has a transcript or a protein chain of its
       * own to draw; one with either can open its panel from its header row.
       */
      get noPanelReason() {
        const { structures } = self
        return structures.some(
          s =>
            s.panelAlignment ||
            s.userProvidedTranscriptSequence ||
            (s.entities === undefined && s.error === undefined),
        )
          ? undefined
          : structures.some(s => s.mappedEntity?.nucleicAcid)
            ? 'The sequence panel draws protein chains, and the chain shown is DNA or RNA'
            : 'No structure in this view has a chain to show'
      },
    }))
    .views(self => ({
      /**
       * #getter
       * What the header's Tune menu offers: the layout choices, remembered for
       * views opened later. The view menu carries actions instead, so a reader
       * looking for a toggle has one place to look. A toggle is disabled while
       * a setting it requires is off, when it would change nothing on screen,
       * and a panel toggle while the view has no panel to draw (see
       * noPanelReason).
       */
      get displayToggles() {
        const toggles = DISPLAY_SETTINGS.map(
          ({ key, label, requires = [] }) => {
            const disabled =
              (!!self.noPanelReason &&
                (key === 'showAlignment' ||
                  requires.includes('showAlignment'))) ||
              requires.some(required => !self[required])
            return {
              key,
              label,
              checked: key === 'compactTracks' ? self.tracksCompact : self[key],
              disabled,
              toggle: () => {
                if (!disabled) {
                  self.toggleSetting(key)
                }
              },
            }
          },
        )
        // the one remembered setting that is not on or off, offered as the
        // toggle between its two values, among the panel's toggles
        const panelOff = !!self.noPanelReason || !self.showAlignment
        const fit = {
          key: 'alignmentZoom' as const,
          label: 'Fit the whole alignment to the panel',
          checked: self.alignmentZoom === 'fit',
          disabled: panelOff,
          toggle: () => {
            if (!panelOff) {
              self.toggleAlignmentFit()
            }
          },
        }
        const at = toggles.findIndex(t => t.key === 'autoScrollAlignment') + 1
        return [...toggles.slice(0, at), fit, ...toggles.slice(at)]
      },
      /**
       * #getter
       * Toggles that change what a click or a highlight does rather than what
       * the panel looks like. Offered beside the display ones, not remembered:
       * see storedSettings.
       */
      get behaviorToggles() {
        return BEHAVIOR_SETTINGS.map(([key, label]) => ({
          label,
          checked: self[key],
          toggle: () => {
            self.toggleBehavior(key)
          },
        }))
      },
    }))
    .views(self => ({
      /**
       * #method
       * Whether a structure's header row carries the mapped-chain picker. With
       * the alignment panel hidden every row does, since no row is the open
       * one and the picker is the way out of a wrongly mapped chain.
       */
      offersChainPicker(structure: JBrowsePluginProteinStructureModel) {
        return (
          !self.showAlignment ||
          self.alignmentStructure === structure ||
          !structure.userProvidedTranscriptSequence
        )
      },
      menuItems() {
        return [
          {
            label: 'Add structure...',
            onClick: () => {
              getSession(self).queueDialog(handleClose => [
                AddStructureDialog,
                { model: self, handleClose },
              ])
            },
          },
          ...(self.structures.length > 1
            ? [
                {
                  label: 'Remove structure',
                  subMenu: self.structures.map(structure => ({
                    label: structure.label,
                    onClick: () => {
                      self.removeStructure(structure)
                    },
                  })),
                },
              ]
            : []),
          ...assemblyMenu(self.structures),
          {
            label: 'Go to residue...',
            disabled: !self.alignmentStructure?.entities,
            onClick: () => {
              getSession(self).queueDialog(handleClose => [
                GoToResidueDialog,
                { model: self, handleClose },
              ])
            },
          },
          {
            label: 'Clear selection',
            disabled: !self.structures.some(
              s =>
                s.clickedStructureRanges.length > 0 ||
                s.selectedFeatureId !== undefined,
            ),
            onClick: () => {
              self.clearSelection()
            },
          },
          {
            label: 'Import manual alignment...',
            disabled: !self.alignmentStructure?.userProvidedTranscriptSequence,
            onClick: () => {
              getSession(self).queueDialog(handleClose => [
                ManualAlignmentDialog,
                { model: self, handleClose },
              ])
            },
          },
          {
            label: 'Re-superpose structures',
            disabled: self.structures.length < 2,
            onClick: () => {
              self.setSuperposedKeys([])
            },
          },
          {
            label: 'Restore hidden feature tracks',
            disabled: !self.structures.some(s => s.hiddenFeatureTypes.size > 0),
            onClick: () => {
              for (const structure of self.structures) {
                structure.showAllFeatureTypes()
              }
            },
          },
        ]
      },
    }))
}

export default stateModelFactory

export type JBrowsePluginProteinViewStateModel = ReturnType<
  typeof stateModelFactory
>
export type JBrowsePluginProteinViewModel =
  Instance<JBrowsePluginProteinViewStateModel>

export type {
  JBrowsePluginProteinStructureModel,
  JBrowsePluginProteinStructureStateModel,
} from './structureModel'
