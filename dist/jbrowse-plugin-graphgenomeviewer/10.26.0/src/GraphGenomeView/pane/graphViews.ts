import { isBackbone } from '@jbrowse/bandage-core/anchoredNodes'
import { bubbleHalos } from '@jbrowse/bandage-core/bubbles/bubbleHalos'
import { bubbleSegmentIds } from '@jbrowse/bandage-core/bubbles/bubbleLabel'
import { bubbleKey, sameBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import { bubbleSubgraph } from '@jbrowse/bandage-core/bubbles/popBubble'
import { graphBubbles } from '@jbrowse/bandage-core/bubbles/superbubbles'
import { resolveColorScheme } from '@jbrowse/bandage-core/colorSchemes'
import {
  deletionDrawing,
  deletionEdges,
} from '@jbrowse/bandage-core/deletionEdges'
import { facetSettingOf } from '@jbrowse/bandage-core/facetGrid'
import { exonStretches } from '@jbrowse/bandage-core/genes/exonOutline'
import { genePins } from '@jbrowse/bandage-core/genes/genePins'
import { labelledNodeLengths } from '@jbrowse/bandage-core/graphLabels'
import { walkNamesRow } from '@jbrowse/bandage-core/layout/rowInks'
import {
  sharedRowOrder,
  walkRowBlocks,
  walkRowLinks,
} from '@jbrowse/bandage-core/layout/walkRowLinks'
import {
  walkRowRuns,
  walkRowsOf,
} from '@jbrowse/bandage-core/layout/walkRowRuns'
import {
  filterSamples,
  rowHaplotype,
  walkRows,
} from '@jbrowse/bandage-core/layout/walkRows'
import {
  layoutModeByValue,
  modeUsesLayoutEngine,
} from '@jbrowse/bandage-core/layoutModes'
import { NO_FOLD, nodesNotDrawn } from '@jbrowse/bandage-core/levelOfDetail'
import { drawnNodeWidth, nodeInk } from '@jbrowse/bandage-core/nodeWidths'
import { assemblyByPanSNPrefix } from '@jbrowse/bandage-core/pansn'
import { pathOrigin } from '@jbrowse/bandage-core/pathAnchoring'
import {
  pathColorsLegible,
  pathLegend,
  walkLabelsOf,
} from '@jbrowse/bandage-core/pathColors'
import {
  backboneAssembly,
  featuresOnBackbone,
  graphBackbone,
  referenceLabel,
} from '@jbrowse/bandage-core/reference'
import {
  buildNeighbors,
  statedReferenceSpan,
} from '@jbrowse/bandage-core/referenceSpan'
import {
  LIFT_BACKDROP_CSS,
  computeReferenceRamp,
} from '@jbrowse/bandage-core/renderer/GeometryBuilder'
import { siteEncodingOf } from '@jbrowse/bandage-core/siteEncoding'
import { threadLayers } from '@jbrowse/bandage-core/threadFold'
import { tubeMapNodeColors } from '@jbrowse/bandage-core/tubeMap/nodeColors'
import { axisScaleOf } from '@jbrowse/bandage-core/viewport'
import { facetLifts, walkLift } from '@jbrowse/bandage-core/walkHighlight'
import SerializableFilterChain from '@jbrowse/core/pluggableElementTypes/renderers/util/serializableFilterChain'
import {
  getContainingTrack,
  getContainingView,
  getEnv,
  getSession,
} from '@jbrowse/core/util'
import { getTrackName } from '@jbrowse/core/util/tracks'
import { computed } from 'mobx'

import { TUBE_MAP_MODES, dependOn, paneBase } from './paneBase'
import {
  BANDAGE_NODE_SIZE,
  DEFAULT_GRAPH_DRAWING,
  THREAD_NODE_SIZE,
} from '../../graphDrawing'
import { trackAdapterSnapshot } from '../../graphTrackConfig'
import {
  canonicalAssemblyName,
  trackAssemblies,
} from '../../launchFromGraph/launchFromGraph'
import { DEFAULT_LINE_ENDS } from '../../lineEnds'
import { DEFAULT_LINKS_DRAWN } from '../../linksDrawn'
import { locationIsSet } from '../../locationName.ts'
import { trackAdapterConfig } from '../../panSNAliases/trackAdapterConfig'
import { DEFAULT_SITES, bandOf } from '../../sitesDrawn'
import { sheetColorOf } from '../../synteny/sheetColors.ts'
import {
  GENE_ADAPTER_TYPES,
  annotationNoun,
  geneModelsFrom,
  laneFilters,
  pickGeneTrack,
} from '../genes/geneFeatures'
import { layersOf } from '../graphLayers'
import { isLinearHost } from '../host'
import { DEFAULT_KEY_PLACEMENT } from '../keyPlacement'
import { domainOfColor, schemeOfColor } from '../nodeColor'
import { nodeSizeOf, sizeUnstated } from '../nodeSize'
import {
  REPEAT_ADAPTER_TYPES,
  pickRepeatTrack,
} from '../repeats/repeatFeatures'
import { withCalls } from '../repeats/walkCalls'
import {
  TINTED_TUBES,
  columnKeyOf,
  roleTubeColors,
  valueTubeColors,
  valueTubePalette,
} from '../tubeMapPanels'
import {
  NO_NODES,
  genesInWindow,
  lengthsInWindow,
  nodesOutsideWindow,
  ownPinsInWindow,
} from '../viewWindow'
import {
  groupByOf,
  groupWalkRows,
  metadataColumns,
  sectionIndexOf,
} from '../walkRowGroups'

import type { ScreenTransform } from './keepInView'
import type { WalkCut } from '../../GfaTabixAdapter/walkCut.ts'
import type { GraphDrawing } from '../../graphDrawing'
import type { LinksDrawn } from '../../linksDrawn'
import type { Band } from '../../sitesDrawn'
import type { GraphLayers } from '../graphLayers'
import type { HoverHighlight } from '../hoverHighlight'
import type { KeyPlacement } from '../keyPlacement'
import type { GraphEncoding } from '../nodeColor'
import type { NodeSize } from '../nodeSize'
import type { TubeMapPanelSplit } from '../tubeMapPanels'
import type { ViewWindow } from '../viewWindow'
import type { WalkRowGroupBy } from '../walkRowGroups'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type {
  ColorScheme,
  ResolvedColorScheme,
} from '@jbrowse/bandage-core/colorSchemes'
import type { EdgeWidth } from '@jbrowse/bandage-core/edgeWidths'
import type { FacetInput, FacetSetting } from '@jbrowse/bandage-core/facetGrid'
import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'
import type { LayoutEngineKind } from '@jbrowse/bandage-core/layoutEngines'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { SmallSites } from '@jbrowse/bandage-core/levelOfDetail'
import type { NodeWidth } from '@jbrowse/bandage-core/nodeWidths'
import type { AssemblyNames } from '@jbrowse/bandage-core/reference'
import type { LineEnds } from '@jbrowse/bandage-core/renderer/looseEnds'
import type { ThreadEvent } from '@jbrowse/bandage-core/threadFold'
import type { Graph, GraphNode, Sites } from '@jbrowse/bandage-core/types'
import type { NodeInk } from '@jbrowse/bandage-core/util/hitDetection'
import type { WalkLayer } from '@jbrowse/bandage-core/walkEncoding'
import type { WalkLift } from '@jbrowse/bandage-core/walkHighlight'
import type { AnyTrackConfig } from '@jbrowse/core/configuration'
import type { FileLocation } from '@jbrowse/core/util/types'

// The rows again from the cut's tables: for a repeat pick, by the repeat's
// own array, or with each row's visits, which ribbons need and the worker's
// runs leave out
function walkRowsFromCut(
  cut: WalkCut,
  region: { start: number; end: number },
  unit?: number,
  visits?: boolean,
) {
  const runs = walkRowRuns(cut, region, { visits })
  return runs ? walkRowsOf(runs, unit) : undefined
}

const NO_PINS: GenePin[] = []

function samePin(a: GenePin, b: GenePin) {
  return (
    a.gene.name === b.gene.name &&
    a.gene.refName === b.gene.refName &&
    a.gene.start === b.gene.start &&
    a.gene.end === b.gene.end &&
    a.exons === b.exons &&
    a.at.x === b.at.x &&
    a.at.y === b.at.y &&
    a.covered === b.covered &&
    a.onReference === b.onReference &&
    a.walks === b.walks &&
    a.nodeIds.size === b.nodeIds.size &&
    [...a.nodeIds].every(id => b.nodeIds.has(id))
  )
}

function samePins(a: GenePin[], b: GenePin[]) {
  return (
    a.length === b.length &&
    a.every((pin, i) => {
      const other = b[i]
      return other !== undefined && samePin(pin, other)
    })
  )
}

function sameKeys(
  a: ReadonlySet<string> | ReadonlyMap<string, unknown>,
  b: ReadonlySet<string> | ReadonlyMap<string, unknown>,
) {
  return a.size === b.size && [...a.keys()].every(key => b.has(key))
}

// undefined for a pane outside any track or view, as a test makes one
function orUndefined<T>(get: () => T) {
  try {
    return get()
  } catch {
    return undefined
  }
}

function nodeMapOf(graph: Graph) {
  const m = new Map<string, GraphNode>()
  for (const n of graph.nodes) {
    m.set(n.id, n)
  }
  return m
}

// A node's reference interval as the data gives it: its own, an allele's
// between its two flanks, or, on a fold (whose events are given), what every
// carrier of a node off the reference leaves out between leaving and
// rejoining it, out to the far breakpoint of a branch past the window. A node
// with one flank in reach, or a fold's whose carriers differ, has none.
export function spanIn(
  nodeId: string,
  nodeById: Map<string, GraphNode> | undefined,
  neighbors: ReturnType<typeof buildNeighbors> | undefined,
  events: readonly ThreadEvent[] | undefined,
) {
  const node = nodeById?.get(nodeId)
  return events !== undefined && node && !isBackbone(node)
    ? node.replaces
    : nodeById && neighbors
      ? statedReferenceSpan({ nodeId, nodeById, neighbors })
      : undefined
}

// The layout, node color and hover as a host stores them: a view of its own
// as props, a track display in its config
export interface GraphGrammar {
  layoutMode?: LayoutModeValue
  layoutEngine?: LayoutEngineKind
  encoding?: GraphEncoding
  size?: NodeSize
  layers?: GraphLayers
  facet?: FacetInput
  rows?: GraphRows
  hover?: HoverHighlight
  links?: LinksDrawn
  sites?: Sites
  walks?: WalkLayer[]
  lineEnds?: LineEnds
  drawing?: GraphDrawing
}

type TubeColorKind = 'value' | 'tinted' | 'role' | 'path'

// The rows walk rows draw: `kept` names the samples whose walks show, by the
// name before the haplotype number, or one haplotype as `sample#haplotype`;
// `'lifted'` keeps the haplotypes of the lifted walks, as they change; unset
// shows every walk the cut holds.
// `order: 'shared'` stacks each row under the one it shares the most sequence
// with, so ribbons stay short and shared blocks line up.
export interface GraphRows {
  kept?: string[] | 'lifted'
  order?: 'shared'
}

export const withGraphViews = paneBase
  .views(self => ({
    // the session's config for a track, by id
    sessionTrack(trackId: string): AnyTrackConfig | undefined {
      return getSession(self).tracks.find(t => t.trackId === trackId)
    },
    get grammar(): GraphGrammar {
      return {}
    },
    get keyPlacement(): KeyPlacement {
      return DEFAULT_KEY_PLACEMENT
    },
    // The bp the linear view shows, while the drawing follows its window and
    // draws only the view (`extent: 'view'`)
    get viewWindow(): ViewWindow | undefined {
      return undefined
    },
    // a source declared but not yet loaded
    get hasPendingSource() {
      return false
    },
    get canRetryLoad() {
      return false
    },
    // the track the graph is cut from: the one the pane is a display of
    get sourceTrack(): AnyTrackConfig | undefined {
      return orUndefined(() => getContainingTrack(self).configuration)
    },
    get sourceAdapter() {
      const track = this.sourceTrack
      return track ? trackAdapterConfig(self, track) : undefined
    },
    get containingView(): object | undefined {
      return orUndefined(() => getContainingView(self))
    },
  }))
  .views(self => {
    // `grammar` is a new object whenever any setting changes, so what is
    // derived as an object compares by value, or a hover toggle would
    // recompute the reference ramp and regroup the walk rows
    const byValue = <T>(derive: () => T) =>
      computed(derive, {
        equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
      })
    const colorDomain = byValue(() =>
      domainOfColor(self.grammar.encoding?.color),
    )
    const facet = byValue(() => facetSettingOf(self.grammar.facet))
    const groupBy = byValue(() => {
      const g = groupByOf(self.grammar.facet)
      return g && g.field !== 'walk' && g.field !== 'sample' ? g : undefined
    })
    const walkLayers = byValue(() => self.grammar.walks ?? [])
    return {
      // Walks lifted out of the drawing, each a layer with a lane of its own
      // and the rest fading, coloured by the encoding it states or by the
      // default one. See walkEncoding.ts. Empty lifts none.
      get walkLayers() {
        return walkLayers.get()
      },
      get chosenLayoutMode(): LayoutModeValue {
        return self.grammar.layoutMode ?? 'force'
      },
      get chosenLayoutEngine(): LayoutEngineKind {
        return self.grammar.layoutEngine ?? 'fmmm'
      },
      get chosenColorScheme(): ColorScheme {
        return schemeOfColor(self.grammar.encoding?.color)
      },
      // the reference span the reference-position ramp runs over, for a graph
      // with no region of its own to span it
      get statedColorDomain() {
        return colorDomain.get()
      },
      get chosenHover(): HoverHighlight {
        return self.grammar.hover ?? 'nodes'
      },
      get chosenLineEnds(): LineEnds {
        return self.grammar.lineEnds ?? DEFAULT_LINE_ENDS
      },
      get chosenLinks(): LinksDrawn {
        return self.grammar.links ?? DEFAULT_LINKS_DRAWN
      },
      get chosenSites(): Sites {
        return self.grammar.sites ?? DEFAULT_SITES
      },
      // how a collapsed site's band is drawn, ticks included
      get chosenSite() {
        return siteEncodingOf(self.grammar.encoding?.site)
      },
      // the band drawn: plain where node width, as drawn, does not count
      // haplotypes, whichever is stated
      get chosenBand(): Band {
        const width = self.graph
          ? drawnNodeWidth(self.graph, this.nodeWidth)
          : this.nodeWidth
        return width === 'walks' ? bandOf(this.chosenSite) : 'plain'
      },
      get chosenDrawing(): GraphDrawing {
        return self.grammar.drawing ?? DEFAULT_GRAPH_DRAWING
      },
      // the size stated, else Bandage's own where the drawing is Bandage's,
      // and thick threads for a graph with walks the drawing folds to
      // threads, folded at this zoom or not, so a zoom across the fold keeps
      // the thickness
      get markSize() {
        const unstated = sizeUnstated(self.grammar.size)
        return nodeSizeOf(
          unstated && this.chosenDrawing === 'bandage'
            ? BANDAGE_NODE_SIZE
            : unstated &&
                this.chosenDrawing === 'threads' &&
                layoutModeByValue(this.chosenLayoutMode).drawsNodes &&
                self.graph?.paths?.length
              ? THREAD_NODE_SIZE
              : self.grammar.size,
        )
      },
      // Node thickness by depth, Bandage's own device; see NODE_WIDTHS
      get nodeWidth(): NodeWidth {
        return this.markSize.width
      },
      get contigThickness() {
        return this.markSize.px
      },
      // Link thickness by the walks taking it; see EDGE_WIDTHS
      get linkWidth(): EdgeWidth {
        return this.markSize.links
      },
      get layerSet() {
        return layersOf(self.grammar.layers)
      },
      get drawPaths() {
        return this.layerSet.has('paths')
      },
      get showBubbles() {
        return this.layerSet.has('bubbles')
      },
      get showDeletionEdges() {
        return this.layerSet.has('deletions')
      },
      get smallSites(): SmallSites {
        return this.layerSet.has('smallSites') ? 'nodes' : 'hidden'
      },
      get showGenes() {
        return this.layerSet.has('genes')
      },
      get showReferenceStrip() {
        return this.layerSet.has('referenceStrip')
      },
      get walkStrip() {
        return this.layerSet.has('walkStrip')
      },
      get walkRibbons() {
        return this.layerSet.has('walkRibbons')
      },
      // One section per value of a field, as a grammar of graphics splits a
      // plot. A node layout draws a panel per `walk` (each lifted walk alone,
      // on the same layout) or per `sample` (a sample's haplotypes in a row);
      // `sort` orders the panels and `columns` fixes how many go across.
      // See facetPanels and facetCells.
      get facetSetting(): FacetSetting {
        return facet.get()
      },
      // Walk rows stack into a section per value of a sample table column,
      // read from the source track's samplesTsvLocation
      get walkRowGroupBy(): WalkRowGroupBy | undefined {
        return groupBy.get()
      },
      get walkRowSamples() {
        const kept = self.grammar.rows?.kept
        return Array.isArray(kept) ? kept : undefined
      },
      get walkRowsFollowLift() {
        return self.grammar.rows?.kept === 'lifted'
      },
      get walkRowOrder() {
        return self.grammar.rows?.order === 'shared' ? 'shared' : undefined
      },
      get hoverLightsEverything() {
        return this.chosenHover === 'everything'
      },
      // the hovered node, where hovering is to light it
      get litNode() {
        return this.chosenHover === 'off' ? null : self.hoveredNode
      },
    }
  })
  .views(self => ({
    // a restored session attaches its tracks before the linear view measures
    // its width, which the view throws on reading until then
    get paneMeasured() {
      const view = getContainingView(self)
      return !isLinearHost(view) || view.initialized
    },
    get paneWidth(): number {
      return this.paneMeasured ? getContainingView(self).width : 0
    },
    // The graph the drawing's node ids address: a tube map's, which is the
    // window it drew with each merged run one node, the cut otherwise. Hover,
    // details and labels read it, so a box reports its own span and length.
    get drawnGraph() {
      return self.layoutResult?.tubeMap?.graph ?? self.graph
    },
  }))
  .views(self => {
    const outside = computed(
      () => {
        const graph = self.drawnGraph
        const window = self.viewWindow
        return graph && window ? nodesOutsideWindow(graph, window) : NO_NODES
      },
      { equals: sameKeys },
    )
    return {
      // the nodes the drawing leaves out for branching only outside the view
      get outsideView() {
        return outside.get()
      },
    }
  })
  .views(self => ({
    get nodeById() {
      return self.drawnGraph && nodeMapOf(self.drawnGraph)
    },
    // The lengths the label overlay writes, by node id. Held here rather than
    // rebuilt in the component: that render runs on every pan, and the map is
    // a fact about the graph (measured 6.9 ms an allocation on a 30k-node cut).
    get nodeLengths() {
      const graph = self.drawnGraph
      const lengths = labelledNodeLengths(graph, self.layerSet.has('lengths'))
      return graph
        ? lengthsInWindow(lengths, graph, self.outsideView, self.viewWindow)
        : lengths
    },
    get nodeCount() {
      return self.graph?.nodes.length ?? 0
    },
    get edgeCount() {
      return self.graph?.edges.length ?? 0
    },
    // The cut's walks, not the threads a fold made of them
    get pathCount() {
      return (
        (self.unfoldedGraph
          ? self.unfoldedGraph.paths
          : (self.cutWalks ?? self.graph?.paths)
        )?.length ?? 0
      )
    },
    // No hover is changing the legend, so its size is the one to fit the
    // drawing around
    get legendAtRest() {
      return self.hoveredNode === null && self.hoveredRowWalks.length === 0
    },
    get hasGraph() {
      return self.graph !== undefined
    },
    // Only before anything is drawn: past that point a reload is superseded
    // by the next setting change, and stopping one midway would leave a new
    // graph under the previous graph's layout.
    get canCancelLoad() {
      return self.isLoading && !self.layoutResult
    },
    // Whether the chosen layout runs the force engine (FMMM or stress) rather
    // than placing nodes from their coordinates. False before there is a
    // graph.
    //
    // Read by the settings that only the engine looks at: the layout quality
    // and the bubble spread do nothing at all to an anchored drawing, which
    // places a node from its coordinates, and the guide says so in prose
    // precisely because the dialog did not. A control that silently does
    // nothing is worse than one that says it cannot — the same rule the
    // `drawPaths` switch already follows.
    get usesLayoutEngine() {
      return self.graph
        ? modeUsesLayoutEngine(self.chosenLayoutMode, self.graph)
        : false
    },
    // The paths this graph could be anchored on, for the picker. Empty for an
    // rGFA, which has no P/W records and needs none.
    get anchorPaths() {
      return (
        (self.unfoldedGraph
          ? self.unfoldedGraph.anchorPaths
          : (self.cutWalks ?? self.graph?.anchorPaths)) ?? []
      )
    },
    // Every walk the graph carries, named for a picker, whatever the count,
    // and for a graph folded to threads every walk of the cut it was folded
    // from that steps a node here, a pick lighting the threads that hold it
    // (threadLayers); the fold note counts the rest
    get walkChoices() {
      const paths = self.unfoldedGraph
        ? self.unfoldedGraph.paths?.filter(path => path.nodeIds.length > 0)
        : (self.cutWalks ?? self.graph?.paths)
      return paths?.length ? pathLegend(paths) : []
    },
    // Whether the drawing is actually painted per path, which is not the same
    // question as whether the user asked for it: past MAX_PATH_COLORS the
    // colours say nothing and cost a stroke per path per edge. A bare getter
    // returning a resolved value, the same shape and for the same reason as
    // `effectiveColorScheme` — every consumer of a path colour reads this
    // one, so the geometry, the hit index and the key cannot disagree about
    // whether there are any. The switch in the settings dialog reads the raw
    // `drawPaths`, so the user's choice stays visible as the choice it is.
    get effectiveDrawPaths() {
      return self.drawPaths && pathColorsLegible(self.graph?.paths?.length ?? 0)
    },
    // The path x is currently drawn on, which is not necessarily the one
    // `referencePath` asked for: an unmatched name falls back rather than
    // leaving the graph unanchored, and the picker has to show what happened.
    get activeReferencePath() {
      return self.graph?.referencePath
    },
    // An open bubble on the reference spans the ramp, so its own nodes take
    // every hue while the rest is grey. A drawing that follows the linear
    // view's window and draws only the view ramps over the view, so the hues
    // and the key's range describe what it draws. Undefined for a
    // graph with none of these, where the ramp spans the drawn extent
    // (computeReferenceRamp)
    get rampDomain() {
      const open = self.openBubbles.at(-1)
      return open && !open.offReference && open.end > open.start
        ? { start: open.start, end: open.end }
        : (self.statedColorDomain ?? self.viewWindow ?? self.graphRegion)
    },
    // Every node's midpoint on the reference plus the interval the hue ramps
    // over, on the drawn graph, whose ids a folded tube map's boxes carry.
    // Deriving it is a bounded neighbour walk per node (referenceMidpoints):
    // 1.6 ms at 1.5k nodes, 45 ms at 30k. It depends on nothing the
    // transform touches, so a pan or drag frame reuses it, and the nodes and
    // the lanes share it. Read only behind walkRamp's and referenceRamp's
    // gates, so a colouring that ignores it never runs the walk.
    get drawnReferenceRamp() {
      const graph = self.drawnGraph
      return graph ? computeReferenceRamp(graph, this.rampDomain) : undefined
    },
    // the ramp a lane coloured by reference position reads
    get walkRamp() {
      return self.walkLayers.some(layer => layer.color?.field === 'reference')
        ? this.drawnReferenceRamp
        : undefined
    },
    // Whether the chosen layout draws the graph's nodes, which a facet
    // splits and a hovered lane row's walk is lifted over
    get modeDrawsNodes() {
      return layoutModeByValue(self.chosenLayoutMode).drawsNodes
    },
    // Whether a cut with walks folds to threads, as every layout drawing
    // nodes does unless the drawing is Bandage's
    get foldsToThreads() {
      return this.modeDrawsNodes && self.chosenDrawing === 'threads'
    },
    // The walks picked, or while none is, those of the lane row hovered
    get liftedWalkLayers(): WalkLayer[] {
      return self.walkLayers.length > 0 || !this.modeDrawsNodes
        ? self.walkLayers
        : self.hoveredRowWalks.map(walk => ({ walk }))
    },
    // A walk's colour in the source track's samples sheet, as its lane
    // takes it
    get sheetColorOf() {
      const table = self.walkRowSampleTable
      const adapter = self.sourceAdapter
      return table && adapter
        ? sheetColorOf(
            table,
            assemblyByPanSNPrefix({ getConf: slot => adapter[slot] }),
          )
        : undefined
    },
    // The lifted walks, each whose layer states no colour taking its sheet
    // colour
    get coloredWalkLayers(): WalkLayer[] {
      const colorOf = this.sheetColorOf
      return this.liftedWalkLayers.map(layer => {
        const { field, scheme, value } = layer.color ?? {}
        const sheet =
          (field ?? scheme ?? value) === undefined
            ? colorOf?.(layer.walk)
            : undefined
        return sheet === undefined
          ? layer
          : { ...layer, color: { ...layer.color, value: sheet } }
      })
    },
    // The lifted walks the graph on screen carries, or undefined when none
    // is named or it carries none of those that were
    get walkLift() {
      const { graph } = self
      const layers = this.coloredWalkLayers
      return graph &&
        !self.walkCut &&
        layers.length > 0 &&
        !self.layoutResult?.tubeMap
        ? walkLift(graph, threadLayers(graph, layers), this.walkRamp)
        : undefined
    },
    // whether facetPanels draws, from the walks lifted and not their colours,
    // since a reference-position ramp waits on following the window
    get facetsWalks() {
      const { graph } = self
      const lifted =
        graph &&
        self.facetSetting.field !== '' &&
        this.modeDrawsNodes &&
        self.walkLayers.length > 1 &&
        !self.walkCut &&
        !self.layoutResult?.tubeMap
          ? (walkLift(graph, threadLayers(graph, self.walkLayers))?.walks
              .length ?? 0)
          : 0
      return lifted > (graph?.threadFold ? 0 : 1)
    },
    // One panel per lifted walk while the pane is faceted by walk, each a
    // lift of that walk alone, on a layout whose nodes the panels can split.
    // See facetLifts.
    get facetPanels() {
      const { graph } = self
      const lift = this.facetsWalks ? this.walkLift : undefined
      return graph && lift
        ? graph.threadFold
          ? this.coloredWalkLayers.flatMap(layer => {
              const layers = threadLayers(graph, [layer])
              const own = walkLift(graph, layers, this.walkRamp)
              return own ? facetLifts(graph, own, layers, this.walkRamp) : []
            })
          : facetLifts(graph, lift, this.coloredWalkLayers, this.walkRamp)
        : undefined
    },
    // The lifted walks as drawn, each panel's own while faceted
    get drawnWalks() {
      return (
        this.facetPanels?.map(panel => panel.walks[0]!) ??
        this.walkLift?.walks ??
        []
      )
    },
    get walksShadedAlong() {
      const walks = this.drawnWalks
      return (
        walks.length > 0 && walks.every(w => w.encoding.field === 'progress')
      )
    },
    // A tube map draws every walk as a tube of its own
    get liftsWalks() {
      return !TUBE_MAP_MODES.has(self.chosenLayoutMode)
    },
    // The window a lane coloured by reference position spans, by name
    get walkReference() {
      const domain = this.walkLift?.referenceDomain
      return (
        domain && {
          ...domain,
          name: self.graph && referenceLabel(self.graph, self.graphRegion),
        }
      )
    },
    // the names of the lifted walks, whose own genes the labels name
    get liftedWalks() {
      return this.walkLift?.walks.map(walk => walk.name)
    },
    // A label per walk, which the pickers, the keys and a bubble's label all
    // read, so a walk name repeated across records reads the same everywhere
    get walkLabels() {
      return walkLabelsOf(this.walkChoices)
    },
    walkLabel(name: string) {
      return this.walkLabels.get(name) ?? name
    },
    // The scheme the renderer actually paints with, which is the raw prop
    // unless it is 'auto'. A bare getter returns a resolved value (root
    // CLAUDE.md): every consumer of a colour reads this one, and the two
    // dropdowns read `colorScheme` so "Auto" stays visible as the choice it
    // is.
    //
    // 'auto' asks the GRAPH, not the layout. A hue along the reference is
    // meaningful whenever the segments have reference coordinates —
    // `anchoredBy` is exactly that question — and a force-directed drawing of
    // an rGFA is the case that proves it: the layout has no reference axis and
    // the ramp still says where on the reference each node came from, which is
    // the only quantity a linear track beside it can be painted with too.
    //
    // A tube map tells its paths apart by their tubes' hues, so there 'auto'
    // leaves the boxes clear and a node scheme is the user's pick. Beside
    // reads, which take the reds and the blues, the boxes stay clear
    // whatever was picked.
    get effectiveColorScheme(): ResolvedColorScheme {
      return self.layoutResult?.tubeMap &&
        (this.tubeMapReads || self.chosenColorScheme === 'auto')
        ? 'uniform'
        : resolveColorScheme(self.chosenColorScheme, self.graph)
    },
    // Panels lay their walks out without the reads
    get tubeMapReads() {
      const layout = self.layoutResult
      return (
        !layout?.tubeMapPanels &&
        (layout?.tubeMap?.layout.reads.length ?? 0) > 0
      )
    },
    // Why no node scheme is on screen to pick, for every control that
    // offers one: lifted walks colour their own lanes and grey the rest,
    // and reads take a tube map's reds and blues
    get colorSchemeLock() {
      return this.walkLift
        ? {
            value: 'By walk',
            why: 'Each highlighted haplotype colours its own lane: set it under Haplotypes, Color highlighted...',
          }
        : this.tubeMapReads
          ? {
              value: 'By strand',
              why: 'Reads take the reds and blues, so the tube map leaves its nodes clear',
            }
          : undefined
    },
    get nodePositions() {
      return self.layoutResult?.nodePositions
    },
    // Deletions the layout found inside an allele, empty rather than
    // undefined: a layout drawn at sequence scale states none, because there
    // a node's drawn extent already IS its length. `deletions` beside
    // this one is the bare-edge kind, which every layout has.
    get alleleDeletions() {
      return self.layoutResult?.alleleDeletions ?? []
    },
    get deletionRoutes() {
      return self.layoutResult?.deletionRoutes
    },
    get stranded() {
      return self.layoutResult?.stranded
    },
    // Whether the current layout states y in screen px rather than in the same
    // units as x (LayoutResult.pixelRows). Everything that has to put the two
    // axes in one expression reads this through scaleX/scaleY.
    get pixelRows() {
      return self.layoutResult?.pixelRows ?? false
    },
    get zoomPercent() {
      return `${(self.scale * 100).toFixed(1)}%`
    },
    // True while the persisted transform is still the schema default, i.e.
    // neither a restored session nor the user has positioned this view yet,
    // so an incoming layout is free to zoom-to-fit.
    get isDefaultViewport() {
      return self.scale === 1 && self.translateX === 0 && self.translateY === 0
    },
  }))
  .views(self => ({
    // The bubbles the graph itself states, for a graph with no index: a GBZ
    // cut or a pggb file
    get derivedBubbles() {
      return self.graph ? graphBubbles(self.graph) : []
    },
    // The bubbles inside each open one, derived from its segments alone, so a
    // superbubble opens level by level
    get openBubbleInsides() {
      const { graph } = self
      return graph
        ? self.openBubbles.map(open =>
            graphBubbles(
              bubbleSubgraph(graph, bubbleSegmentIds(open)),
              open,
            ).filter(b => !b.covering),
          )
        : []
    },
    get openBubble() {
      return self.openBubbles.at(-1)
    },
    // The open bubble's segments and the links among them, which keep their
    // colour while the rest of the drawing greys: a lift with no walks
    get openBubbleFocus(): WalkLift | undefined {
      const open = this.openBubble
      const { graph } = self
      if (!open || !graph) {
        return undefined
      }
      const names = new Set(bubbleSegmentIds(open))
      const nodeIds = new Set(
        graph.nodes.filter(n => names.has(n.name)).map(n => n.id),
      )
      const edgeIndexes = new Set<number>()
      graph.edges.forEach((e, i) => {
        if (nodeIds.has(e.from) && nodeIds.has(e.to)) {
          edgeIndexes.add(i)
        }
      })
      return { walks: [], nodeIds, edgeIndexes, names: new Set() }
    },
    // What the drawing keeps in colour while the rest greys, on screen and
    // in the SVG export alike
    get drawnHighlight(): WalkLift | undefined {
      return self.walkLift ?? this.openBubbleFocus
    },
    bubbleIsOpen(bubble: MinigraphBubble) {
      return self.openBubbles.some(o => sameBubble(o, bubble))
    },
    // Whether a bubble's halo and name fade: lifted walks fade those none of
    // them enters, and an open bubble those outside it other than the open
    bubbleFaded({
      bubble,
      nodeIds,
    }: {
      bubble: MinigraphBubble
      nodeIds: string[]
    }) {
      const lift = self.walkLift
      const focus = this.openBubbleFocus
      return lift
        ? !nodeIds.some(id => lift.nodeIds.has(id))
        : !!focus &&
            !this.bubbleIsOpen(bubble) &&
            !nodeIds.every(id => focus.nodeIds.has(id))
    },
    nodeFaded(nodeId: string) {
      const highlight = this.drawnHighlight
      return !!highlight && !highlight.nodeIds.has(nodeId)
    },
  }))
  .views(self => ({
    // The bubbles halos draw and labels open: the window's, and those inside
    // each open one. Index rows win where both exist: gfatools measured every
    // allele, the layered order only bounds them.
    get bubbles() {
      const base = self.indexBubbles?.length
        ? self.indexBubbles
        : self.derivedBubbles
      const bubbles = [...base]
      const seen = new Set(base.map(bubbleKey))
      for (const bubble of self.openBubbleInsides.flat()) {
        const key = bubbleKey(bubble)
        if (!seen.has(key)) {
          seen.add(key)
          bubbles.push(bubble)
        }
      }
      return bubbles
    },
    // what the legend says the drawing leaves out, when it was folded: for a
    // graph without walks, here; for one folded to threads, the walks the
    // fold left out, beside the line core's key gives what it folded
    get foldNote() {
      const stepless = self.graph?.threadFold?.stepless ?? 0
      return stepless > 0
        ? `${stepless.toLocaleString()} ${stepless === 1 ? 'walk' : 'walks'} with no steps here not drawn`
        : undefined
    },
    // the stretches the cut a fold was made of did not load, by node name,
    // which a folded node's count of the nodes it holds leaves out
    get notLoadedNames() {
      return new Set(
        (self.unfoldedGraph?.nodes ?? []).flatMap(node =>
          node.placeholder ? [node.name] : [],
        ),
      )
    },
  }))
  .views(self => ({
    // the haplotypes the graph on screen was cut for, where a host says
    get cutHaplotypes(): string[] | undefined {
      return undefined
    },
    get sourceTrackId() {
      return self.sourceTrack?.trackId as string | undefined
    },
    // The session's tracks, each with the assemblies it covers by canonical
    // name, since a track may name one by an alias
    get sessionTracks() {
      const session = getSession(self)
      return session.tracks.map(t => ({
        trackId: t.trackId,
        name: getTrackName(t, session),
        adapterType: trackAdapterSnapshot(t).type as string,
        assemblies: trackAssemblies(session, t),
      }))
    },
  }))
  .views(self => ({
    get assemblyTrackChoices() {
      const region = self.graphRegion
      const assembly =
        region && canonicalAssemblyName(getSession(self), region.assemblyName)
      return assembly
        ? self.sessionTracks.filter(t => t.assemblies.includes(assembly))
        : []
    },
  }))
  .views(self => ({
    get geneTrackChoices() {
      return self.assemblyTrackChoices.filter(t =>
        GENE_ADAPTER_TYPES.has(t.adapterType),
      )
    },
    // The session's feature tracks a repeat annotation could be, for the
    // picker; which one is read is pickRepeatTrack's choice.
    get repeatTrackChoices() {
      return self.assemblyTrackChoices.filter(t =>
        REPEAT_ADAPTER_TYPES.has(t.adapterType),
      )
    },
    // The arrays over the window that state a unit, for the Repeat picker.
    get repeatChoices() {
      return self.repeatArrays ?? []
    },
  }))
  .views(self => ({
    get repeatTrack() {
      return pickRepeatTrack(self.repeatTrackChoices, self.repeatTrackId)
    },
    get geneTrack() {
      return pickGeneTrack(self.geneTrackChoices, self.geneTrackId)
    },
    get walkRowAnnotation() {
      return annotationNoun(this.geneTrack)
    },
    // the Repeat picker's entries, in the toolbar and the menu alike
    get repeatOptions() {
      return [
        { value: '', label: 'Whole window' },
        ...self.repeatChoices.map(({ key, name, unit }) => ({
          value: key,
          label: `${name} · ${unit.toLocaleString()} bp unit`,
        })),
      ]
    },
    get selectedRepeat() {
      return self.repeatChoices.find(r => r.key === self.repeatKey)
    },
    get backbone() {
      return self.graph ? graphBackbone(self.graph) : undefined
    },
    // Each walk sliced to the window, for walk rows and the strip; a repeat
    // pick slices again by its own array
    get cutWalkRows() {
      const cut = self.walkCut
      const runs = cut?.walkRowRuns
      const visits = this.rowVisitsNeeded
      return cut && runs && visits && self.graphRegion
        ? walkRowsFromCut(cut, self.graphRegion, undefined, true)
        : runs
          ? walkRowsOf(runs)
          : self.graph
            ? walkRows(self.graph, self.graphRegion, undefined, { visits })
            : undefined
    },
    // Ribbons, shared blocks and the shared order compare the rows node by
    // node, so the rows carry their visits
    get rowVisitsNeeded() {
      return (
        self.chosenLayoutMode === 'walkrows' &&
        (self.walkRibbons ||
          self.layerSet.has('walkBlocks') ||
          self.walkRowOrder === 'shared')
      )
    },
    // An assembly by each name a backbone may spell it with: the session's
    // name and aliases, and the PanSN prefix the source track maps each of
    // those to.
    assemblySpellings(assemblyName: string): AssemblyNames {
      const { assemblyManager } = getSession(self)
      const assembly = assemblyManager.has(assemblyName)
        ? assemblyManager.get(assemblyName)
        : undefined
      const panSN = (self.sourceAdapter?.assemblyNameToPanSN ?? {}) as Record<
        string,
        string
      >
      const names = [
        assemblyName,
        ...(assembly ? [assembly.name, ...assembly.aliases] : []),
      ]
      return {
        name: assemblyName,
        aliases: [...names, ...names.flatMap(n => panSN[n] ?? [])],
      }
    },
    // Whether x lies along the reference the track's graph came with, not a
    // walk "Draw x along" picked. An rGFA's backbone is fixed.
    get drawsLoadedReference() {
      const graph = self.graph
      return (
        graph?.anchoredBy === 'tags' ||
        (graph?.referencePath !== undefined &&
          graph.referencePath === self.loadedReferencePath)
      )
    },
  }))
  .views(self => ({
    // the assembly the genes were read for
    get geneAssembly() {
      const region = self.graphRegion
      return region ? self.assemblySpellings(region.assemblyName) : undefined
    },
    // the filter of the gene track's lane in the view the pane draws in
    get geneLaneFilter() {
      const view = self.containingView
      if (!view) {
        return undefined
      }
      const filters = laneFilters(view, self.geneTrack?.trackId)
      return filters.length
        ? new SerializableFilterChain({
            filters,
            jexl: getEnv(self).pluginManager.jexl,
          })
        : undefined
    },
    // the genes over the cut that the lane admits
    get geneFeatures() {
      const features = self.geneTrackFeatures
      const lane = this.geneLaneFilter
      return features
        ? geneModelsFrom(lane ? features.filter(f => lane.passes(f)) : features)
        : undefined
    },
    // The genes on the drawn backbone under its own refNames. The track's
    // config puts its reference on the cut's assembly, whatever the walk's
    // name. After "Draw x along" another walk, the backbone takes the genes
    // only where its PanSN prefix names their assembly.
    get genesBindBackbone() {
      const { geneAssembly } = this
      return (
        self.drawsLoadedReference ||
        (geneAssembly !== undefined &&
          backboneAssembly(self.backbone, [geneAssembly]) !== undefined)
      )
    },
    get backboneGenes() {
      const { backbone } = self
      const { geneFeatures } = this
      return backbone && geneFeatures && this.genesBindBackbone
        ? featuresOnBackbone(geneFeatures, backbone)
        : undefined
    },
  }))
  // The nodes the drawing on the canvas folded as too small to draw, and the
  // reference nodes inside the sites it folded, kept while a rebuild folds
  // the same ones, so what reads them is not laid out again for nothing
  .views(self => {
    const fold = computed(
      () => {
        const collapsed = self.drawnBatch.collapsed
        return {
          nodes: collapsed?.nodes ?? NO_FOLD.nodes,
          within: collapsed?.within ?? NO_FOLD.within,
        }
      },
      {
        equals: (a, b) =>
          sameKeys(a.nodes, b.nodes) && sameKeys(a.within, b.within),
      },
    )
    const notDrawn = computed(() => nodesNotDrawn(self.drawnBatch), {
      equals: sameKeys,
    })
    return {
      get folded() {
        return fold.get().nodes
      },
      // the folded nodes and, with walks lifted, the reference nodes inside a
      // folded site that only the lanes crossing it draw
      get notDrawn() {
        return notDrawn.get()
      },
      get foldedWithin() {
        return fold.get().within
      },
    }
  })
  .views(self => ({
    get nodeNeighbors() {
      return self.drawnGraph ? buildNeighbors(self.drawnGraph) : undefined
    },
    // what the drawing on the canvas folded as too small to draw
    get drawnFold() {
      return self.drawnBatch.collapsed
    },
    // how wide each node is drawn, a node inside a run of folded sites as
    // wide as the run's even stroke
    get nodeInk(): NodeInk {
      return nodeInk(
        self.drawnGraph,
        self.nodeById,
        self.contigThickness,
        self.nodeWidth,
        self.drawnGraph?.threadFold ? self.drawnWalks : 0,
        this.drawnFold?.through,
      )
    },
    // Links that skip reference sequence, i.e. the deletions this graph
    // holds. Computed once per graph rather than per geometry rebuild: it is
    // a pass over the edges and the drawing rebuilds on every pan.
    // Walk rows state what each walk skips as its own bar length, so the arcs
    // over the backbone would only say it again, across the bars.
    get allDeletions() {
      return self.graph && this.drawsNodes ? deletionEdges(self.graph) : []
    },
    // One bar per haplotype walk on its own bp axis, each with the allele
    // the picked repeat called for it, before the sample filter. Empty under
    // every other layout.
    get cohortWalkRows() {
      if (self.chosenLayoutMode !== 'walkrows' || !self.graph) {
        return undefined
      }
      const repeat = self.selectedRepeat
      const cut = self.walkCut
      const visits = self.rowVisitsNeeded
      const bars = repeat
        ? cut
          ? walkRowsFromCut(cut, repeat, repeat.unit, visits)
          : walkRows(self.graph, repeat, repeat.unit, { visits })
        : self.cutWalkRows
      if (!bars) {
        return undefined
      }
      const [reference, ...rows] = withCalls(
        [bars.reference, ...bars.rows],
        repeat?.calls,
      )
      return { ...bars, reference: reference!, rows }
    },
    // The samples walk rows can show, by name, and those with a walk its
    // call disagrees with, longest walk first
    get walkRowSampleChoices() {
      const rows = this.cohortWalkRows?.rows ?? []
      return {
        samples: [...new Set(rows.map(r => r.sample))].sort(),
        disagreeing: [
          ...new Set(
            rows.filter(r => r.call?.agrees === false).map(r => r.sample),
          ),
        ],
      }
    },
    // The source track's samples TSV, where its adapter names one
    get walkRowSamplesTsv(): FileLocation | undefined {
      const location = self.sourceAdapter?.samplesTsvLocation as
        FileLocation | undefined
      return location && locationIsSet(location) ? location : undefined
    },
    // The sample table's columns walk rows can group by
    get walkRowGroupFields() {
      return metadataColumns(self.walkRowSampleTable)
    },
    // The column colouring a tube map's tubes, once the table is read: each
    // walk's value, and a hue per value across every walk of the cut, so
    // the panels and the key agree
    get tubeMapColoring() {
      const field = self.tubeMapColorBy
      const table = self.walkRowSampleTable
      if (!field || !table || !this.walkRowGroupFields.includes(field)) {
        return undefined
      }
      const valueOf = columnKeyOf(field, table)
      const walks = (self.graph?.paths ?? [])
        .map(p => pathOrigin(p.name).name)
        .filter(w => w !== self.graph?.referencePath)
      return {
        field,
        valueOf,
        palette: valueTubePalette(walks.map(valueOf)),
        unvalued: walks.some(w => valueOf(w) === ''),
      }
    },
    // The grouping by a sample table column, once the table is read and
    // has that column
    get tableGroupBy() {
      const groupBy = self.walkRowGroupBy
      const table = self.walkRowSampleTable
      return groupBy && table && this.walkRowGroupFields.includes(groupBy.field)
        ? { groupBy, table }
        : undefined
    },
    // How a tube map splits into panels: by sample or walk, or by a sample
    // table column
    get tubeMapPanelSplit(): TubeMapPanelSplit | undefined {
      const { field, sort } = self.facetSetting
      const grouped = this.tableGroupBy
      return field !== ''
        ? { by: field, sort }
        : grouped
          ? { by: 'column', ...grouped.groupBy, table: grouped.table }
          : undefined
    },
    // The haplotypes of the cut's rows the lifted walks are, as the sample
    // filter names them
    get liftedRowHaplotypes() {
      const walks = self.drawnWalks
      return [
        ...new Set(
          (self.cutWalkRows?.rows ?? [])
            .filter(row => walks.some(w => walkNamesRow(w.name, row)))
            .map(rowHaplotype),
        ),
      ]
    },
    // The samples or haplotypes the rows keep
    get keptRowSamples() {
      return self.walkRowsFollowLift
        ? this.liftedRowHaplotypes
        : self.walkRowSamples
    },
    // The cohort's rows the sample filter keeps, in the shared order where
    // asked; a grouping then keeps that order within each section
    get keptCohortRows() {
      const bars = this.cohortWalkRows
      const rows = bars && filterSamples(bars.rows, this.keptRowSamples)
      if (!bars || !rows || self.walkRowOrder !== 'shared') {
        return rows
      }
      const all = [bars.reference, ...rows]
      return sharedRowOrder(all)
        .filter(i => i > 0)
        .map(i => all[i]!)
    },
    // The kept rows in a section per value of the grouped column, or
    // undefined while ungrouped or the table lacks that column
    get walkRowGroups() {
      const rows = this.keptCohortRows
      const grouped = this.tableGroupBy
      return rows && grouped
        ? groupWalkRows(rows, grouped.table, grouped.groupBy)
        : undefined
    },
    // The bars the overlay draws: the cohort's, narrowed by the sample
    // filter, and stacked section by section while grouped
    get walkRowBars() {
      const bars = this.cohortWalkRows
      const rows = this.keptCohortRows
      return bars && rows
        ? { ...bars, rows: this.walkRowGroups?.rows ?? rows }
        : undefined
    },
    // The reference row and the rows under it, as walk rows index them
    get walkRowList() {
      const bars = this.walkRowBars
      return bars ? [bars.reference, ...bars.rows] : []
    },
    // Where each row walks the same nodes as the row below it, as bar
    // offsets on both, the reference row first. While grouped, a ribbon
    // stays inside its section rather than crossing a header.
    get walkRowRibbons() {
      const sections = this.walkRowGroups?.sections ?? []
      return self.walkRibbons && self.rowVisitsNeeded && this.walkRowBars
        ? walkRowLinks(this.walkRowList).filter(
            ({ row }) =>
              sectionIndexOf(sections, row) ===
              sectionIndexOf(sections, row + 1),
          )
        : undefined
    },
    // The stretches of each row through a block of nodes off the
    // reference's path that two or more rows walk, block 0 the one with the
    // most bp, which the bars letter A, B, C...
    get sharedBlocks() {
      return self.layerSet.has('walkBlocks') &&
        self.rowVisitsNeeded &&
        this.walkRowBars
        ? walkRowBlocks(this.walkRowList)
        : undefined
    },
    // Whether the canvas draws the graph's nodes. A tube map and walk rows
    // draw a picture of their own over it, so what sits on nodes (genes,
    // bubble halos, deletion arcs, the reference strip) has nowhere to go.
    // Read off the mode that drew the layout on screen, not the one asked
    // for: that one falls back to force on a graph it cannot draw, and its
    // layout may still be on its way.
    get drawsNodes() {
      return layoutModeByValue(self.drawnLayoutMode ?? self.chosenLayoutMode)
        .drawsNodes
    },
    // a length label would sit on the lanes of lifted walks, and walk rows
    // draw no node for it to name
    get labelsNodeSizes() {
      return this.drawsNodes && !self.layoutResult?.tubeMap && !self.walkLift
    },
    // The bubbles as halos along their drawn nodes, and none for a bubble
    // the drawing folds whole. Reads positionsVersion so a dragged node
    // takes its halo with it.
    get bubbleHalos() {
      dependOn(self.positionsVersion)
      const positions = self.layoutResult?.nodePositions
      // with the layer off, a bubble hovered from a linear view's bubble or
      // variant track still rings
      const shown = self.showBubbles
        ? self.bubbles
        : self.hoveredBubble
          ? [self.hoveredBubble]
          : []
      if (shown.length === 0 || !this.drawsNodes || !self.graph || !positions) {
        return []
      }
      const { folded, foldedWithin } = self
      const drawn = folded.size
        ? Object.fromEntries(
            Object.entries(positions).filter(([id]) => !folded.has(id)),
          )
        : positions
      return bubbleHalos(self.graph, shown, drawn, self.repeatArrays).filter(
        halo => !halo.nodeIds.every(id => foldedWithin.has(id)),
      )
    },
    // What `reference-position` paints from, which is also what `auto`
    // resolves to on any anchored graph
    get referenceRamp() {
      return self.effectiveColorScheme === 'reference-position'
        ? self.drawnReferenceRamp
        : undefined
    },
    // The assemblies this view is showing, which is the interface every
    // assembly-aware piece of the app looks for — `viewTitle` first among
    // them, which falls back through it and otherwise names the view
    // "Untitled view". Every published HPRC figure showed that.
    // `launchSubgraphView` only avoids it by writing `displayName`, so a
    // declaratively-instantiated view (a session snapshot, a figure spec) got
    // the fallback.
    //
    // A whole-file import has none: its stable names are a GFA's business and
    // need not name anything the session has loaded. Empty rather than
    // undefined, matching what an LGV with no displayed regions reports.
    get assemblyNames() {
      const region = self.graphRegion
      return region ? [region.assemblyName] : []
    },
    // Screen px per layout unit, per axis. `scale` is the x zoom and the whole
    // of what a user's wheel moves; y is a second question the layout answers
    // for itself.
    //
    // On a row layout the pitch is already in screen px (rowSpacing.ts), so
    // scaleY is 1 and stays 1: rows are a track's row height, unchanged by
    // zoom, and the backbone under them zooms the way the ruler above it does.
    // On an isotropic layout (FMMM) x and y are one simulation space and one
    // number scales both, exactly as before.
    //
    // Everything that mixes the two axes takes their ratio as `yToX`
    // (scaleY / scaleX) — see computeEdgeCurves.
    //
    // The pair, for everything that draws or hit-tests. Handed over as one
    // value on purpose: every consumer needs both, and passing them separately
    // let a caller supply the x scale and default y, which compiles and draws
    // a wrong picture. See AxisScale.
    get axisScale() {
      return axisScaleOf(self.scale, self.pixelRows)
    },
    get scaleX() {
      return this.axisScale.scaleX
    },
    get scaleY() {
      return this.axisScale.scaleY
    },
  }))
  // Exons and names on the nodes that carry them, in layout units. Reads
  // positionsVersion so a dragged node takes its exons with it. Pins equal to
  // the last ones are the last ones, so a recomputation that changes nothing,
  // as a gene list read again or still empty, lays no label out again.
  .views(self => {
    const pins = computed(
      () => {
        dependOn(self.positionsVersion)
        const positions = self.layoutResult?.nodePositions
        // each haplotype's own genes ride its nodes off the reference
        const own = self.ownGeneFeatures ?? []
        const genes = [
          ...genesInWindow(self.backboneGenes ?? [], self.viewWindow),
          ...own,
        ]
        return self.showGenes &&
          self.drawsNodes &&
          self.graph &&
          genes.length > 0 &&
          positions
          ? ownPinsInWindow(
              genePins(
                self.graph,
                genes,
                positions,
                self.layoutResult?.stranded,
              ),
              new Set(own),
              self.outsideView,
            )
          : NO_PINS
      },
      { equals: samePins },
    )
    return {
      get genePins() {
        return pins.get()
      },
    }
  })
  .views(self => ({
    // Each exon's stretch of drawn node, in layout units, so neither a pan
    // nor a zoom inside one fold rebuilds them; an open bubble rings only its
    // own exons
    get exonOutlines() {
      const { genePins, walkLift } = self
      const focus = walkLift ? undefined : self.openBubbleFocus
      const pins = focus
        ? genePins.map(pin => ({
            ...pin,
            exonsByNode: pin.exonsByNode.filter(e =>
              focus.nodeIds.has(e.nodeId),
            ),
          }))
        : genePins
      return exonStretches(
        pins,
        self.nodeInk.halfWidthPx,
        walkLift,
        undefined,
        self.notDrawn,
      )
    },
  }))
  .views(self => ({
    // layout units to pane px
    get screenTransform(): ScreenTransform {
      return {
        scaleX: self.scaleX,
        scaleY: self.scaleY,
        translateX: self.translateX,
        translateY: self.translateY,
      }
    },
    toScreen(p: { x: number; y: number }) {
      return {
        x: p.x * self.scaleX + self.translateX,
        y: p.y * self.scaleY + self.translateY,
      }
    },
    get deletionDrawing() {
      return self.graph
        ? deletionDrawing(self.graph, self.allDeletions, self.showDeletionEdges)
        : undefined
    },
    // the deletions drawn, which their labels and hover name
    get deletions() {
      return this.deletionDrawing?.shown ?? []
    },
    get deletionEdgeIndexes() {
      return this.deletionDrawing?.bypassed
    },
    get hiddenEdgeIndexes() {
      return this.deletionDrawing?.hidden
    },
    // The interval the reference-position ramp runs over, for the key beside
    // the drawing, and undefined when no key should be drawn. Two tutorials
    // carry "red to magenta is left to right of the cut window" as a sentence
    // in prose because nothing on screen said it.
    //
    // Read off the ramp the drawing is actually painted with rather than
    // re-derived from the domain, so the key cannot come to describe a
    // different interval from the hues beside it — and so a graph that states
    // no domain, whose interval has to be measured, does not pay for a second
    // neighbour walk to say what the first one already worked out.
    get referenceRampDomain() {
      const ramp = self.referenceRamp
      return ramp
        ? { start: ramp.start, end: ramp.start + ramp.span }
        : undefined
    },
    // Whether nodes take their scheme's colour: the drawing's own, or a tube
    // map's boxes. Walk rows draw bars with a key of their own.
    get paintsNodeColors() {
      return self.drawsNodes || !!self.layoutResult?.tubeMap
    },
    // Each tube map box in its node's colour, where the scheme paints one
    get tubeMapNodeColors() {
      const graph = self.drawnGraph
      return self.layoutResult?.tubeMap && graph
        ? tubeMapNodeColors(
            graph,
            self.effectiveColorScheme,
            self.referenceRamp,
          )
        : undefined
    },
    // How a tube map colours its tubes: a hue per value of the column
    // picked; grey by role beside tinted boxes, which a hue per walk would
    // share; the reference charcoal and the haplotypes blue in a panel, whose
    // title names its walks, and past the walks a key can name; else a hue
    // per walk. Beside reads, which take the reds and blues, that hue is grey.
    get tubeColorKind(): TubeColorKind | undefined {
      const layout = self.layoutResult
      const paths = self.drawnGraph?.paths ?? []
      const reads = self.tubeMapReads
      return !layout?.tubeMap
        ? undefined
        : self.tubeMapColoring && !reads
          ? 'value'
          : layout.tubeMapPanels
            ? 'role'
            : this.tubeMapNodeColors
              ? 'tinted'
              : !reads &&
                  (!pathColorsLegible(paths.length) ||
                    paths.some(p => p.members))
                ? 'role'
                : 'path'
    },
    // `graph`'s tubes as tubeColorKind colours them, `pathColors` being
    // its drawing's hue per walk
    tubeColorsOf(graph: Graph, pathColors: readonly string[]) {
      const paths = graph.paths ?? []
      const kind = this.tubeColorKind
      const coloring = self.tubeMapColoring
      return kind === 'value' && coloring
        ? valueTubeColors(
            paths,
            graph.referencePath,
            coloring.valueOf,
            coloring.palette,
          )
        : kind === 'tinted'
          ? roleTubeColors(paths, graph.referencePath, TINTED_TUBES)
          : kind === 'role'
            ? roleTubeColors(paths, graph.referencePath)
            : pathColors
    },
    // While a lane row is hovered, every tube but its walks' and `kept`'s
    // fades. A panel keeps its reference to compare against; the unsplit map
    // fades it with the rest.
    fadeUnhovered(
      colors: readonly string[],
      paths: readonly { name: string }[],
      kept?: string,
    ) {
      const hovered = new Set(self.hoveredRowWalks)
      return hovered.size > 0
        ? colors.map((color, i) => {
            const name = paths[i]?.name ?? ''
            return hovered.has(name) ||
              (kept !== undefined && pathOrigin(name).name === kept)
              ? color
              : LIFT_BACKDROP_CSS
          })
        : colors
    },
    get tubeMapTubeColors() {
      const drawing = self.layoutResult?.tubeMap
      const graph = self.drawnGraph
      return drawing && graph
        ? this.fadeUnhovered(
            this.tubeColorsOf(graph, drawing.pathColors),
            graph.paths ?? [],
          )
        : undefined
    },
    nodeSpan(nodeId: string) {
      return spanIn(
        nodeId,
        self.nodeById,
        self.nodeNeighbors,
        self.threadEvents,
      )
    },
    // The drawing the pointer is over: its panel's while a tube map is split,
    // each panel laid out alone and merging its own runs
    get hoverDrawing() {
      const i = self.hoveredPanel
      return (
        (i === null
          ? undefined
          : self.layoutResult?.tubeMapPanels?.[i]?.result.tubeMap) ??
        self.layoutResult?.tubeMap
      )
    },
    // the graph whose ids the hover names
    get hoverGraph() {
      return this.hoverDrawing?.graph ?? self.drawnGraph
    },
    get hoverNodeById() {
      const graph = this.hoverGraph
      return graph === self.drawnGraph
        ? self.nodeById
        : graph && nodeMapOf(graph)
    },
    get hoverNeighbors() {
      const graph = this.hoverGraph
      return graph === self.drawnGraph
        ? self.nodeNeighbors
        : graph && buildNeighbors(graph)
    },
  }))
  .views(self => ({
    // Which haplotype each ribbon colour belongs to, in the order the file
    // states the paths — the same list and the same order the geometry keys
    // its colours off, so the key cannot name a colour that is not drawn.
    // Empty unless the ribbons are actually on: a colour key beside a drawing
    // with no colours in it is a legend for nothing.
    // The tube map colours its tubes whether or not paths are drawn on the
    // nodes, so under it the key follows the tubes: walk by walk where each
    // has a hue, and otherwise the tube map's own key names the colours.
    get pathLegend() {
      const paths = self.drawnGraph?.paths
      const keyed = self.layoutResult?.tubeMap
        ? self.tubeColorKind === 'path'
        : self.drawPaths
      return keyed &&
        paths &&
        pathColorsLegible(paths.length) &&
        !paths.some(p => p.members)
        ? pathLegend(paths, self.tubeMapTubeColors)
        : []
    },
    // The reference interval under the pointer: the hovered node's, or the
    // hovered bubble's where it has one of its own
    get hoveredSpan() {
      const nodeId = self.hoveredNode
      const bubble = self.hoveredBubble
      return nodeId !== null
        ? spanIn(
            nodeId,
            self.hoverNodeById,
            self.hoverNeighbors,
            self.threadEvents,
          )
        : bubble && !bubble.offReference
          ? { start: bubble.start, end: bubble.end }
          : undefined
    },
    // The hovered span, for a connected linear view to highlight. Only a
    // graph cut from a track has one: a whole-file import has no region, and
    // its stable names need not name anything in a loaded assembly.
    get hoverHighlight() {
      const region = self.graphRegion
      const span = this.hoveredSpan
      return region && span && self.chosenHover !== 'off'
        ? {
            refName: region.refName,
            assemblyName: region.assemblyName,
            ...span,
          }
        : undefined
    },
  }))
