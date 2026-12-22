import { BaseViewModel } from '@jbrowse/core/pluggableElementTypes'
import { getSession } from '@jbrowse/core/util'
import { addDisposer, isAlive, types } from '@jbrowse/mobx-state-tree'
import { autorun } from 'mobx'
import { MSAModelF } from 'react-msaview'

import { fetchTviewPlan } from '../LaunchTView/fetchTviewPlan'
import { MAX_CELLS } from '../LaunchTView/limits'
import { REFERENCE } from '../LaunchTView/tview'
import { hoverPosition, lowerBound } from './genome'
import { initRegion, initSources, missingTrackIds } from './init'
import { tviewInitMenuItems } from './initMenu'
import {
  MODIFICATION_MARK,
  modificationAnnotations,
  modificationMenu,
} from './modifications'

import type { TviewPlanResult } from '../LaunchTView/TviewGetPlanRpc/TviewGetPlan'
import type { FetchRegion, TviewSource } from '../LaunchTView/fetchTviewPlan'
import type { TviewModifications } from '../LaunchTView/modifications'
import type { TviewInit } from './init'
import type { ModificationSummary } from './modifications'
import type { MenuItem } from '@jbrowse/core/ui'
import type { Instance } from '@jbrowse/mobx-state-tree'
import type { LinearGenomeViewModel } from '@jbrowse/plugin-linear-genome-view'
import type {
  Highlight,
  Residues,
  RowPanelSpec,
  RowSortKey,
} from 'react-msaview'

// re-exported so the inferred (composed) state-model type can name mobx's
// IKeyValueMap when emitting declarations (avoids TS2883 portability error)
export type { IKeyValueMap } from 'mobx'

type MaybeLGV = LinearGenomeViewModel | undefined

export interface IRegion {
  refName: string
  start: number
  end: number
}

export type { TviewInit } from './init'

/** the load the view last started, and the `init` it was started for */
export type LoadState = { key: string } & (
  | { status: 'loading' }
  | { status: 'loaded' }
  | { status: 'failed'; error: unknown }
)

/** what the panel shows in place of the alignment, or that it shows it */
export type TViewState =
  | { kind: 'alignment' }
  | { kind: 'loading'; message: string }
  | { kind: 'notice'; message: string }
  | { kind: 'error'; error: unknown; retry: boolean }

// how much of the alignment the fitted column width aims to put on screen
const FIT_WIDTH_PX = 3000

const GENOME_HOVER = 'genome-hover'
const LOAD_BRACKETS = 'tview-load'

const ROW_HEIGHT = 14

const TEXT_FAMILY = 'Helvetica, Arial, sans-serif'

const MSA_DEFAULT_GAPPYNESS = 100

/**
 * Below this many rows an inserted column only one read has stays on screen,
 * since one read there is what a reader is looking at, a modification call on
 * an inserted base included
 */
const MIN_ROWS_TO_HIDE = 20

/**
 * The gap threshold, in percent, that hides an inserted column only one row
 * has a base in: read error, which otherwise costs every other row a column of
 * gaps. The reference's own columns are kept by `keepReferenceColumns`.
 */
function oneRowGappyness(rows: number) {
  return rows >= MIN_ROWS_TO_HIDE
    ? Math.floor((1000 * (rows - 1)) / rows) / 10
    : MSA_DEFAULT_GAPPYNESS
}

const DNA_RESIDUES: Residues = {
  encoding: { fill: { field: 'letter', scale: { scheme: 'jbrowse_dna' } } },
}

function alleleStrip(alleleColors: [string, string][]): RowPanelSpec {
  return {
    mark: 'rect',
    name: '',
    width: 8,
    encoding: {
      color: {
        field: 'allele',
        scale: {
          type: 'ordinal',
          domain: alleleColors.map(([allele]) => allele),
          range: alleleColors.map(([, color]) => color),
        },
        legend: { title: 'Allele' },
      },
    },
  }
}

const NO_SAMPLE = ''

const ALLELE_HEADINGS: RowPanelSpec = {
  mark: 'text',
  name: 'Allele',
  width: 'fit',
  encoding: { text: { field: 'alleleHeading' } },
}

