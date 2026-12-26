import { createForceLayoutCache } from '@jbrowse/bandage-core/layout/forceCache'
import { viewportOf } from '@jbrowse/bandage-core/viewport'
import { ElementId } from '@jbrowse/core/util/types/mst'
import { types } from '@jbrowse/mobx-state-tree'
import { RenderLifecycleMixin } from '@jbrowse/render-core/RenderLifecycleMixin'
import { lazy } from 'react'

import {
  GRAPH_SUFFIX,
  SEGMENTS_SUFFIX,
  locationName,
} from '../../locationName.ts'
import { EMPTY_LEDGER } from '../../repeatNames/repeatNames'

import type { SubgraphRegion } from '../../GetSubgraph'
import type { WalkCut } from '../../GfaTabixAdapter/walkCut.ts'
import type { AbridgedCut } from '../../hollowWalks'
import type { NamedHaplotype } from '../../repeatNames/sourceNames'
import type { PinnedLeader } from '../bubbleLeader'
import type { TrackGene } from '../genes/geneFeatures'
import type { RepeatArray } from '../repeats/repeatFeatures'
import type { PaneLayout } from '../tubeMapPanels'
import type { SampleRow } from '../walkRowGroups'
import type { MorphEntering } from './morph'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { GeneModel } from '@jbrowse/bandage-core/genes/genePins'
import type { SiteGeneRead } from '@jbrowse/bandage-core/genes/siteGenes'
import type { TransformStep } from '@jbrowse/bandage-core/grammar/spec'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { Bounds } from '@jbrowse/bandage-core/pipeline'
import type { RenderBatch } from '@jbrowse/bandage-core/renderer/types'
import type { ThreadEvent } from '@jbrowse/bandage-core/threadFold'
import type { TubeMapMismatch } from '@jbrowse/bandage-core/tubeMap/mismatches'
import type { Graph, PathOrigin } from '@jbrowse/bandage-core/types'
import type { AxisScale } from '@jbrowse/bandage-core/util/geometry'
import type { Feature } from '@jbrowse/core/util'
import type { FileLocation } from '@jbrowse/core/util/types'

// Ceiling on the pane, and what it falls back to before there is a layout to
// size against. A roughly square drawing (FMMM) hits this and keeps the
// scrollable pane it has always had.
export const MAX_CANVAS_HEIGHT = 600
// Floor, so a window holding only backbone — one row, no height at all — still
// leaves room to hover a node and read its tooltip.
export const MIN_CANVAS_HEIGHT = 160
// The pane's background, as the renderer clears to it and as CSS. It stays
// white under a dark theme, because Bandage's deletion edges, the deletion
// labels and the gene ink are near-black.
export const PAPER: [number, number, number, number] = [1, 1, 1, 1]
export const PAPER_CSS = 'rgb(255, 255, 255)'
export const PANE_RULE_CSS = '#b3b3b3'
// The thinnest a fit draws a tube map's tubes
export const MIN_FIT_TUBE_PX = 5

export const TUBE_MAP_MODES = new Set<string>(['tubemap', 'tubemapref'])

// the tube the pointer is on, by track id, and the mismatch mark under it
// a hovered mark's name and what its tooltip says of it
export interface HoverReadout {
  label: string
  readout: string
}

export interface HoveredTube {
  track: number
  mismatch?: TubeMapMismatch
}

export const ChooseSamplesDialog = lazy(
  () => import('../components/ChooseSamplesDialog'),
)
export const ChooseWalksDialog = lazy(
  () => import('../components/ChooseWalksDialog'),
)
export const HighlightColorDialog = lazy(
  () => import('../components/HighlightColorDialog'),
)

// Past this many walks the Haplotypes menu lists only the lifted ones and offers a
// searchable picker
export const WALK_MENU_ITEMS = 12

