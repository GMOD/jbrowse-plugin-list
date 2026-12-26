import { inkUnderBox, sameInkOnPane } from '@jbrowse/bandage-core/drawnInk'
import { drawnMarks, graphKey } from '@jbrowse/bandage-core/graphKey'
import { LEGEND_INSET_PX, keyCornerBox } from '@jbrowse/bandage-core/keyColumn'
import {
  genesForDeeperZoom,
  layoutLabels,
} from '@jbrowse/bandage-core/labelLayout'
import { FIT_PADDING } from '@jbrowse/bandage-core/layout/fitAssumptions'
import { resolvePanSNPrefix } from '@jbrowse/bandage-core/pansn'
import { passLabelCandidates } from '@jbrowse/bandage-core/passLabels'
import { keyedView } from '@jbrowse/bandage-core/viewport'
import { getEnv, getRpcSessionId, getSession } from '@jbrowse/core/util'
import {
  addDisposer,
  flow,
  isAlive,
  toGenerator,
} from '@jbrowse/mobx-state-tree'
import { computed, reaction, untracked } from 'mobx'

import { hollowPanes } from '../HollowWalkWidget/hollowPanes'
import { DEFAULT_GRAPH_DRAWING } from '../graphDrawing'
import {
  configHaplotypes,
  graphReferenceAssembly,
  offReferenceProblem,
  trackAdapterSource,
  walkIndexed,
} from '../graphTrackConfig'
import { cutUnabridged } from '../hollowWalks'
import { canonicalAssemblyName } from '../launchFromGraph/launchFromGraph'
import {
  REPEAT_NAMES_STOPPED,
  ledgerAfter,
  mayAsk,
  repeatReadKey,
  siteNameCarriers,
  siteNamesOf,
} from '../repeatNames/repeatNames'
import {
  genesNotNamed,
  thinGeneNames,
  unnamedPinnedCount,
} from './genes/geneNameThinning'
import { placeHighlightLabels } from './highlightLabels'
import { withLaunchActions } from './pane/launchActions'
import { VIEWPORT_DEBOUNCE_MS, sameBounds } from './pane/paneBase'

import type { SubgraphCutOptions, SubgraphRegion } from '../GetSubgraph'
import type { SiteName } from '../repeatNames/repeatNames'
import type {
  CarrierStretch,
  RepeatNameResult,
} from '../repeatNames/sourceNames'
import type { KeySpace } from './components/Legend'
import type { PaneLayout } from './tubeMapPanels'
import type {
  DrawnMarks,
  GraphKey,
  GraphKeyEntry,
} from '@jbrowse/bandage-core/graphKey'
import type { KeyCornerBox } from '@jbrowse/bandage-core/keyColumn'
import type { LabelLayout } from '@jbrowse/bandage-core/labelLayout'
import type { Box } from '@jbrowse/bandage-core/overlayLabels'
import type { Bounds } from '@jbrowse/bandage-core/pipeline'
import type { Graph } from '@jbrowse/bandage-core/types'
import type { Instance } from '@jbrowse/mobx-state-tree'

export { MAX_GRAPH_REGION_BP, fileName, formatSpanBp } from './pane/paneBase'

// The haplotypes a cut was asked for as the PanSN prefixes its walks carry,
// an assembly name mapped as the adapter maps it
function askedPrefixes(
  adapter: Record<string, unknown> | undefined,
  names: readonly string[] | undefined,
) {
  return (
    adapter &&
    names?.map(name =>
      resolvePanSNPrefix({ getConf: slot => adapter[slot] }, name),
    )
  )
}

const NO_LABELS: LabelLayout = {
  bubbles: [],
  ticks: [],
  genes: [],
  passes: [],
  names: [],
  sizes: [],
  loopNames: [],
}

const NO_LEGEND = { width: 0, height: 0 }

const NO_GENES: ReadonlySet<string> = new Set()

const sameEntry = (a: GraphKeyEntry, b: GraphKeyEntry | undefined) =>
  !!b &&
  a.key === b.key &&
  a.text === b.text &&
  a.strong === b.strong &&
  a.under === b.under &&
  a.hover === b.hover &&
  a.walk === b.walk &&
  JSON.stringify(a.swatch) === JSON.stringify(b.swatch)

