import { FOLD_PX, THREAD_FOLD_MIN_BP } from '@jbrowse/bandage-core/foldedCut'
import { layoutModeByValue } from '@jbrowse/bandage-core/layoutModes'
import { grownHeight } from '@jbrowse/bandage-core/trackFit'
import {
  ConfigurationReference,
  getConf,
  setConf,
} from '@jbrowse/core/configuration'
import { BaseDisplay } from '@jbrowse/core/pluggableElementTypes'
import { computeSvgReady } from '@jbrowse/core/svg/svgReady'
import { getSession } from '@jbrowse/core/util'
import HeightModeMixin from '@jbrowse/display-kit/HeightModeMixin'
import { editPlotMenuItems } from '@jbrowse/display-kit/plotMenu'
import { addDisposer, types } from '@jbrowse/mobx-state-tree'
import {
  computeActivityPhase,
  computeDisplayPhase,
} from '@jbrowse/render-core/displayPhase'
import BubbleChartIcon from '@mui/icons-material/BubbleChart'
import HeightIcon from '@mui/icons-material/Height'
import RouteIcon from '@mui/icons-material/Route'
import SettingsIcon from '@mui/icons-material/Settings'
import { reaction, when } from 'mobx'
import { lazy } from 'react'

import { TRACK_SIZINGS } from '../GraphGenomeView/frame'
import {
  HOLD_TIMES,
  cutHolds,
  cutRuleOf,
  hostCut,
  hostWindow,
  sameCut,
  snapLevel,
  snappedCut,
} from '../GraphGenomeView/host'
import { GraphPane, formatSpanBp } from '../GraphGenomeView/model'
import { paneBase } from '../GraphGenomeView/pane/paneBase'
import { configSpec } from '../graphSpec/configSpec'
import { ggvDefaults, ggvSpec } from '../graphSpec/hostSpec'
import { graphSpecOf, overlaid } from '../graphSpec/specPath'
import { unreadKeys } from '../graphSpec/unreadKeys'
import { viewSpecOf } from '../graphSpec/viewSpec'
import {
  configHaplotypes,
  cutsByHaplotype,
  trackLanes,
} from '../graphTrackConfig'
import { missedForItsSize } from '../hollowWalks'
import { pushLaunchItem } from '../launchFromGraph/pushLaunchItem'
import {
  isDrawLimitError,
  isNodeLimitError,
  isUnzoomableNodeLimitError,
} from '../nodeLimitError'
import { laneZoomFold } from '../synteny/laneZoomNotice'
import { TRACK_ENGINE, TRACK_KEY_PLACEMENT } from './configSchema'
import { denseCovers } from './denseWindow'
import { foldServes, unknownWant } from './foldHold'
import { haplotypeColorsOf } from './haplotypeColors'

import type { SubgraphRegion, SubgraphTier } from '../GetSubgraph'
import type { Frame } from '../GraphGenomeView/frame'
import type { HostWindow } from '../GraphGenomeView/host'
import type { LaunchGraphGenomeViewArgs } from '../LaunchGraphGenomeView'
import type { GraphDrawing } from '../graphDrawing'
import type { SpecPath } from '../graphSpec/specPath'
import type { LinksDrawn } from '../linksDrawn'
import type { SiteWidthField } from '../sitesDrawn'
import type { LinearGraphDisplayConfigModel } from './configSchema'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { AnyConfigurationModel } from '@jbrowse/core/configuration'
import type { MenuItem } from '@jbrowse/core/ui'
import type { ExportSvgDisplayOptions } from '@jbrowse/display-kit/types'
import type { Instance, SnapshotOut } from '@jbrowse/mobx-state-tree'
import type { DisplayPhase } from '@jbrowse/render-core/displayPhase'
import type { ReactNode } from 'react'

type GraphViewSpec = Omit<LaunchGraphGenomeViewArgs, 'session'>

// What a new graph view has of its own: an id, and a viewport, which it fits
// to its drawing
const OWN_PROPS = new Set(['id', 'scale', 'translateX', 'translateY'])

type PaneSettings = Omit<
  SnapshotOut<typeof paneBase>,
  'id' | 'scale' | 'translateX' | 'translateY'
>

function paneSettings(pane: Instance<typeof paneBase>) {
  return Object.fromEntries(
    Object.keys(paneBase.properties)
      .filter(key => !OWN_PROPS.has(key))
      .map(key => [key, pane[key as keyof typeof pane]]),
  ) as PaneSettings
}

// The linear view's bp per px past which a coarse tier is cut: its own
// `aboveBpPerPx`, else the zoom at which the fine cut folds what the tier did
export function coarseHandover(coarse: unknown) {
  const { aboveBpPerPx, foldBelowBp } = (coarse ?? {}) as {
    aboveBpPerPx?: unknown
    foldBelowBp?: unknown
  }
  return typeof aboveBpPerPx === 'number'
    ? aboveBpPerPx
    : typeof foldBelowBp === 'number' && foldBelowBp > 0
      ? foldBelowBp / FOLD_PX
      : undefined
}

const OVER_LIMIT_KEPT = 64

const CutRungs = types.enumeration('CutRung', ['wide', 'snapped', 'window'])
type CutRung = Instance<typeof CutRungs>