// The sizes a tube map folds variants under. MICB's 22 kb cut draws 475
// columns whole, 34 under 3 bp and one under 50, where only its structural
// variants would stand: human windows are mostly SNPs. Auto folds the fewest
// that leave each column room in the pane (core's autoTubeMapFold).
export const TUBE_MAP_FOLDS: { bp: number | 'auto'; label: string }[] = [
  { bp: 'auto', label: 'Auto' },
  { bp: 0, label: 'None' },
  { bp: 3, label: 'Under 3 bp' },
  { bp: 10, label: 'Under 10 bp' },
  { bp: 50, label: 'Under 50 bp, leaving structural variants' },
  { bp: 1000, label: 'Under 1 kb' },
]

// The rGFA index prefix an adapter config names, from any spelling the config
// schema accepts: the `uri` shorthand, or an explicit segments location or
// format 2 graph location.
export function bubblePrefix(adapterConfig: Record<string, unknown>) {
  if (typeof adapterConfig.uri === 'string') {
    return adapterConfig.uri
  }
  for (const [slot, suffix] of [
    ['segmentsLocation', SEGMENTS_SUFFIX],
    ['graphLocation', GRAPH_SUFFIX],
  ] as const) {
    const uri = (adapterConfig[slot] as { uri?: string } | undefined)?.uri
    if (typeof uri === 'string' && uri.endsWith(suffix)) {
      return uri.slice(0, -suffix.length)
    }
  }
  return undefined
}
export const HOVER_BRIGHTEN = 1.15
export const SELECT_BRIGHTEN = 1.6
export const VIEWPORT_DEBOUNCE_MS = 150
export const VIEWPORT_PANES_BUILT = 1
// How many walk rows read their haplotype's genes, the first rows down
export const WALK_GENE_ROWS = 40
// How many off-reference contigs read their haplotype's genes
export const OWN_GENE_CONTIGS = 40
// How many sites off the reference are named for the genes on them, the most
// carried first, and from how many of its carriers' annotations each: five, so
// one with a gene missing is outvoted, and names that differ from haplotype to
// haplotype, as where GRCh38 lacks the gene, are seen to
export const SITE_GENE_SITES = 10
export const SITE_GENE_CARRIERS = 5

// the tubes' stat and sort a Routes pick writes
export const TUBE_ROUTES: {
  label: string
  tubes: { stat?: 'route'; sort?: 'route' }
}[] = [
  { label: 'A tube per haplotype', tubes: {} },
  { label: 'A tube per haplotype, grouped by route', tubes: { sort: 'route' } },
  { label: 'A tube per route', tubes: { stat: 'route' } },
]

export const EMPTY_BATCH: RenderBatch = {
  nodeStrokes: [],
  nodeStrokeRuns: new Map(),
  arrows: [],
  arrowRuns: new Map(),
  edgeCurves: [],
  edgeCurveRuns: new Map(),
}

// MobX tracks every observable read while a computed or autorun runs, so
// passing values here registers them as dependencies without otherwise using
// them.
export function dependOn(..._values: unknown[]) {}

// Hard size cap for the single-mode graph view. Past it the view declines with a
// "zoom in" message rather than switching to a degraded rendering mode — one mode
// only, since the large-region case is a linear synteny view, not a graph.
//
// This bounds the *fetch*, and it is the only cap that can be applied before one
// happens. It is a poor proxy for cost, because cost tracks node count, so the
// number is chosen against the density of the graphs it can actually guard: a
// region is fetched through `getSubgraph`, and the rGFA cut is what this number
// was chosen against (the GBZ cut is base-level and has its own `nodeLimit`,
// which trips long before 5 Mb). Both measured rGFAs are sparse, and at 5 Mb
// both land at or under the ~2k nodes that redraw in under 10 ms (see agent-docs/reference/GRAPH_SCALE_AND_LOD.md):
//
//   HPRC MC GRCh38   ~7,000 bp/segment   whole 4.9 Mb MHC   1,173 nodes
//   ecoli minigraph   3,078 bp/segment   whole 4.6 Mb genome 2,415 nodes
//
// Fetch cost does not scale with the window either: against the hosted HPRC
// index a 4.9 Mb links query and a 100 kb one both cost ~1.3 s, being dominated
// by HTTP setup. FMMM is the slowest consumer at this size and stays tolerable,
// ~0.1-3 s for ~1k nodes depending on layout quality (bandage-layout-js), and it
// runs off the main thread.
//
// A dense graph is what this cannot protect against, because bp per node varies
// by orders of magnitude between graph types — a base-level pggb graph runs ~17
// bp/node, where 5 Mb would be hundreds of thousands. Such a graph has no region
// query to reach this check with today, and the node budget below is the cap that
// catches it if one ever does.
export const MAX_GRAPH_REGION_BP = 5_000_000