const sameKey = (a: GraphKey, b: GraphKey) =>
  a.length === b.length &&
  a.every((section, i) => {
    const other = b[i]
    return (
      !!other &&
      section.id === other.id &&
      section.group === other.group &&
      section.entries.length === other.entries.length &&
      section.entries.every((entry, j) => sameEntry(entry, other.entries[j]))
    )
  })

// Each site a fold hid before the drawing, by its index, as drawnMarks keys
// those in view, with whether most haplotypes carry it; those in view where
// the graph has none
const everyHiddenSite = (
  graph: Graph | undefined,
  inView: Map<number, boolean>,
) =>
  graph?.hiddenSites?.length
    ? new Map(graph.hiddenSites.map((site, i) => [i, !!site.common]))
    : inView

// what a track's key takes across besides its groups: its border and padding
const KEY_FRAME_PX = 18

// The pane every graph drawing is: a view of its own, or a display inside a
// linear view. Built in stages under pane/, each extending the one before,
// and given here the cut options both hosts share.
export const GraphPane = withLaunchActions
  // The view the key keys, set once a pan or zoom has settled (afterAttach),
  // so the key, and the labels that wait on its measure, hold still through a
  // gesture. Until one is set on the drawing's layout, the pane's view as it
  // is.
  .volatile(() => ({
    settledKeyView: undefined as
      | { view: Bounds; layout: PaneLayout | undefined }
      | undefined,
  }))
  .actions(self => ({
    setSettledKeyView(view: Bounds) {
      self.settledKeyView = { view, layout: self.layoutResult }
    },
  }))
  .views(self => ({
    get liveKeyView() {
      return keyedView(self, self.axisScale, {
        paneWidth: self.showsKeyRule ? self.drawingWidth : self.paneWidth,
        canvasHeight: self.canvasHeight,
        referenceStripZonePx: self.drawingCut?.top ?? self.referenceStripZonePx,
      })
    },
    get keyView() {
      const settled = self.settledKeyView
      return settled && settled.layout === self.layoutResult
        ? settled.view
        : this.liveKeyView
    },
  }))
  // The batch the key reads: the drawing settled on this layout, and none
  // ahead of its first build, so no mark of the last layout is keyed
  .views(self => ({
    get keyBatch() {
      const options =
        self.settledLayout === self.layoutResult ||
        self.morphing ||
        self.layoutResult?.tubeMap
          ? undefined
          : self.drawingOptions(
              self.drawnHighlight,
              self.effectiveDrawPaths,
              self.buildView,
            )
      return options ? { edgeCurves: [], nodeStrokes: [] } : self.settledBatch
    },
  }))
  // bandage-core's key for the graph on screen, which the legend and the
  // facet key draw: of the drawing the pane shows beside the key, or of
  // every facet panel's whole. A view that brings no mark in or out leaves it
  // as it was.
  .views(self => {
    const keyOf = (marks: DrawnMarks) => {
      const graph = self.drawnGraph
      const spec = self.resolvedSpec
      return graph && spec
        ? graphKey(graph, self.layoutResult ?? {}, {
            region: self.axisRegion,
            spec,
            lift: self.walkLift,
            panels: self.facetPanels,
            walkLabel: name => self.walkLabel(name),
            drawsNodes: self.drawsNodes,
            haplotypes: askedPrefixes(self.sourceAdapter, self.graphHaplotypes),
            // the walk file's own list of haplotypes, which the key counts
            // the chosen ones of
            fileHaplotypes: self.haplotypeNames?.length,
            marks,
            coarseTier: self.coarseTierCut,
            genePins: self.genePins,
            exons: self.exonOutlines,
            siteGenes: self.readsSiteGenes,
            geneColors: self.geneColors,
            halos: self.bubbleHalos,
            unlabelled: self.labelsNodeSizes ? 'reserved' : undefined,
            genesNamed: 'reserved',
            abridged: self.drawnAbridged,
            counts: spec.legend?.counts !== false,
          })
        : []
    }
    const drawn = computed(() => {
      const drawings = self.facetDrawings
      return drawings
        ? drawnMarks(
            drawings.flatMap(drawing => (drawing ? [drawing.batch] : [])),
          )
        : drawnMarks([self.keyBatch], self.keyView)
    })
    const key = computed(() => keyOf(drawn.get()), { equals: sameKey })
    // The key as it would read were every mark drawn, which sizes the key's
    // column, so the drawing beside it holds still as rows come and go
    const possible = computed(
      () => {
        const marks = drawn.get()
        return keyOf({
          ...marks,
          longSkip: true,
          archSkip: true,
          shortSkip: true,
          placeholder: true,
          plainNode: true,
          plainLink: true,
          offReference: true,
          threads: true,
          widthsVary: true,
          linkWidthsVary: true,
          ribbons: true,
          headsAgainst: true,
          headsAlong: true,
          headsHaloed: true,
          ends: true,
          paleBand: marks.paleBand ?? { ink: 0, px: 2 },
          lengthTicks: true,
          groupTicks: true,
          // every site a fold hid, wherever it lies, so the line saying what
          // is hidden holds its column as the view takes sites in and out
          hiddenSites: everyHiddenSite(self.drawnGraph, marks.hiddenSites),
          // and every gap in an assembly, for the same line on those
          gaps: new Set(self.drawnGraph?.threadFold?.gaps?.keys()),
          // every walk lifted, wherever it is drawn
          lanes: undefined,
        })
      },
      { equals: sameKey },
    )
    // The key of the whole drawing, in view or not, for the height of the band
    // a track's drawing leaves its key: every mark there might be, as above,
    // is seven lines at MHC where the drawing's own are five
    const wholeDrawing = computed(
      () => {
        const marks = drawnMarks([self.keyBatch])
        return keyOf({
          ...marks,
          hiddenSites: everyHiddenSite(self.drawnGraph, marks.hiddenSites),
          gaps: new Set(self.drawnGraph?.threadFold?.gaps?.keys()),
        })
      },
      { equals: sameKey },
    )
    return {
      get wholeGraphKey() {
        return wholeDrawing.get()
      },
      get graphKey() {
        return key.get()
      },
      get possibleGraphKey() {
        return possible.get()
      },
    }
  })
  // Each lifted walk's passes named on the graph, which the labels place
  // with the rest; a faceted pane names none
  .views(self => ({
    get passLabels() {
      return !self.facetPanels &&
        self.walkLift?.walks.some(walk => walk.walkPasses)
        ? passLabelCandidates(
            self.drawnBatch,
            self.walkLift,
            self.screenTransform,
            { width: self.paneWidth, height: self.canvasHeight },
          )
        : []
    },
  }))
  // The pane's batch as the labels read its ink: a rebuild that paints the
  // same ink on the pane, as the one after a settled fit or a pan does, is
  // not news to them, so it does not lay them out again
  .views(self => {
    const inkOnPane = computed(() => self.drawnBatch, {
      equals: (a, b) =>
        untracked(() =>
          sameInkOnPane(a, b, {
            ...self.screenTransform,
            width: self.paneWidth,
            height: self.canvasHeight,
          }),
        ),
    })
    return {
      get drawnInk() {
        inkOnPane.get()
        return untracked(() => self.drawnBatch)
      },
    }
  })
  // Under legend.placement 'corner', a track's default, its controls are at the
  // top right, where they are with the key hidden, and the key at the bottom
  // right (keyAtFoot). In a view of its own the key takes the first corner
  // bandage-core's keyCornerBox finds clear of the drawing's ink and of the
  // controls, else lies under them
  .views(self => ({
    get keyInCorner() {
      return (
        self.legendShown &&
        self.legendPlacement === 'corner' &&
        !self.facetPanels
      )
    },
    // The room a key in a corner lays its groups in: a track's the pane's
    // width, breaking a tall group into columns, a view's own two columns
    get keySpace(): KeySpace {
      return self.keyHoldsFoot
        ? {
            px: self.paneWidth - 2 * LEGEND_INSET_PX - KEY_FRAME_PX,
            most: Infinity,
            splits: true,
          }
        : { px: Infinity, most: 2, splits: false }
    },
    get keyControlsBox(): Box | undefined {
      const { width, height } = self.keyControlsSize
      const top = self.referenceStripZonePx + LEGEND_INSET_PX
      return this.keyInCorner && width > 0
        ? {
            x0: self.paneWidth - LEGEND_INSET_PX - width,
            x1: self.paneWidth - LEGEND_INSET_PX,
            y0: top,
            y1: top + height,
          }
        : undefined
    },
    // The bottom right corner, where the pane holds the key under its
    // controls. A drawing the host places starts at the top with its
    // reference, so its foot is what a key costs least, and one corner
    // whatever the ink keeps the key still as the drawing slides under it
    get keyAtFoot(): KeyCornerBox | undefined {
      const { height } = self.legendSize
      const y1 = self.canvasHeight - LEGEND_INSET_PX
      const y0 = y1 - height
      return height > 0 && y0 >= this.keyUnderControls.y0
        ? { ...this.keyUnderControls, corner: 'bottom-right', y0, y1 }
        : undefined
    },
    get keyCorner(): KeyCornerBox | undefined {
      if (this.keyInCorner && self.keyHoldsFoot) {
        return this.keyAtFoot
      }
      const batch = this.keyInCorner ? self.drawnInk : undefined
      const controls = this.keyControlsBox
      const under =
        batch &&
        inkUnderBox(batch, {
          ...self.screenTransform,
          width: self.paneWidth,
          height: self.canvasHeight,
        })
      return under
        ? keyCornerBox(
            {
              paneWidth: self.paneWidth,
              canvasHeight: self.canvasHeight,
              legendSize: self.legendSize,
              referenceStripZonePx: self.referenceStripZonePx,
              reserved: controls ? [controls] : [],
            },
            box => under(box, () => false),
          )
        : undefined
    },
    // the key's box where no corner is clear: under its controls, at the
    // pane's right edge
    get keyUnderControls(): Box {
      const { width, height } = self.legendSize
      const y0 =
        (this.keyControlsBox?.y1 ??
          self.referenceStripZonePx + LEGEND_INSET_PX) + LEGEND_INSET_PX
      return {
        x0: self.paneWidth - LEGEND_INSET_PX - width,
        x1: self.paneWidth - LEGEND_INSET_PX,
        y0,
        y1: y0 + height,
      }
    },
    // what the labels keep out of in place of the key's column
    get keyBoxes(): Box[] | undefined {
      const controls = this.keyControlsBox
      return this.keyInCorner
        ? [
            ...(controls ? [controls] : []),
            this.keyCorner ?? this.keyUnderControls,
          ]
        : undefined
    },
  }))
  // The named sites: each site of the graph on screen whose chip carrier's
  // stretch this pane has read a name for, joined by that read, so a name
  // read for a cut that is gone names only a site of the same stretch
  .views(self => ({
    get repeatNameAdapterKey() {
      const adapter = self.sourceAdapter
      return adapter ? JSON.stringify(adapter) : undefined
    },
    get repeatNameHaplotypes() {
      const named = self.namedHaplotypes
      return named && named.adapter === this.repeatNameAdapterKey
        ? named.haplotypes
        : undefined
    },
    get siteNames() {
      const haplotypes = this.repeatNameHaplotypes
      const graph = self.graph
      return self.repeatNames && haplotypes && graph
        ? siteNamesOf(graph, haplotypes, self.repeatNameLedger.names)
        : new Map<string, SiteName>()
    },
    // the named sites' chips, which their size labels try before the length
    get nodeNames() {
      const named = this.siteNames
      return named.size > 0
        ? new Map([...named].map(([id, { chip }]) => [id, chip]))
        : undefined
    },
    siteNameLines(id: string) {
      return this.siteNames.get(id)?.lines ?? []
    },
  }))
  // The pane the labels are placed on. Under a key in a band above the
  // drawing they keep out of that band, where bandage-core would keep them out
  // of a column the key does not take. A drawing cut at the key's column
  // places them inside the cut, so none is cut by the rule.
  .views(self => ({
    // the spec's labels, which say whether lengths and loops' lengths show
    get labels() {
      return self.fullSpec.labels
    },
    // the spec's axis, whose ticks mark reference coordinates along the
    // reference's nodes, where the canvas draws them and not a tube map
    get axis() {
      return self.drawsNodes && !self.layoutResult?.tubeMap
        ? self.fullSpec.axis
        : undefined
    },
    // the stretch an unstated tick interval is chosen for: the linear view's
    // window, else the region cut
    get tickRegion() {
      return self.viewWindow ?? self.axisRegion
    },
    // the linear view's zoom, whose ruler the ticks write their coordinates
    // as
    get rulerBpPerPx() {
      return self.host?.bpPerPx
    },
  }))
  // The bp a px of the drawing spans: the linear view's zoom where one hosts
  // the pane, else the drawing's own where its x is reference bp, else none
  .views(self => ({
    get drawnBpPerPx() {
      return (
        self.host?.bpPerPx ??
        (self.xIsReferenceBp ? 1 / Math.abs(self.axisScale.scaleX) : undefined)
      )
    },
  }))
  // On a wide view, the gene names thinned to one per column of the drawing;
  // the exons and the hover keep every gene
  .views(self => ({
    get geneNameThinning() {
      return thinGeneNames(self.genePins, {
        bpPerPx: self.drawnBpPerPx,
        pxPerUnit: Math.abs(self.axisScale.scaleX),
        liftedWalks: self.liftedWalks,
        liftedLabels: self.liftedLabels,
        highlighted: self.highlighted,
      })
    },
  }))
  .views(self => ({
    get labelSource() {
      const band = self.keyBandTop
      const cut = self.showsKeyRule
      const { pins, unnamed } = self.geneNameThinning
      return band === undefined && !cut && unnamed.length === 0
        ? self
        : new Proxy(self, {
            get: (model, key): unknown =>
              key === 'legendSize' && (band !== undefined || cut)
                ? NO_LEGEND
                : key === 'paneWidth' && cut
                  ? model.drawingWidth
                  : key === 'referenceStripZonePx' && band !== undefined
                    ? band - FIT_PADDING
                    : key === 'genePins'
                      ? pins
                      : Reflect.get(model, key),
          })
    },
    // the genes thinning left unnamed that the pane shows at their own pin,
    // which the key's "N of M genes named" counts in M and a deeper zoom names
    get genesThinnedAway() {
      return unnamedPinnedCount(this.labelSource, self.geneNameThinning.unnamed)
    },
  }))
  // The labels, placed once the frame is settled (labelFrameSettled), and the
  // genes only a deeper zoom names, which the key's line under the gene
  // outline counts: known before any label is placed, so the key the frame
  // waits on never waits on the labels
  .views(self => ({
    get overlayLabels(): LabelLayout {
      if (!self.labelFrameSettled) {
        return NO_LABELS
      }
      const labels = layoutLabels(self.labelSource)
      const thinned = self.genesThinnedAway
      const named = labels.genesNamed
      return named && thinned > 0
        ? {
            ...labels,
            genesNamed: {
              ...named,
              of: named.of + thinned,
              deeper: named.deeper + thinned,
            },
          }
        : labels
    },
    get genesForDeeperZoom() {
      return self.layoutResult
        ? genesForDeeperZoom(self.labelSource) + self.genesThinnedAway
        : 0
    },
  }))
  // The genes the drawing could name that no chip names at this zoom, which a
  // node's hover counts; none until the labels are placed
  .views(self => ({
    get genesNotNamed(): ReadonlySet<string> {
      return self.labelFrameSettled
        ? genesNotNamed(
            self.genePins,
            self.liftedWalks,
            self.overlayLabels.genes,
            self.liftedLabels,
          )
        : NO_GENES
    },
  }))
  .views(self => ({
    get highlightLabels() {
      return self.labelFrameSettled
        ? placeHighlightLabels(
            self.highlightSpans,
            self.labelSource,
            self.overlayLabels,
          )
        : []
    },
  }))
  // What "Repeat names" asks for: the sites whose lengths are placed, not yet
  // read, of a file that has not failed, until three files fail in a row
  .views(self => ({
    get repeatNamesWanted() {
      const haplotypes = self.repeatNameHaplotypes
      const graph = self.graph
      const ledger = self.repeatNameLedger
      return self.repeatNames && haplotypes && graph && self.foldsToThreads
        ? siteNameCarriers(
            graph,
            self.overlayLabels.sizes.map(label => label.node),
            haplotypes,
          ).filter(
            ({ carrier, named }) =>
              mayAsk(ledger, named.repeats) &&
              !ledger.names.has(repeatReadKey(named.repeats, carrier)),
          )
        : []
    },
    // whether every name the drawing asks for has been answered or given up
    get repeatNamesSettled() {
      return (
        !self.repeatNames ||
        self.repeatNameAdapterKey === undefined ||
        self.repeatNameLedger.stopped ||
        (self.namedHaplotypes?.adapter === self.repeatNameAdapterKey &&
          !self.repeatNamesAsking &&
          this.repeatNamesWanted.length === 0)
      )
    },
  }))
  // One request at a time: first which haplotypes the source track's adapter
  // names, then each wanted site's stretch. Each answer is kept by what was
  // read; an aborted request keeps nothing.
  .actions(self => {
    let controller = new AbortController()
    let again = false

    function* ask(
      adapterConfig: Record<string, unknown>,
      reads: CarrierStretch[],
      signal: AbortSignal,
    ) {
      try {
        return yield* toGenerator(
          getSession(self).rpcManager.call(
            getRpcSessionId(self),
            'GetRepeatNames',
            // eslint-disable-next-line local/no-restricted-syntax -- a background read for labels already placed, which has no status line; the pane's belongs to the cut
            { adapterConfig, reads, signal },
          ),
        )
      } catch (e) {
        if (!signal.aborted && reads.length === 0) {
          getSession(self).notify(
            `Repeat names are not drawn: the list of named haplotypes did not load (${String(e)})`,
            'warning',
          )
        }
        return signal.aborted
          ? undefined
          : {
              haplotypes: undefined,
              names: reads.map((): RepeatNameResult => ({ kind: 'failed' })),
            }
      }
    }

    function* askAll(signal: AbortSignal) {
      const adapterConfig = self.sourceAdapter
      const adapter = self.repeatNameAdapterKey
      if (self.repeatNames && adapterConfig && adapter !== undefined) {
        if (self.namedHaplotypes?.adapter !== adapter) {
          const answer = yield* ask(adapterConfig, [], signal)
          if (answer && isAlive(self)) {
            self.namedHaplotypes = { adapter, haplotypes: answer.haplotypes }
          }
        }
        let [next] = isAlive(self) ? self.repeatNamesWanted : []
        while (next && !signal.aborted) {
          const { carrier, named } = next
          const answer = yield* ask(
            adapterConfig,
            [{ path: carrier.path, start: carrier.start, bp: carrier.bp }],
            signal,
          )
          const result = answer?.names[0]
          if (result && isAlive(self)) {
            const ledger = ledgerAfter(
              self.repeatNameLedger,
              named.repeats,
              repeatReadKey(named.repeats, carrier),
              result,
            )
            if (ledger.stopped && !self.repeatNameLedger.stopped) {
              getSession(self).notify(REPEAT_NAMES_STOPPED, 'warning')
            }
            self.repeatNameLedger = ledger
          }
          ;[next] = result && isAlive(self) ? self.repeatNamesWanted : []
        }
      }
    }

    const loadRepeatNames = flow(function* () {
      if (self.repeatNamesAsking) {
        again = true
      } else {
        self.repeatNamesAsking = true
        const { signal } = controller
        try {
          again = true
          while (again && !signal.aborted && isAlive(self)) {
            again = false
            yield* askAll(signal)
          }
        } finally {
          if (isAlive(self)) {
            self.repeatNamesAsking = false
          }
        }
        if (
          signal.aborted &&
          isAlive(self) &&
          (again || !self.repeatNamesSettled)
        ) {
          again = false
          void loadRepeatNames()
        }
      }
    })

    return {
      loadRepeatNames,
      // a new cut stops the request under way, for thrift
      abortRepeatNames() {
        controller.abort()
        controller = new AbortController()
      },
    }
  })
  .views(self => ({
    // the config's defaultHaplotypes, which a cut is for until the user
    // picks others
    get trackHaplotypes(): string[] | undefined {
      const adapter = self.sourceAdapter
      return adapter && configHaplotypes(adapter)
    },
  }))
  .views(self => ({
    get cutHaplotypes() {
      return self.subgraphHaplotypes ?? self.trackHaplotypes
    },
    // Why the source track cannot cut `region`, which is a window on an
    // assembly other than the graph's reference. A track may name its
    // reference by an alias of the assembly the window is on.
    offReference(region: SubgraphRegion) {
      const track = self.sourceTrack
      const reference = track && graphReferenceAssembly(track)
      const session = getSession(self)
      return reference === undefined
        ? undefined
        : offReferenceProblem(
            canonicalAssemblyName(session, reference),
            canonicalAssemblyName(session, region.assemblyName),
          )
    },
  }))
  .views(self => ({
    get cutUnabridged() {
      return cutUnabridged(self.unabridged, self.walksWanted)
    },
  }))
  .views(self => ({
    get cutOptions(): SubgraphCutOptions {
      return {
        hops: self.subgraphHops,
        ...(self.subgraphContextBp === undefined
          ? {}
          : { context: self.subgraphContextBp }),
        haplotypes: self.cutHaplotypes,
        ...(self.chosenLayoutMode === 'walkrows' ? { walkRows: true } : {}),
        ...(self.modeDrawsNodes ? { links: self.chosenLinks } : {}),
        ...(self.foldsToThreads
          ? {
              ...(self.foldSites === undefined
                ? {}
                : { sites: self.foldSites }),
              site: self.chosenSite,
            }
          : {}),
        ...(self.cutsWholeWalks ? { snarls: 'overlapping' as const } : {}),
        unabridged: self.cutUnabridged,
        ...(self.modeDrawsNodes ? { nodeLimit: self.maxGraphNodes } : {}),
        ...(self.forcedByteBudget
          ? { forcedByteBudget: self.forcedByteBudget }
          : {}),
      }
    },
  }))
  .views(self => ({
    // the files the track's config reads, as it states them: the PanSN names
    // its adapter config takes from the session's assemblies settle after a
    // cut and are no edit of the track
    get cutSource() {
      const track = self.sourceTrack
      return (
        track &&
        JSON.stringify(trackAdapterSource(track, getEnv(self).pluginManager))
      )
    },
    // the options a cut is made with, and the drawing it is folded for in a
    // layout that draws nodes
    get cutKey() {
      const steps = self.graphSteps
      return JSON.stringify({
        ...(self.chosenDrawing === DEFAULT_GRAPH_DRAWING || !self.modeDrawsNodes
          ? self.cutOptions
          : { ...self.cutOptions, drawing: self.chosenDrawing }),
        ...(steps.length > 0 ? { steps } : {}),
        ...(self.statedCutFoldBp === undefined
          ? {}
          : { fold: self.statedCutFoldBp }),
        ...(self.stripReadsFoldedWalks ? { strip: true } : {}),
      })
    },
  }))
  .views(self => ({
    // Whether the graph on screen was cut with other options than the ones
    // stated now, or from other files. One whose track has left the session
    // was not: there is nothing else to cut it from.
    get cutStale() {
      return (
        self.cutKeyOnRecord !== undefined &&
        (self.cutKeyOnRecord !== self.cutKey ||
          (self.cutSource !== undefined &&
            self.cutSourceOnRecord !== self.cutSource))
      )
    },
  }))
  .actions(self => ({
    markCut() {
      self.cutKeyOnRecord = self.cutKey
      self.cutSourceOnRecord = self.cutSource
    },
    setHaplotypeNames(names: string[] | undefined) {
      self.haplotypeNames = names
    },
  }))
  .actions(self => ({
    // A failed read leaves the picker taking typed names
    async fetchHaplotypeNames(
      adapterConfig: Record<string, unknown>,
      signal?: AbortSignal,
    ) {
      try {
        const names = await getSession(self).rpcManager.call(
          getRpcSessionId(self),
          'GetGraphHaplotypes',
          // eslint-disable-next-line local/no-restricted-syntax -- a background read for the haplotype picker, which has no status line; the pane's belongs to the cut
          { adapterConfig, signal },
        )
        if (isAlive(self) && !signal?.aborted) {
          self.setHaplotypeNames(names)
        }
      } catch (e) {
        if (!signal?.aborted) {
          console.warn('[GraphGenomeView] no haplotype names', e)
        }
      }
    },
  }))
  .actions(self => ({
    afterAttach() {
      hollowPanes.set(self.id, self)
      addDisposer(self, () => {
        hollowPanes.delete(self.id)
      })
      let namesRead: AbortController | undefined
      addDisposer(self, () => {
        namesRead?.abort()
      })
      addDisposer(
        self,
        reaction(
          () => {
            const adapter = self.sourceAdapter
            return adapter && walkIndexed(adapter) ? adapter : undefined
          },
          adapterConfig => {
            namesRead?.abort()
            namesRead = undefined
            self.setHaplotypeNames(undefined)
            if (adapterConfig) {
              namesRead = new AbortController()
              void self.fetchHaplotypeNames(adapterConfig, namesRead.signal)
            }
          },
          {
            fireImmediately: true,
            // a lane adapter's config is rebuilt whenever an assembly is
            // added, which would drop and re-read the names
            equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
            name: 'GraphHaplotypeNames',
          },
        ),
      )
      // "Repeat names" asks once the view is still and the lengths placed,
      // and a new cut stops what it was asking
      addDisposer(
        self,
        reaction(
          () => self.graph,
          () => {
            self.abortRepeatNames()
          },
          { name: 'GraphRepeatNamesAbort' },
        ),
      )
      addDisposer(
        self,
        reaction(
          () =>
            self.repeatNames && self.repeatNameAdapterKey !== undefined
              ? JSON.stringify([
                  self.repeatNameHaplotypes !== undefined,
                  self.namedHaplotypes?.adapter === self.repeatNameAdapterKey,
                  self.repeatNamesWanted.map(({ carrier, named }) =>
                    repeatReadKey(named.repeats, carrier),
                  ),
                ])
              : undefined,
          wanted => {
            if (wanted !== undefined) {
              void self.loadRepeatNames()
            }
          },
          {
            delay: VIEWPORT_DEBOUNCE_MS,
            fireImmediately: true,
            name: 'GraphRepeatNames',
          },
        ),
      )
      addDisposer(
        self,
        reaction(
          () => self.liveKeyView,
          view => {
            self.setSettledKeyView(view)
          },
          {
            delay: VIEWPORT_DEBOUNCE_MS,
            fireImmediately: true,
            equals: sameBounds,
            name: 'GraphKeyView',
          },
        ),
      )
      // The key's frame holds from the moment the view the key keys moves,
      // or the drawing is rebuilt for a moved view, until the key changes
      // with neither, as a setting changes it, or a new layout or pane width
      // comes
      addDisposer(
        self,
        reaction(
          () => ({
            shape: self.keyShape,
            view: self.keyView,
            rebuilt: self.builtViewport?.view,
            // the zoom the exon outlines are measured at, which can add or
            // take away the exon row
            settled: self.settledBuildView?.view.axis,
            layout: self.layoutResult,
            width: self.paneWidth,
            owner: self.viewportOwner,
            spec: self.statedSpec,
          }),
          (now, was) => {
            const moved =
              !sameBounds(now.view, was.view) ||
              now.rebuilt !== was.rebuilt ||
              now.settled !== was.settled
            if (
              now.layout !== was.layout ||
              now.width !== was.width ||
              now.spec !== was.spec ||
              (now.owner === 'fit' && was.owner !== 'fit')
            ) {
              self.resetKeyFrame()
            }
            self.setKeyFrameHeld(
              now.owner !== 'fit' &&
                now.layout === was.layout &&
                now.width === was.width &&
                (moved || (now.shape === was.shape && self.keyFrameHeld)),
            )
          },
          { name: 'GraphKeyFrame' },
        ),
      )
      // A cut option or the track's files changed by anything cut again: a
      // setting, the config editor, undo or a session delta. A change of layout mode cuts through
      // relayout.
      addDisposer(
        self,
        reaction(
          () => ({
            mode: self.chosenLayoutMode,
            key: self.cutKey,
            source: self.cutSource,
          }),
          (now, was) => {
            if (now.mode === was.mode && self.cutStale) {
              self.retryLoad()
            }
          },
          {
            equals: (a, b) =>
              a.mode === b.mode && a.key === b.key && a.source === b.source,
            name: 'GraphCutOptions',
          },
        ),
      )
    },
  }))

export type GraphPaneModel = Instance<typeof GraphPane>