function snaps(rung: CutRung | undefined) {
  return rung === 'wide' || rung === 'snapped'
}

const GraphSettingsDialog = lazy(
  () => import('../GraphGenomeView/components/GraphSettingsDialog'),
)

export function stateModelFactory(configSchema: LinearGraphDisplayConfigModel) {
  return types
    .compose(
      'LinearGraphDisplay',
      BaseDisplay,
      HeightModeMixin(),
      GraphPane,
      types.model({
        type: types.literal('LinearGraphDisplay'),
        configuration: ConfigurationReference(configSchema),
        // the window the graph on screen was asked for, so a restored
        // session cuts it again
        cutRegion: types.maybe(types.frozen<SubgraphRegion>()),
        // whether that cut came from the track's coarse pair
        // (GfaTabixAdapter), on which no bp cap applies
        coarseCut: types.optional(types.boolean, false),
        // the fold that cut was asked for, which settings that cut it again
        // keep, and which cut of the ladder cutFor took: the wide snapped
        // cut a force track holds, the snapped cut, or the window. Saved, so
        // a restored session cuts, folds and draws the same.
        cutFoldBp: types.maybe(types.number),
        cutRung: types.maybe(CutRungs),
      }),
    )
    .volatile(() => ({
      recuts: 0,
      // the host window the settle clock last woke on
      settledWindow: undefined as HostWindow | undefined,
      // where a cut came back over its node limit (denseCovers)
      dense: undefined as SubgraphRegion | undefined,
      // what that cut was refused with, shown again where the view returns
      // to a window it covers
      denseError: undefined as unknown,
      // and the tier it was cut from: a window the other tier answers is its
      // to cut
      denseTier: undefined as SubgraphTier | undefined,
      overLimit: new Set<string>(),
      // the fold cutFoldBp rounds, as the view asked for it
      cutWantBp: unknownWant(),
      // on a coarse cut, the bp a px of the view the changes of the walks
      // are drawn for, from the track's events file: the zoom the cut was
      // made for
      cutEventsBpPerPx: undefined as number | undefined,
      // the drawing the cut on its rung was made for
      cutDrawing: undefined as GraphDrawing | undefined,
      // the cut options under which a snapped cut left a walk asked for
      // hollow that a narrower cut would read, so the ladder gives the
      // window alone while they hold
      windowForAsked: undefined as string | undefined,
    }))
    .views(self => ({
      // the config's graph spec, its slots as written
      get configSpecRead() {
        return configSpec(self.configuration, self.samplesUrl)
      },
      // the config's spec as it states it over GGV's defaults, with no
      // engine where it names none: what a graph genome view launched from
      // the track opens on, which keeps FMMM there (ADR-048). A config that
      // states stress, the slot's default, is one that states none, since a
      // snapshot leaves out a slot at its default. So is one that states the
      // key's `corner`, and the view launched keeps its own key's place
      get launchSpec() {
        return ggvSpec(this.configSpecRead.spec)
      },
      // the config's spec, whole: what it states over GGV's defaults, so it
      // draws the same in any host it is shared to. Where it states no
      // engine, force draws with stress, which holds the reference level and
      // keeps alleles on their side of it across a re-cut (ADR-048), and
      // where it places no key, the key floats in a corner: a slot's default
      // is left out of its snapshot, and core's are FMMM and a column
      get hostSpec() {
        return ggvSpec(
          graphSpecOf(
            overlaid(
              {
                layout: { engine: TRACK_ENGINE },
                legend: { placement: TRACK_KEY_PLACEMENT },
              },
              this.configSpecRead.spec,
            ),
          ),
        )
      },
      get specProblems() {
        return this.configSpecRead.problems
      },
      // the keys the config states that change nothing on the graph drawn
      get unreadKeys() {
        const graph = self.drawnGraph
        return graph ? unreadKeys(this.configSpecRead.spec, graph) : []
      },
      // what the config states that the grammar refuses or that changes
      // nothing, and a gene track's colour or filter that does not run, drawn
      // without them, in DisplayChrome's corner
      get notices() {
        return [
          ...this.specProblems.map(p => `${p.path} ${p.message}`),
          ...this.unreadKeys,
          self.geneColorSource?.problem,
          self.geneLaneModels?.problem,
        ].filter(notice => notice !== undefined)
      },
      // the window last settled on, so a pan redraws what it leaves out only
      // once it ends
      get viewWindow() {
        const seen = self.settledWindow
        const region = self.graphRegion
        return getConf(self, 'extent') === 'view' &&
          self.followsWindow &&
          seen?.refName === region?.refName &&
          seen?.assemblyName === region?.assemblyName
          ? seen && { start: seen.start, end: seen.end }
          : undefined
      },
      // The linear view leaves its highlight bands off this track while false
      get drawsGenomicCoordinates() {
        return self.layoutResult === undefined || self.hostPlacesX
      },
      get frame(): Frame {
        return getConf(self, 'frame')
      },
      get canvasHeight() {
        return self.height
      },
      get trackFit() {
        return self.heightMode
      },
      get scaleRoom() {
        return self.heightMode === 'grow' ? self.growMaxHeight : self.height
      },
      get canRetryLoad() {
        return self.cutRegion !== undefined
      },
      // the config's defaultHaplotypes, else the lanes the track names
      get trackHaplotypes() {
        const adapter = self.sourceAdapter
        const track = self.sourceTrack
        return (
          (adapter && configHaplotypes(adapter)) ?? (track && trackLanes(track))
        )
      },
      // the linear view's zoom past which the track's coarse pair is cut, or
      // undefined for a track with none
      get coarseAboveBpPerPx() {
        return coarseHandover(self.sourceAdapter?.coarse)
      },
      // In grow, the height that holds the whole cut at the scale drawn, and
      // never less than the key needs
      get growTargetHeight() {
        const scale = self.followsWindow ? self.heldScale : undefined
        const bounds = scale === undefined ? undefined : self.heldBounds
        return scale !== undefined && bounds
          ? Math.max(
              self.canvasFloor,
              grownHeight(bounds, scale, self.followPads),
            )
          : self.fitTargetHeight
      },
    }))
    .views(self => ({
      tierAt(bpPerPx: number): SubgraphTier {
        const above = self.coarseAboveBpPerPx
        return above !== undefined && bpPerPx > above ? 'coarse' : 'fine'
      },
      capFor(tier: SubgraphTier) {
        return tier === 'coarse' ? Infinity : self.maxRegionBp
      },
      // Whether the graph on screen is the one the cut asked for, not the
      // last cut's while this one is in flight
      get graphIsCut() {
        const cut = self.cutRegion
        return (
          cut === undefined ||
          (sameCut(self.graphRegion, cut) &&
            self.cutFoldBelowBp === (self.cutFoldBp ?? 0))
        )
      },
      // Whether a graph with walks drawn whole stays whole at a fold of
      // `wantBp`: under the size walks fold to threads from, where graph-fold
      // refused the cut, or where nothing folds to threads, as in a layout
      // that draws each walk itself or Bandage's drawing. Nothing
      // is known of a cut in flight, so its own fold decides
      walksStayWhole(wantBp: number) {
        return (
          this.graphIsCut &&
          !!self.graph?.paths?.length &&
          self.foldedBelowBp === undefined &&
          (wantBp < THREAD_FOLD_MIN_BP ||
            self.foldRefusal !== undefined ||
            self.graph.reads !== undefined ||
            !self.foldsToThreads)
        )
      },
      // Whether a zoom has moved far enough from the one the drawing was
      // folded for that folding again would show or hide more. A graph with
      // walks folds to threads from THREAD_FOLD_MIN_BP, and a fold rounded
      // to 0 bp counts as 1 bp.
      foldDrifted(bpPerPx: number) {
        const want = FOLD_PX * bpPerPx
        const had = self.cutFoldBp
        return (
          !this.walksStayWhole(want) &&
          (want >= 2 * Math.max(had ?? 0, 1) ||
            (self.foldedBelowBp !== undefined && want <= (had ?? 0) / 2))
        )
      },
      get cutTier(): SubgraphTier {
        return self.coarseCut && self.coarseAboveBpPerPx !== undefined
          ? 'coarse'
          : 'fine'
      },
      // The coarse tier carries no walks, so a track cut by haplotype says
      // how far in its walks come back, by the settled zoom, which holds
      // still through a gesture
      get tierNote() {
        const above = self.coarseAboveBpPerPx
        const seen = self.settledWindow
        const adapter = self.sourceAdapter
        return this.cutTier === 'coarse' &&
          above !== undefined &&
          seen &&
          adapter &&
          cutsByHaplotype(adapter) &&
          self.graph &&
          !self.graph.paths?.length
          ? `Zoom in about ${laneZoomFold(seen.bpPerPx, above)}× for haplotypes`
          : undefined
      },
      // A snapped cut folds by the view's snap level, the same fold for
      // every zoom inside one level; the window folds by the zoom itself
      wantedFoldBp(rung: CutRung | undefined, seen: HostWindow | undefined) {
        const bpPerPx = seen?.bpPerPx ?? self.host?.bpPerPx ?? 0
        return (
          self.statedCutFoldBp ??
          FOLD_PX *
            (seen && self.snapsHostCut && snaps(rung)
              ? (bpPerPx * snapLevel(seen.span)) / seen.span
              : bpPerPx)
        )
      },
      // Whether the fold a cut holds still serves a view that wants
      // `wantBp`, against the want it was cut for where known, else the fold
      // a restored session saved
      foldHolds(wantBp: number) {
        return foldServes(self.cutWantBp ?? self.cutFoldBp, wantBp)
      },
    }))
    .views(self => ({
      foldFor(rung: CutRung | undefined, seen: HostWindow | undefined) {
        return Math.round(self.wantedFoldBp(rung, seen))
      },
    }))
    .views(self => ({
      get haplotypeColors() {
        return haplotypeColorsOf(self.drawnWalks)
      },
      overLimitKey(region: SubgraphRegion, seen: HostWindow) {
        return JSON.stringify([
          region,
          self.tierAt(seen.bpPerPx),
          self.foldFor('wide', seen),
          self.cutKey,
          self.maxGraphNodes,
        ])
      },
    }))
    .views(self => ({
      // The wide snapped cut, else the snapped cut, else the window: a cut
      // past the bp cap or found over the node limit is passed over, and
      // both snapped cuts once one left a walk asked for hollow that a
      // narrower cut would read. Bandage's drawing, unfolded, takes no wide
      // cut, which would run over the limit
      cutFor(seen: HostWindow) {
        const cap = self.capFor(self.tierAt(seen.bpPerPx))
        const takes = (region: SubgraphRegion) =>
          self.snapsHostCut &&
          self.windowForAsked !== self.cutKey &&
          region.end - region.start <= cap &&
          !self.overLimit.has(self.overLimitKey(region, seen))
        const wide = snappedCut(seen, HOLD_TIMES)
        const snapped = snappedCut(seen)
        return self.chosenDrawing !== 'bandage' && takes(wide)
          ? { region: wide, rung: 'wide' as const }
          : takes(snapped)
            ? { region: snapped, rung: 'snapped' as const }
            : {
                region: hostCut(
                  seen,
                  cap,
                  layoutModeByValue(self.chosenLayoutMode).cutMargins,
                ),
                rung: 'window' as const,
              }
      },
    }))
    .views(self => ({
      get cutSnapped() {
        return self.snapsHostCut && snaps(self.cutRung)
      },
      // whether the cut on screen left a walk asked for hollow that a
      // narrower cut would read
      get missedForSize() {
        return missedForItsSize(self.abridged)
      },
    }))
    .views(self => ({
      // Whether the window's own cut is narrower than the cut held, which
      // left a walk asked for hollow for its size, so zooming in reads again
      narrowerWouldRead(seen: HostWindow) {
        const held = self.cutRegion
        const { region } = self.cutFor(seen)
        return (
          self.missedForSize &&
          held !== undefined &&
          region.end - region.start < held.end - held.start
        )
      },
    }))
    .views(self => ({
      // A snapped cut, wide or not, holds while the view is inside it and
      // its fold still serves the view; the window alone holds while the
      // ladder still gives it, and a cut of no known rung holds nothing
      cutHoldsAt(seen: HostWindow) {
        const want = self.wantedFoldBp(self.cutRung, seen)
        return self.snapsHostCut
          ? snaps(self.cutRung)
            ? cutHolds(self.cutRegion, seen) &&
              (self.walksStayWhole(want) || self.foldHolds(want))
            : self.cutRung === 'window' &&
              sameCut(self.cutRegion, self.cutFor(seen).region)
          : cutHolds(
              self.cutRegion,
              seen,
              layoutModeByValue(self.chosenLayoutMode).cutMargins,
            ) &&
              !self.foldDrifted(seen.bpPerPx) &&
              !self.narrowerWouldRead(seen)
      },
    }))
    .views(self => ({
      // Whether a cut refused at its size stands for this window too
      refusedAt(seen: HostWindow) {
        return (
          self.denseTier === self.tierAt(seen.bpPerPx) &&
          denseCovers(self.dense, seen)
        )
      },
      get settledCapBp() {
        const seen = self.settledWindow
        return seen ? self.capFor(self.tierAt(seen.bpPerPx)) : Infinity
      },
      get unzoomableBytes() {
        return isUnzoomableNodeLimitError(self.error)
          ? self.error.bytes
          : undefined
      },
    }))
    .views(self => ({
      get regionTooLarge() {
        const seen = self.settledWindow
        return seen !== undefined && seen.end - seen.start > self.settledCapBp
      },
      get regionTooLargeReason() {
        const seen = self.settledWindow
        return isUnzoomableNodeLimitError(self.error)
          ? self.error.message
          : seen
            ? `Region too large for a graph cut (${formatSpanBp(seen.end - seen.start)}, max ${formatSpanBp(self.settledCapBp)})`
            : ''
      },
      get zoomCanReleaseGate() {
        return self.unzoomableBytes === undefined
      },
      get fetchCanceled() {
        return self.loadCanceled
      },
    }))
    .views(self => ({
      get showsTooLarge() {
        return self.regionTooLarge || self.unzoomableBytes !== undefined
      },
    }))
    .views(self => ({
      get svgReady() {
        return computeSvgReady(
          {
            error: self.error,
            regionTooLarge: self.showsTooLarge,
            extraTerminal: false,
            fetchCanceled: self.loadCanceled,
          },
          () =>
            !self.isLoading &&
            self.hasGraph &&
            !!self.layoutResult &&
            self.repeatNamesSettled,
        )
      },
    }))
    .views(self => ({
      // A cut refused over its node limit is an error marked regionTooLarge,
      // which core's error bar shows with no retry
      get displayPhase(): DisplayPhase {
        return computeDisplayPhase(
          {
            renderError: self.renderError,
            regionTooLarge: self.showsTooLarge,
            error: self.error,
          },
          () =>
            computeActivityPhase(
              {
                isMinimized: self.isMinimized,
                fetchInert: false,
                viewportEmpty:
                  self.host?.initialized === true &&
                  self.host.hasVisibleContent === false,
                isLoading: self.isLoading || !self.hasGraph,
                fetchCanceled: self.loadCanceled,
                awaitingDependentData: false,
                rendersCanvas: true,
                canvasDrawn: self.painted,
              },
              () => true,
              () => self.host?.effectiveBodyMounted ?? true,
            ),
        )
      },
    }))
    .actions(self => {
      const {
        setSubgraphHops,
        setSubgraphHaplotypes,
        setLinks,
        setSitesOpen,
        setDrawing,
        setSiteWidth,
      } = self
      return {
        // a refused cut may fit under other options
        setSubgraphHops(hops: number) {
          setSubgraphHops(hops)
          self.dense = undefined
        },
        setLinks(links: LinksDrawn) {
          setLinks(links)
          self.dense = undefined
        },
        setSitesOpen(open: boolean) {
          setSitesOpen(open)
          self.dense = undefined
        },
        setDrawing(drawing: GraphDrawing) {
          setDrawing(drawing)
          self.dense = undefined
        },
        setSiteWidth(field: SiteWidthField) {
          setSiteWidth(field)
          self.dense = undefined
        },
        setSubgraphHaplotypes(haplotypes: string[] | undefined) {
          setSubgraphHaplotypes(haplotypes)
          self.dense = undefined
        },
      }
    })
    .actions(self => {
      const { resizeHeight } = self
      return {
        // a drag leaves grow for fit rather than for display-kit's fixed, so
        // the drawing stays fitted in the height dragged to
        resizeHeight(distance: number) {
          if (self.heightMode === 'grow') {
            self.setHeightMode('fit')
          }
          return resizeHeight(distance)
        },
      }
    })
    .actions(self => ({
      // Into the config, whose slots nest as the spec does, so a share
      // link, Edit plot and Reset track settings all see it
      writeSpec(path: SpecPath, value: unknown) {
        const conf: AnyConfigurationModel = self.configuration
        // the transform a layout has unset is left unset, or a config set to
        // another layout later would keep this one's
        const own = ggvDefaults(self.chosenLayoutMode, false).transform
        const unset =
          path.length === 1 &&
          path[0] === 'transform' &&
          JSON.stringify(value) === JSON.stringify(own)
        setConf(conf, [...path], unset ? undefined : value)
      },
      setFrame(frame: Frame) {
        setConf(self, 'frame', frame)
      },
      setDense(window: SubgraphRegion | undefined) {
        self.dense = window
        self.denseError = window && self.error
        self.denseTier = window && self.cutTier
      },
      // Cut `cutRegion` again with the current options. A coarse cut hops as
      // a fine one does, since a tier is the same graph folded.
      cut() {
        const region = self.cutRegion
        const adapterConfig = self.sourceAdapter
        if (!region || !adapterConfig) {
          return
        }
        const problem = self.offReference(region)
        if (problem) {
          self.clearGraph()
          self.setError(new Error(problem))
          return
        }
        const coarse = self.cutTier === 'coarse'
        self.markCut()
        return self.cutSubgraph(
          adapterConfig,
          region,
          { ...self.cutOptions, tier: coarse ? 'coarse' : undefined },
          self.cutFoldBp,
          self.cutSnapped,
          coarse ? self.cutEventsBpPerPx : undefined,
        )
      },
    }))
    .actions(self => ({
      narrowsMissedCut() {
        return self.cutSnapped && self.missedForSize && !self.error
      },
      recutAt(seen: HostWindow) {
        self.settledWindow = seen
        const tier = self.tierAt(seen.bpPerPx)
        self.coarseCut = tier === 'coarse'
        const { region, rung } = self.cutFor(seen)
        self.cutRegion = region
        self.cutRung = rung
        self.cutDrawing = self.chosenDrawing
        self.cutWantBp = self.wantedFoldBp(rung, seen)
        self.cutFoldBp = Math.round(self.cutWantBp)
        self.cutEventsBpPerPx = seen.bpPerPx
        self.recuts++
        return self.cut()
      },
    }))
    .actions(self => {
      return {
        // An outrun cut resolves without touching the error, so the error
        // is this cut's only while no later one has started. One the user
        // stopped drew nothing to answer: it neither lifts a refusal nor
        // asks for a narrower cut. Called as the cut begins, while the live
        // signal is its own
        followCut(cut: ReturnType<typeof self.cut>, seen: HostWindow) {
          const signal = self.liveSignal()
          const region = self.cutRegion
          const snapped = self.cutSnapped
          void Promise.resolve(cut).then(overNodeLimit => {
            if (!signal.aborted) {
              if (overNodeLimit === true || isNodeLimitError(self.error)) {
                if (snapped && region) {
                  this.refuseSnappedCut(region, seen)
                } else {
                  this.refuseDenseCut(seen)
                }
              } else {
                // drawn where one was refused, as under a layout with no
                // node limit, so the refusal stands no more
                const { dense } = self
                if (
                  dense &&
                  region?.refName === dense.refName &&
                  region.start <= dense.start &&
                  region.end >= dense.end &&
                  self.error === undefined
                ) {
                  self.setDense(undefined)
                }
                if (self.narrowsMissedCut()) {
                  this.narrowForAsked(seen)
                }
              }
            }
          })
        },
        // A snapped cut that left a walk asked for hollow for its size holds
        // nothing, so the window alone is cut, which may read it, and
        // zooming in cuts a narrower one
        narrowForAsked(seen: HostWindow) {
          self.windowForAsked = self.cutKey
          self.cutRegion = undefined
          this.settleOn(self.settledWindow ?? seen)
        },
        // The settle clock. A window the cut still holds fetches nothing;
        // one past its edge re-cuts, on the tier the zoom asks for, as
        // cutFor says. A canceled cut is re-made by
        // the next move, and a window a refused cut covers keeps its notice
        // without asking again. Returns whether it re-cut.
        settleOn(seen: HostWindow): boolean {
          self.settledWindow = seen
          if (self.regionTooLarge) {
            return false
          }
          const held =
            !self.loadCanceled &&
            self.tierAt(seen.bpPerPx) === self.cutTier &&
            self.cutHoldsAt(seen)
          if (self.refusedAt(seen)) {
            if (!held && self.error === undefined) {
              this.refuseAgain()
            }
            return false
          }
          if (held) {
            return false
          }
          this.release(seen)
          return true
        },
        // The view is back at a window whose cut was refused, from a narrower
        // one whose cut was drawn or is still loading: that cut holds too
        // little of the window to stand for it
        refuseAgain() {
          self.stopLoad()
          self.loadCanceled = false
          self.cutRegion = undefined
          self.setError(self.denseError)
        },
        // A cut made anew for the window, whatever the one on screen holds
        release(seen: HostWindow) {
          this.followCut(self.recutAt(seen), seen)
        },
        // A snapped cut over a node limit holds nothing, so the next cut
        // down the ladder is taken wherever that one is the window's
        refuseSnappedCut(region: SubgraphRegion, seen: HostWindow) {
          const { overLimit } = self
          overLimit.add(self.overLimitKey(region, seen))
          for (const key of overLimit) {
            if (overLimit.size > OVER_LIMIT_KEPT) {
              overLimit.delete(key)
            }
          }
          self.cutRegion = undefined
          this.settleOn(self.settledWindow ?? seen)
        },
        // A cut refused for its node count holds nothing, so a window
        // narrower than this one cuts again
        refuseDenseCut(seen: HostWindow) {
          self.setDense(seen)
          self.cutRegion = undefined
          this.settleOn(self.settledWindow ?? seen)
        },
        // Cut the region again with the current options, or the window on
        // screen where a refused cut left no region
        recut() {
          const seen = self.settledWindow
          // an edit of the track's adapter may drop the tier the held region
          // was cut on, when `cutTier` no longer says which that was, and
          // another tier cuts a region of its own
          const sameTier =
            !seen || self.coarseCut === (self.tierAt(seen.bpPerPx) === 'coarse')
          if (self.cutRegion && sameTier && !this.rungOutgrown(seen)) {
            this.reload()
          } else if (seen) {
            self.cutRegion = undefined
            this.settleOn(seen)
          }
        },
        // Whether the drawing changed since the held cut took its rung, and
        // the ladder now gives another, so the window is cut anew rather
        // than the held region again
        rungOutgrown(seen: HostWindow | undefined) {
          return (
            seen !== undefined &&
            snaps(self.cutRung) &&
            self.cutDrawing !== undefined &&
            self.cutDrawing !== self.chosenDrawing &&
            self.cutFor(seen).rung !== self.cutRung
          )
        },
        relayoutFrom(from: LayoutModeValue) {
          const seen = self.host ? hostWindow(self.host) : undefined
          if (
            seen &&
            !self.regionTooLarge &&
            (self.cutStale ||
              cutRuleOf(from) !== cutRuleOf(self.chosenLayoutMode))
          ) {
            self.setDense(undefined)
            const cut = self.recutAt(seen)
            this.followCut(cut, seen)
            return cut
          }
          return self.recomputeLayout()
        },
        // asked for, or under options changed since, which may fit where a
        // cut was refused
        retryLoad() {
          self.setDense(undefined)
          this.recut()
        },
        reload() {
          const seen =
            self.settledWindow ??
            (self.host ? hostWindow(self.host) : undefined)
          const cut = self.cut()
          if (seen) {
            this.followCut(cut, seen)
          }
        },
        // A restored cut is cut again as saved. A snapped one of no known
        // fold or rung is cut anew for the window, and any other of no known
        // fold folds for the window it is restored into.
        restore(seen: HostWindow | undefined) {
          if (
            seen &&
            self.snapsHostCut &&
            (self.cutFoldBp === undefined || self.cutRung === undefined)
          ) {
            this.release(seen)
          } else {
            if (seen && self.cutFoldBp === undefined) {
              self.cutWantBp = self.wantedFoldBp(self.cutRung, seen)
              self.cutFoldBp = Math.round(self.cutWantBp)
            }
            if (seen) {
              self.cutEventsBpPerPx ??= seen.bpPerPx
            }
            this.reload()
          }
        },
        cancelFetchByUser() {
          self.stopLoad()
        },
      }
    })
    .actions(self => ({
      stretchWithHost(
        before: { bpPerPx: number; offsetPx: number },
        now: { bpPerPx: number; offsetPx: number },
      ) {
        const bounds = self.layoutBounds
        if (!bounds || !self.followsHostView || self.snapsHostCut) {
          return
        }
        // no longer the fit, so the fit autorun cannot undo it before the
        // re-cut lands; followNewLayout fits the new drawing
        if (self.viewportOwner === 'fit') {
          self.viewportOwner = 'user'
        }
        const k = before.bpPerPx / now.bpPerPx
        const midY =
          self.translateY + self.scaleY * (bounds.minY + bounds.h / 2)
        self.scale *= k
        self.translateX = k * (self.translateX + before.offsetPx) - now.offsetPx
        self.translateY = midY - k * (midY - self.translateY)
      },
    }))
    .actions(self => ({
      forceLoad() {
        const bytes = self.unzoomableBytes
        const seen = self.settledWindow
        if (bytes !== undefined) {
          self.forcedByteBudget = bytes
          self.setDense(undefined)
          self.recut()
        } else if (seen) {
          self.setMaxRegionBp(Math.ceil(seen.end - seen.start))
          self.settleOn(seen)
        }
      },
      // The host's two clocks. The frame clock moves x with every frame of
      // the linear view and fetches nothing; the settle clock wakes on its
      // debounced blocks.
      afterAttach() {
        // a restored cut waits for the view's window, which its fold and
        // snap are read against, unless the settle clock cuts first
        if (self.cutRegion && !self.graph) {
          addDisposer(
            self,
            when(
              () => !self.host || hostWindow(self.host) !== undefined,
              () => {
                if (self.recuts === 0) {
                  self.restore(self.host ? hostWindow(self.host) : undefined)
                }
              },
            ),
          )
        }
        addDisposer(
          self,
          reaction(
            () => self.hostPlacesX,
            places => {
              if (!places) {
                self.releaseHost()
              }
            },
            { name: 'GraphHostPlacesX' },
          ),
        )
        addDisposer(
          self,
          reaction(
            () => self.hostFrame,
            frame => {
              if (frame) {
                self.hostTransform(frame.scale, frame.translateX)
              }
            },
            {
              equals: (a, b) =>
                a?.scale === b?.scale && a?.translateX === b?.translateX,
              fireImmediately: true,
              name: 'GraphHostFrame',
            },
          ),
        )
        // A view flipped over a force drawing mirrors it, off the layout the
        // cut already has
        addDisposer(
          self,
          reaction(
            () => self.hostReversed,
            () => {
              if (self.drawnLayoutMode === 'force') {
                self.finishMorph()
                void self.recomputeLayout()
              }
            },
            { name: 'GraphHostFlip' },
          ),
        )
        // The stretch clock: a drawing whose x is not bp follows the host's
        // zoom and pan as a screen-space map, x' = k x + c, until the re-cut
        // lands and morphs from it, as a linear track stretches its blocks
        let seen: { bpPerPx: number; offsetPx: number } | undefined
        addDisposer(
          self,
          reaction(
            () =>
              self.host && !self.hostPlacesX
                ? { bpPerPx: self.host.bpPerPx, offsetPx: self.host.offsetPx }
                : undefined,
            now => {
              const before = seen
              seen = now
              if (now && before && now.bpPerPx > 0) {
                self.stretchWithHost(before, now)
              }
            },
            {
              equals: (a, b) =>
                a?.bpPerPx === b?.bpPerPx && a?.offsetPx === b?.offsetPx,
              fireImmediately: true,
              name: 'GraphHostStretch',
            },
          ),
        )
        // A track clips what runs past its height, so side-by-side panels
        // grow it to what they need as a pane of their own. Only a change in
        // the panels or in the rows their key line wraps to does this, so a
        // track shrunk afterwards stays shrunk.
        addDisposer(
          self,
          reaction(
            () =>
              `${self.facetSetting.field} ${self.facetPlacement?.count} ${self.facetKeyPx}`,
            () => {
              const key = self.facetKeyPx
              const needs =
                (self.facetGridIn(self.paneCeiling - key)?.total ?? 0) + key
              if ((self.facetGrid?.total ?? 0) + key > self.height) {
                self.setHeight(Math.max(self.height, Math.ceil(needs)))
              }
            },
            { name: 'GraphFacetHeight' },
          ),
        )
        // Nor is the track shorter than its key and the drawing's floor, as a
        // standalone pane is not: a key cut by the track's height loses its
        // last rows. Only a change in that floor grows it, and the labels wait
        // for the track to have answered it.
        self.setAnsweredKeyFloor(self.canvasFloor)
        addDisposer(
          self,
          reaction(
            () => self.canvasFloor,
            floor => {
              if (floor > self.height) {
                self.setHeight(Math.ceil(floor))
              }
              self.setAnsweredKeyFloor(floor)
            },
            { name: 'GraphKeyHeight' },
          ),
        )
        addDisposer(
          self,
          reaction(
            () => self.error,
            error => {
              const seen = self.settledWindow
              const region = self.cutRegion
              if (
                seen &&
                region &&
                isDrawLimitError(error) &&
                self.cutSnapped
              ) {
                self.refuseSnappedCut(region, seen)
              }
            },
            { name: 'GraphSnapDrawLimit' },
          ),
        )
        addDisposer(
          self,
          reaction(
            () => self.maxGraphNodes,
            () => {
              const seen = self.settledWindow
              if (seen && self.snapsHostCut && !self.regionTooLarge) {
                self.release(seen)
              }
            },
            { name: 'GraphSnapNodeLimit' },
          ),
        )
        addDisposer(
          self,
          reaction(
            () => self.host?.coarseDynamicBlocks,
            blocks => {
              const { host } = self
              const seen = blocks && host ? hostWindow(host) : undefined
              if (seen) {
                self.settleOn(seen)
              }
            },
            { fireImmediately: true, name: 'GraphHostSettle' },
          ),
        )
      },
    }))
    .views(self => ({
      // The window on screen as a view of its own, drawn as the track draws
      // it: the cut less the margins it holds for panning. A window forced
      // past the cap carries its own span as the cap.
      get graphViewSpec() {
        const seen = self.host ? hostWindow(self.host) : undefined
        const trackId = self.sourceTrackId
        if (
          !seen ||
          !trackId ||
          !self.hasGraph ||
          self.coarseCut ||
          self.regionTooLarge ||
          self.refusedAt(seen)
        ) {
          return undefined
        }
        const start = Math.floor(seen.start)
        const end = Math.ceil(seen.end)
        return {
          ...paneSettings(self),
          loadedTrackId: trackId,
          loadedRegion: {
            refName: seen.refName,
            assemblyName: seen.assemblyName,
            start,
            end,
          },
          spec: viewSpecOf(self.launchSpec, {
            haplotypes: self.cutHaplotypes,
            bp: Math.max(self.maxRegionBp, end - start),
            mode: self.chosenLayoutMode,
          }),
          connectedViewId: self.host?.id,
        } satisfies GraphViewSpec
      },
    }))
    .actions(self => ({
      openGraphView() {
        const spec = self.graphViewSpec
        if (spec) {
          getSession(self).addView('GraphGenomeView', spec)
        }
      },
    }))
    .views(self => ({
      // Which haplotypes a GBZ or walk-indexed cut is for: every one in the
      // graph, the config's default set or the assemblies the track names,
      // or a list chosen in Graph settings
      cutMenuItems(): MenuItem[] {
        const adapter = self.sourceAdapter
        const track = self.sourceTrack
        if (!adapter || !track || !cutsByHaplotype(adapter)) {
          return []
        }
        const defaults = configHaplotypes(adapter)
        const lanes = trackLanes(track)
        const names = self.haplotypeNames
        const chosen = self.subgraphHaplotypes
        return [
          { type: 'subHeader', label: 'Load' },
          {
            type: 'radio',
            label: names
              ? `Every haplotype in the graph (${names.length.toLocaleString()})`
              : 'Every haplotype in the graph',
            checked: chosen ? chosen.length === 0 : !defaults && !lanes,
            onClick: () => {
              self.setSubgraphHaplotypes([])
            },
          },
          ...(defaults || lanes
            ? [
                {
                  type: 'radio' as const,
                  label: defaults
                    ? "The track's default haplotypes"
                    : `The track's ${lanes?.length} assemblies`,
                  checked: chosen === undefined,
                  onClick: () => {
                    self.setSubgraphHaplotypes(undefined)
                  },
                },
              ]
            : []),
          {
            type: 'radio',
            label: 'Chosen in Graph settings...',
            checked: (chosen?.length ?? 0) > 0,
            onClick: () => {
              this.openSettings()
            },
          },
        ]
      },
      openSettings() {
        getSession(self).queueDialog(onClose => [
          GraphSettingsDialog,
          { model: self, onClose },
        ])
      },
      async renderSvg(opts?: ExportSvgDisplayOptions): Promise<ReactNode> {
        const { renderGraphTrackSvg } = await import('./renderSvg')
        return renderGraphTrackSvg(
          self as unknown as LinearGraphDisplayModel,
          opts,
        )
      },
      trackMenuItems(): MenuItem[] {
        const launches = self.launchMenuItems()
        pushLaunchItem(launches, {
          label: 'Graph genome view',
          icon: BubbleChartIcon,
          disabled: !self.graphViewSpec,
          disabledHelpText:
            self.error && !isNodeLimitError(self.error)
              ? 'The track could not cut a graph here'
              : self.isLoading && !self.hasGraph
                ? 'The track is still cutting its graph'
                : self.unzoomableBytes !== undefined
                  ? 'Force load the track to cut a graph here'
                  : 'Zoom in until the track cuts a graph',
          onClick: () => {
            self.openGraphView()
          },
        })
        // Per-haplotype items go under Haplotypes, and figure export stays in
        // the graph genome view's menu: the linear view's Export SVG already
        // draws this track
        const haplotypes = [
          ...this.cutMenuItems(),
          ...self.highlightMenuItems(),
        ]
        return [
          ...(haplotypes.length > 0
            ? [{ label: 'Haplotypes', icon: RouteIcon, subMenu: haplotypes }]
            : []),
          ...self.graphMenuItems(),
          {
            label: 'Track sizing',
            icon: HeightIcon,
            subMenu: TRACK_SIZINGS.map(({ fit, frame, label, helpText }) => ({
              type: 'radio' as const,
              label,
              helpText,
              checked:
                self.heightMode === fit &&
                (frame === undefined || self.frame === frame),
              onClick: () => {
                self.setHeightMode(fit)
                if (frame) {
                  self.setFrame(frame)
                }
              },
            })),
          },
          {
            label: 'Graph settings...',
            icon: SettingsIcon,
            helpText: 'Subgraph, drawing and force-directed layout',
            onClick: () => {
              this.openSettings()
            },
          },
          ...launches,
          ...editPlotMenuItems(self),
        ]
      },
    }))
}

export type LinearGraphDisplayStateModel = ReturnType<typeof stateModelFactory>
export type LinearGraphDisplayModel = Instance<LinearGraphDisplayStateModel>