// The cap in a message, in the unit that reads: `5 Mb`, not `5000 kb`.
export function formatSpanBp(bp: number) {
  return bp >= 1_000_000
    ? `${+(bp / 1_000_000).toFixed(1)} Mb`
    : bp >= 1000
      ? `${Math.round(bp / 1000)} kb`
      : `${bp} bp`
}

// What the view will actually draw, checked once the graph is parsed and so
// applying to a whole-file import as much as to a subgraph fetch. Measured on
// bubble-chain graphs: ~1-2k nodes redraws in under 10 ms, 10k takes ~43 ms of
// geometry and ~125k canvas draw calls per frame (single-digit fps while
// panning), and 100k needs 632 ms and 75 MB of vertex buffers. So this is set
// where the tab stops being usable rather than where it stops being smooth, and
// it is a view prop rather than a constant so a session can raise it — the same
// escape hatch strangepg gives with `-T N`.
export const DEFAULT_MAX_GRAPH_NODES = 20_000

// the last segment of a file's path, its query dropped, or a blob's own name
export function fileName(location: FileLocation) {
  return locationName(location).split(/[\\/]/).at(-1) ?? ''
}

type ViewportOwner = 'fit' | 'user' | 'host'

// The zoom and the window a drawing is built for
export interface BuildView {
  axis: AxisScale
  bounds: Bounds
}

export const sameBounds = (a: Bounds, b: Bounds) =>
  a.minX === b.minX &&
  a.maxX === b.maxX &&
  a.minY === b.minY &&
  a.maxY === b.maxY

export const sameAxis = (a: AxisScale, b: AxisScale) =>
  a.scaleX === b.scaleX && a.scaleY === b.scaleY && a.pixelRows === b.pixelRows

// One upload's record of the view its batch was built for
interface BuiltViewport {
  view: BuildView
}

export function geometryPainted(model: {
  buildView: BuildView
  buildViewSettled: boolean
  builtViewport?: BuiltViewport
  paintedViewport?: BuiltViewport
}) {
  return (
    model.builtViewport !== undefined &&
    model.paintedViewport === model.builtViewport &&
    model.builtViewport.view === model.buildView &&
    model.buildViewSettled
  )
}

// What the pane shows, in layout units: what each panel shows while faceted
export function paneViewportOf(model: {
  translateX: number
  translateY: number
  axisScale: AxisScale
  viewBox: { width: number; height: number }
}): Bounds {
  const { width, height } = model.viewBox
  return viewportOf(model, model.axisScale, width, height)
}

// Force layouts already computed for a graph, keyed by the view props the
// engine reads. Every layout mode is local and costs a millisecond except this
// one, which is seconds: measured on the committed engine, a 1,201-node bubble
// chain is 0.6 s proportional, 4.3 s at 'Wide bubbles' and 3.4 s at the highest
// quality.
//
// Worth keeping because a session revisits the same layout. The two drawings
// answer different questions and the README's own figure is one subgraph in
// both, so Anchored <-> Force is a round trip a reader makes repeatedly — and
// picking a reference path calls `recomputeLayout` whether or not the current
// mode reads it, which in force mode was a multi-second re-run of an identical
// layout.
// Both are hits. The cache itself is core's, which panbandage keeps too.
export const forceLayouts = createForceLayoutCache()