const COPY_PANELS: RowPanelSpec[] = [
  {
    mark: 'bar',
    name: 'Copies',
    width: 60,
    encoding: { x: { field: 'copies', scale: { domainMin: 0 } } },
  },
  {
    mark: 'text',
    name: '',
    width: 'fit',
    encoding: { text: { field: 'copies' } },
  },
]

const BY_COPIES: RowSortKey = { field: 'copies', order: 'descending' }
const BY_CLUSTER: RowSortKey = { field: 'cluster' }

/**
 * 10px is comfortable for an ordinary pileup, but an unrolled tandem array runs
 * to hundreds of columns and at 10 almost none of it is on screen at once, so
 * the width shrinks to fit roughly two screen-widths.
 */
const MAX_COL_WIDTH = 10

function fittedColWidth(columns: number) {
  return Math.max(
    1,
    Math.min(MAX_COL_WIDTH, Math.floor(FIT_WIDTH_PX / columns)),
  )
}

function sameRegion(a: IRegion, b: IRegion) {
  return a.refName === b.refName && a.start === b.start && a.end === b.end
}

const highlightKey = (h: Highlight) => JSON.stringify(h)

/**
 * #stateModel TViewPlugin
 * extends
 * - MSAModel from https://github.com/GMOD/react-msaview
 */