export const paneBase = types
  .compose(
    'GraphPane',
    RenderLifecycleMixin(),
    types.model({
      /**
       * #property
       * the view's or display's own id, which the details of a length-only
       * stretch find it by, in a restored session too
       */
      id: ElementId,
      /**
       * #property
       * whether the toolbar spells out `fetch 12371ms · layout 4ms · geom
       * 9ms`. Off by default because it was in the toolbar of every published
       * graph figure, where a machine's fetch time is noise a reader has to
       * skip past. The numbers themselves are always on the element as
       * `data-*` attributes, which is what browser tests assert against
       */
      showPerf: types.optional(types.boolean, false),
      /**
       * #property
       * the zoom, layout units to px
       */
      scale: types.optional(types.number, 1),
      /**
       * #property
       * the pan across, in px
       */
      translateX: types.optional(types.number, 0),
      /**
       * #property
       * the pan down, in px
       */
      translateY: types.optional(types.number, 0),
      /**
       * #property
       * the linear view a graph of its own is paired with for the hover sync
       */
      connectedViewId: types.maybe(types.string),
      /**
       * #property
       * a walk file's byte budget the user raised past the adapter's, to
       * draw a window over it
       */
      forcedByteBudget: types.maybe(types.number),
      /**
       * #property
       * the transform a layout drawing nodes had when a tube map replaced it,
       * given back when one comes back
       */
      nodeLayoutTransform: types.maybe(
        types.frozen<readonly TransformStep[]>(),
      ),
      /**
       * #property
       * genes kept named at every zoom, as the selected feature is: a page
       * that opens the graph for a gene asked for by name lists it here, so
       * zooming out never gives its name to a longer gene
       */
      keptGeneNames: types.optional(types.frozen<readonly string[]>(), []),
      /**
       * #property
       * bubbles whose leader line and linear-view outline are drawn from the
       * start, as a hovered bubble's are: a page that opens the graph on a
       * variant names its reference span here, so a link or a screenshot
       * shows the line with no pointer on it. `node` picks one bubble where
       * several lie in the span; `label` is written at both ends; `line:
       * false` draws no line, only the name under the bubble and the outline;
       * `outline: false` draws no outline on the linear views
       */
      pinnedLeaders: types.optional(
        types.frozen<readonly PinnedLeader[]>(),
        [],
      ),
    }),
  )
  .volatile(() => ({
    graph: undefined as Graph | undefined,
    // a walk-rows cut's tables and runs, which draw the rows in place of the
    // graph's walks
    walkCut: undefined as WalkCut | undefined,
    // what a walk file's cut left hollow, and which of the walks asked for
    // by name it missed
    abridged: undefined as AbridgedCut | undefined,
    // the graph the layout on screen was computed for
    laidOutGraph: undefined as Graph | undefined,
    // what that graph's cut left hollow
    laidOutAbridged: undefined as AbridgedCut | undefined,
    // the haplotype a Load is reading in full, until its cut lands
    loadingInFull: undefined as string | undefined,
    // the walks the view itself draws the nodes of, which a cut reads in full
    // beside those the spec states: never written to the spec
    walksWanted: [] as readonly string[],
    // the reference window the graph on screen was cut for, set with it
    graphRegion: undefined as SubgraphRegion | undefined,
    // the haplotypes the graph on screen was cut for, set with it
    graphHaplotypes: undefined as readonly string[] | undefined,
    cutKeyOnRecord: undefined as string | undefined,
    cutSourceOnRecord: undefined as string | undefined,
    haplotypeNames: undefined as string[] | undefined,
    // The walk the track's graph lies on for the region's assembly, which
    // the track's config declares; x starts along it unless the user chose
    // another. Undefined for an rGFA, whose backbone is fixed, and for a
    // graph with no region.
    loadedReferencePath: undefined as string | undefined,
    layoutResult: undefined as PaneLayout | undefined,
    // the mode that drew layoutResult: force where the chosen one could not
    drawnLayoutMode: undefined as LayoutModeValue | undefined,
    // what the legends in the pane's corner measure, so no label
    // is placed under them
    legendSize: { width: 0, height: 0 },
    // under legend.placement 'corner', what the controls left at the top
    // right measure, the key itself being in legendSize
    keyControlsSize: { width: 0, height: 0 },
    // how tall the key of the whole drawing measures, in view or not
    fullKeyHeight: 0,
    // and the tallest that has been since the layout, width or spec changed
    fullKeyFrame: 0,
    // the facet key line's measured height, rows and all, once it wraps
    facetKeyHeight: 0,
    // The key's size the pane is framed by: its height floors the pane and
    // its width is the column the fit leaves it. It follows the key a layout
    // or a setting leaves, and is held while a pan or zoom changes what the
    // key lists (keyFrameHeld), so the pane never moves with the view.
    keyFrame: undefined as { width: number; height: number } | undefined,
    keyFrameHeld: false,
    // How a host that measures its key says what the key draws, and what it
    // drew when last measured. Its size sets the pane's height and the fit,
    // so the labels wait for the two to agree.
    keyShapeOf: undefined as (() => string) | undefined,
    measuredKeyShape: undefined as string | undefined,
    // the floor a host whose height follows its key last answered, so the
    // labels wait for a height it is about to grow to
    answeredKeyFloor: undefined as number | undefined,
    // the feature reads over the cut not yet landed, whose genes, repeats
    // and bubbles the labels wait for
    featureReadsInFlight: 0,
    // whether the cut's labels still wait for those reads, which they do only
    // until first placed
    labelsAwaitReads: true,
    // The bubble index rows over the cut window, when the source track has
    // one beside its segments. Undefined for a graph with no index, whose
    // bubbles are `derivedBubbles` instead.
    indexBubbles: undefined as MinigraphBubble[] | undefined,
    // the size under which the graph on screen has variants folded into the
    // reference, by this cut or by the tier it was cut from
    foldedBelowBp: undefined as number | undefined,
    // whether the graph on screen was cut from a track's coarse tier, which
    // gfa-to-tabix folded when it built it and keeps no record of, so the key
    // counts nothing of what is hidden there
    coarseTierCut: false,
    // why the graph on screen, which has walks, was not folded to the zoom
    // it was cut at, and what a fold to threads kept, for the hover
    // (core's foldedCut)
    foldRefusal: undefined as string | undefined,
    threadEvents: undefined as ThreadEvent[] | undefined,
    // the graph the one on screen was thread-folded from, and the fold the cut
    // was asked for, so a change of layout or reference can fold it again
    unfoldedGraph: undefined as Graph | undefined,
    // the graph on screen before the transform's merge and unstrand steps,
    // which a tube map does not take from a layout drawing nodes
    cutGraph: undefined as Graph | undefined,
    // the walks a fold of runs was made of, which has no unfolded graph
    cutWalks: undefined as PathOrigin[] | undefined,
    cutFoldBelowBp: 0,
    // the gene track's features over the cut window, read once per cut
    geneTrackFeatures: undefined as Feature[] | undefined,
    // each walk row's genes, read from its haplotype's own assembly, by walk
    // name
    walkGeneFeatures: undefined as Map<string, GeneModel[]> | undefined,
    // each loaded haplotype's genes on its own nodes off the reference, under
    // those nodes' stable names (ownGeneReads)
    ownGeneFeatures: undefined as TrackGene[] | undefined,
    // the genes of some of each site's carriers over their own sequence there,
    // by the site's node (siteGeneReads)
    siteGeneFeatures: undefined as
      | ReadonlyMap<string, readonly SiteGeneRead<TrackGene>[]>
      | undefined,
    // the source track's samples TSV, which walk rows group by
    walkRowSampleTable: undefined as SampleRow[] | undefined,
    // the tandem repeat arrays over the cut window, from the repeat track
    repeatArrays: undefined as RepeatArray[] | undefined,
    // the haplotypes the source track's adapter names, for the adapter
    // config they were asked of; undefined where it names none
    namedHaplotypes: undefined as
      | {
          adapter: string
          haplotypes: Readonly<Record<string, NamedHaplotype>> | undefined
        }
      | undefined,
    // what this pane has read of repeat names, by read, kept across cuts
    repeatNameLedger: EMPTY_LEDGER,
    // whether a repeat names request is under way
    repeatNamesAsking: false,
    // the layout mode the drawing was last laid out for, so a change from the
    // menu is not laid out a second time by the reaction that catches the rest
    handledLayoutMode: undefined as LayoutModeValue | undefined,
    // The bubbles opened in place, outermost first, each inside the one before
    // it. The drawing keeps the innermost in colour and greys the rest.
    openBubbles: [] as MinigraphBubble[],

    error: undefined as unknown,
    isLoading: false,
    loadCanceled: false,
    statusMessage: '',
    hoveredNode: null as string | null,
    // where on the pane the pointer hovered it, when the canvas set it
    hoveredAt: null as { x: number; y: number } | null,
    hoveredTube: null as HoveredTube | null,
    // the tube map panel the pointer is over, while the map is split
    hoveredPanel: null as number | null,
    // the walks of the per-sample lane row the linear view's pointer is on
    hoveredRowWalks: [] as string[],
    // the gene name the pointer is on, as its tooltip reads
    hoveredChip: undefined as HoverReadout | undefined,
    // the bubble whose label the pointer is on
    hoveredBubble: null as MinigraphBubble | null,
    // whether the pointer is over this pane, whose own hit test then says
    // what it is on
    pointerInPane: false,
    // the strip point the pointer is over, which lights its node above
    stripHover: null as { row: string; offset: number } | null,
    // the walk row the pointer is on, by walk name
    hoveredWalkRow: null as string | null,
    hoveredEdge: null as number | null,
    selectedNode: null as string | null,
    // The build window last settled, and the layout it was settled on (see
    // buildView)
    settledBuildView: undefined as
      | { view: BuildView; layout: PaneLayout | undefined }
      | undefined,
    // Bumped when the layout's positions are mutated IN PLACE, which only a
    // node drag does. Separate from the build window because that one also
    // moves on pan and zoom, and the things keyed off this — the two hit
    // indexes and the label placement's per-layout caches — do not depend on
    // the transform at all. Rebuilding a 12k-edge hit index because the user
    // panned cost ~14 ms of the first mousemove after every gesture.
    positionsVersion: 0,
    // what a morph under way is fading in
    morphEntering: undefined as MorphEntering | undefined,
    // The batch the canvas holds, which the hover layer lights over it
    drawnBatch: EMPTY_BATCH,
    // whether a morph is sliding the drawing to a layout just landed
    morphing: false,
    // the batch of the last frame no morph was under way in, which the key
    // reads so it never shows a morph's in-between folds
    settledBatch: EMPTY_BATCH,
    // the layout settledBatch was built for
    settledLayout: undefined as PaneLayout | undefined,
    // The view the current batch was built for
    builtViewport: undefined as BuiltViewport | undefined,
    // The builtViewport whose batch is on the canvas
    paintedViewport: undefined as BuiltViewport | undefined,
    draggingNode: null as string | null,
    // Dragging the background rather than a node. Lives here beside
    // draggingNode instead of in a component ref+state pair, so the two
    // mutually exclusive drag modes are one piece of state read from one place.
    isPanning: false,
    // Who places the view. 'fit' refits it to every new layout, 'user' leaves
    // it where a gesture or a restored session put it, and 'host' takes x
    // from the linear view the pane sits in. Not derived from
    // `isDefaultViewport`, which zoomToFit itself invalidates on its first
    // run — that made the fit fire once against not-yet-measured dimensions
    // and then never re-fit.
    viewportOwner: 'fit' as ViewportOwner,
    // Performance instrumentation, surfaced in GraphStats for browser tests
    // to assert against budgets. `fetchMs` is the GetSubgraph RPC round-trip,
    // `layoutMs` the last layout's compute time in any mode (near zero on a
    // cache hit), `geometryMs` the main-thread buildGeometry pass and
    // `geometryStrokeCount` the node strokes it produced.
    lastFetchMs: undefined as number | undefined,
    // how many of the cut's reads the tube map was handed, of how many
    readsShown: undefined as { shown: number; total: number } | undefined,
    lastLayoutMs: undefined as number | undefined,
    lastGeometryMs: undefined as number | undefined,
    lastGeometryStrokeCount: undefined as number | undefined,
  }))