export default function stateModelFactory() {
  return types
    .compose(
      'TView',
      BaseViewModel,
      MSAModelF({
        maxInlineSnapshotBytes: 0,
        defaults: {
          text: { family: TEXT_FAMILY, size: 11 },
          colWidth: MAX_COL_WIDTH,
          rowHeight: ROW_HEIGHT,
          labels: { align: 'right' },
          residues: DNA_RESIDUES,
          tracks: {
            'position-ruler': { show: true },
            conservation: { show: false },
          },
          consensusInGaps: true,
          gapsAsLines: true,
          keepReferenceColumns: true,
        },
      }),
      types.model({
        type: types.literal('TView'),
        /**
         * #property
         * LGV this pileup was launched from; drives highlights and click-to-nav
         */
        connectedViewId: types.maybe(types.string),
        /**
         * #property
         * what the view is: a locus, an assembly and the alignment files to
         * read it from. Everything else here is derived from it — see
         * `./init.ts` for why this one is kept rather than cleared
         */
        init: types.frozen<TviewInit | undefined>(),
        /**
         * #property
         */
        zoomToBaseLevel: types.optional(types.boolean, false),
        /**
         * #property
         * draws react-msaview's short toolbar of icons; a session spec sets it
         * false for the labeled one
         */
        embeddedMode: types.stripDefault(types.boolean, true),
        /**
         * #property
         * whether the connected genome view marks the insertions and repeats
         * whose brackets are coloured
         */
        markGenomeView: types.optional(types.boolean, true),
      }),
    )
    .volatile(() => ({
      /**
       * #volatile
       * the reference region the loaded alignment spans
       */
      loadedRegion: undefined as IRegion | undefined,
      loadedLandmarks: [] as TviewPlanResult['landmarks'],
      /**
       * #volatile
       * the base modification calls the last load placed, when its reads had any
       */
      loadedModifications: undefined as ModificationSummary | undefined,
      /**
       * #volatile
       * the gap threshold the last load chose, which the next load replaces
       * unless the reader has changed it since
       */
      autoGappyness: undefined as number | undefined,
      /**
       * #volatile
       * the column width the last load fitted, replaced the same way
       */
      autoColWidth: undefined as number | undefined,
    }))
    .views(self => ({
      /**
       * #getter
       */
      get connectedView() {
        const { views } = getSession(self)
        return views.find(f => f.id === self.connectedViewId) as MaybeLGV
      },
      /**
       * #getter
       * the region `init.loc` names, once the assembly can parse it
       */
      get initRegion() {
        return self.init ? initRegion(getSession(self), self.init) : undefined
      },
      /**
       * #getter
       * the alignment files `init.tracks` names, once every one resolves. The
       * configs are read rather than the track models, so a tview outlives the
       * tracks it was launched from being closed.
       */
      get initSources() {
        return self.init ? initSources(getSession(self), self.init) : undefined
      },
      /**
       * #getter
       * what a load is keyed on: two inits that say the same thing are one
       */
      get initKey() {
        return self.init ? JSON.stringify(self.init) : undefined
      },
      /**
       * #getter
       * overrides base: a view with an `init` rebuilds what its snapshot drops
       */
      get hostRestoresData() {
        return self.init !== undefined
      },
    }))
    .views(self => ({
      /**
       * #method
       * the reference base a visible column is read against: the reference
       * row's residue there, or the next one where the reference has a gap
       */
      colToGenomeRegion(col: number): IRegion | undefined {
        const { loadedRegion } = self
        const index = self.seqPosIndex(REFERENCE)
        const residue = index
          ? lowerBound(index, self.visibleColToGlobalCol(col))
          : undefined
        return loadedRegion &&
          index &&
          residue !== undefined &&
          residue < index.length
          ? {
              refName: loadedRegion.refName,
              start: loadedRegion.start + residue,
              end: loadedRegion.start + residue + 1,
            }
          : undefined
      },
    }))
    .views(self => ({
      /**
       * #getter
       * regions the connected LGV highlights: the hovered column plus the
       * sticky clicked column
       */
      get connectedHighlights() {
        const { mouseCol, mouseClickCol } = self
        const regions = [mouseCol, mouseClickCol]
          .filter((col): col is number => col !== undefined)
          .map(col => self.colToGenomeRegion(col))
          .filter((r): r is IRegion => r !== undefined)
        // an insertion column and its reference column resolve to the same
        // position, so deduping by column would still stack two identical bands
        return [
          ...new Map(regions.map(r => [`${r.refName}:${r.start}`, r])).values(),
        ]
      },
    }))
    .volatile(() => ({
      loadState: undefined as LoadState | undefined,
    }))
    .views(self => ({
      /**
       * #getter
       * the load state of the current `init`, not of one it replaced
       */
      get currentLoad() {
        const { loadState, initKey } = self
        return loadState?.key === initKey ? loadState : undefined
      },
    }))
    .views(self => ({
      /**
       * #getter
       * why `init` cannot be loaded yet, or undefined once it can
       */
      get initBlocker(): TViewState | undefined {
        const { init, initRegion } = self
        const session = getSession(self)
        const assembly = init
          ? session.assemblyManager.get(init.assembly)
          : undefined
        const missing = init ? missingTrackIds(session, init) : []
        return !init
          ? { kind: 'notice', message: 'This view names no region to load' }
          : assembly?.error
            ? { kind: 'error', error: assembly.error, retry: false }
            : !initRegion
              ? {
                  kind: 'loading',
                  message: `Waiting for assembly ${init.assembly}`,
                }
              : initRegion.error !== undefined
                ? { kind: 'error', error: initRegion.error, retry: false }
                : missing.length
                  ? {
                      kind: 'error',
                      error: `No track in this session has the id ${missing.join(', ')}`,
                      retry: false,
                    }
                  : undefined
      },
    }))
    .views(self => ({
      /**
       * #getter
       */
      get viewState(): TViewState {
        const { init, data, currentLoad, initBlocker } = self
        const loadState: TViewState =
          currentLoad?.status === 'failed'
            ? { kind: 'error', error: currentLoad.error, retry: true }
            : currentLoad?.status === 'loaded'
              ? data.msa
                ? { kind: 'alignment' }
                : {
                    kind: 'notice',
                    message: 'The region has no reference sequence or reads',
                  }
              : {
                  kind: 'loading',
                  message: 'Building alignment from track data',
                }
        return !init && data.msa
          ? { kind: 'alignment' }
          : (initBlocker ?? loadState)
      },
    }))
    .actions(self => ({
      /**
       * #action
       */
      setLoadState(arg?: LoadState) {
        self.loadState = arg
      },
      /**
       * #action
       */
      setInit(arg?: TviewInit) {
        self.init = arg
      },
      /**
       * #action
       * forget a failed load, so the view tries its `init` again
       */
      retryLoad() {
        self.loadState = undefined
      },
      /**
       * #action
       * draws a load's base modification calls as annotations, which are
       * volatile: as many as the cap allows would bloat the session snapshot
       */
      setModifications(modifications?: TviewModifications) {
        if (modifications || self.loadedModifications) {
          self.setAnnotations(
            modifications ? modificationAnnotations(modifications) : [],
          )
        }
        if (modifications && self.marks === undefined) {
          self.setMarks([MODIFICATION_MARK])
        }
        self.loadedModifications = modifications
          ? {
              shown: modifications.row.length,
              dropped: modifications.dropped,
              unplaced: modifications.unplaced,
            }
          : undefined
      },
      /**
       * #action
       * shows a built alignment: its rows, how they are grouped, ordered and
       * marked, and numbered in the genome's coordinates. The brackets are
       * transient, since every load rebuilds them, and a session saved by 3.0.0
       * carries its own copies of them, which are dropped here
       */
      setAlignment(result: TviewPlanResult) {
        const { region, highlights, hasClusters } = result
        const bySubject = result.hasSubject
        const rebuilt = new Set(highlights.map(highlightKey))
        // columns of the alignment this one replaces. A restored view's first
        // load replaces none, and keeps the selection its snapshot holds
        self.setMouseClickPos()
        self.setMousePos()
        if (self.loadedRegion && !sameRegion(self.loadedRegion, region)) {
          self.setSelection()
        }
        self.loadedRegion = region
        self.loadedLandmarks = result.landmarks
        self.setMSA(result.msa)
        this.setModifications(result.modifications)
        self.data.setTree(undefined)
        self.setRowData(result.rowData)
        self.setRowSort([
          REFERENCE,
          ...(bySubject ? [BY_COPIES, BY_CLUSTER] : [BY_CLUSTER]),
        ])
        self.setFacet({
          field: 'sample',
          sort: [NO_SAMPLE, ...result.samples],
          labelDirection: 'up',
        })
        self.setRowPanels([
          ...(hasClusters
            ? [alleleStrip(result.alleleColors), ALLELE_HEADINGS]
            : []),
          ...(bySubject ? COPY_PANELS : []),
        ])
        self.setRowCoordinates([
          { row: REFERENCE, start: region.start + 1, name: region.refName },
        ])
        self.applyHighlight(LOAD_BRACKETS, highlights)
        if (self.highlights.some(h => rebuilt.has(highlightKey(h)))) {
          self.setHighlights(
            self.highlights.filter(h => !rebuilt.has(highlightKey(h))),
          )
        }
        if (
          self.relativeTo === undefined ||
          !(self.relativeTo in result.rowData)
        ) {
          self.drawRelativeTo(REFERENCE)
        }
        // a width or threshold no load chose is the reader's, and stays. A
        // restored session holds the one this load chooses, since its `init`
        // loads the same region again
        const colWidth = fittedColWidth(result.columnCount)
        if (
          [MAX_COL_WIDTH, self.autoColWidth, colWidth].includes(self.colWidth)
        ) {
          self.setColWidth(colWidth)
          self.autoColWidth = colWidth
        }
        const gappyness = oneRowGappyness(Object.keys(result.rowData).length)
        if (
          [MSA_DEFAULT_GAPPYNESS, self.autoGappyness, gappyness].includes(
            self.allowedGappyness,
          )
        ) {
          self.setAllowedGappyness(gappyness)
          self.autoGappyness = gappyness
        }
      },
      /**
       * #action
       */
      setZoomToBaseLevel(arg: boolean) {
        self.zoomToBaseLevel = arg
      },
      /**
       * #action
       */
      setMarkGenomeView(arg: boolean) {
        self.markGenomeView = arg
      },
      /**
       * #action
       */
      navToColumn(col: number) {
        const { connectedView, zoomToBaseLevel } = self
        const r = self.colToGenomeRegion(col)
        if (r && connectedView) {
          if (zoomToBaseLevel) {
            connectedView.navTo(r)
          } else {
            connectedView.centerAt(r.start, r.refName)
          }
        }
      },
    }))
    .actions(self => {
      let controller: AbortController | undefined
      return {
        /**
         * #action
         * builds the alignment `init` describes, from whatever `init`
         * describes it over. The one way an alignment ever gets here. A result
         * for an `init` that is no longer current, or for a view that has been
         * closed, is dropped.
         */
        async load(key: string, region: FetchRegion, sources: TviewSource[]) {
          controller?.abort()
          const own = new AbortController()
          controller = own
          const current = () =>
            controller === own && isAlive(self) && self.initKey === key
          self.setLoadState({ key, status: 'loading' })
          try {
            const result = await fetchTviewPlan({
              session: getSession(self),
              sources,
              region,
              signal: own.signal,
            })
            if (current()) {
              if (result.tooLarge) {
                self.setLoadState({
                  key,
                  status: 'failed',
                  error: `The alignment is ${result.cellCount.toLocaleString('en-US')} cells, above the ${MAX_CELLS.toLocaleString('en-US')} limit`,
                })
              } else {
                self.setAlignment(result)
                self.setLoadState({ key, status: 'loaded' })
              }
            }
          } catch (error) {
            if (current()) {
              console.error(error)
              self.setLoadState({ key, status: 'failed', error })
            }
          }
        },
        beforeDestroy() {
          controller?.abort()
        },
      }
    })
    .actions(self => ({
      afterCreate() {
        self.setImportForm(false)
        addDisposer(
          self,
          autorun(() => {
            const { initKey, initRegion, initSources, loadState } = self
            if (
              initKey &&
              loadState?.key !== initKey &&
              initRegion?.region &&
              initSources
            ) {
              void self.load(initKey, initRegion.region, initSources)
            }
          }),
        )
        addDisposer(
          self,
          autorun(() => {
            const { loadedRegion, connectedView } = self
            const hover = hoverPosition(getSession(self).hovered)
            const inConnectedView =
              !!connectedView &&
              (hover?.viewId === undefined || hover.viewId === connectedView.id)
            const residue =
              inConnectedView &&
              loadedRegion &&
              hover?.refName === loadedRegion.refName
                ? hover.coord - loadedRegion.start
                : 0
            if (
              loadedRegion &&
              residue >= 1 &&
              residue <= loadedRegion.end - loadedRegion.start
            ) {
              self.applyHighlight(GENOME_HOVER, [
                { row: REFERENCE, start: residue, end: residue },
              ])
            } else {
              self.clearHighlight(GENOME_HOVER)
            }
          }),
        )
      },
    }))
    .actions(self => {
      const superSetMouseClickPos = self.setMouseClickPos.bind(self)
      return {
        /**
         * #action
         */
        setMouseClickPos(col?: number, row?: number) {
          superSetMouseClickPos(col, row)
          if (col !== undefined) {
            self.navToColumn(col)
          }
        },
      }
    })
    .views(self => {
      // react-msaview's extraViewMenuItems() has no caller, in that package or
      // in JBrowse; the view hamburger renders menuItems(), so extend that
      const superMenuItems = self.menuItems.bind(self)
      return {
        /**
         * #method
         * overrides base
         */
        menuItems(): MenuItem[] {
          const { loadedModifications } = self
          return [
            ...superMenuItems(),
            ...tviewInitMenuItems(self),
            ...(loadedModifications
              ? [modificationMenu(loadedModifications, self)]
              : []),
            {
              label: 'Zoom to base level on click?',
              type: 'checkbox',
              checked: self.zoomToBaseLevel,
              onClick: () => {
                self.setZoomToBaseLevel(!self.zoomToBaseLevel)
              },
            },
            {
              label: 'Mark insertions and repeats in the genome view',
              type: 'checkbox',
              checked: self.markGenomeView,
              onClick: () => {
                self.setMarkGenomeView(!self.markGenomeView)
              },
            },
          ]
        },
      }
    })
}

export type JBrowsePluginTViewStateModel = ReturnType<typeof stateModelFactory>
export type JBrowsePluginTViewModel = Instance<JBrowsePluginTViewStateModel>
