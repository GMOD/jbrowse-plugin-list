import { isBackbone } from '@jbrowse/bandage-core/anchoredNodes'
import { bubbleHalos } from '@jbrowse/bandage-core/bubbles/bubbleHalos'
import { bubbleSegmentIds } from '@jbrowse/bandage-core/bubbles/bubbleLabel'
import { bubbleKey, sameBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import { bubbleSubgraph } from '@jbrowse/bandage-core/bubbles/popBubble'
import { graphBubbles } from '@jbrowse/bandage-core/bubbles/superbubbles'
import {
  deletionDrawing,
  deletionEdges,
} from '@jbrowse/bandage-core/deletionEdges'
import { facetSettingOf } from '@jbrowse/bandage-core/facetGrid'
import { linkEventLines } from '@jbrowse/bandage-core/foldedHover'
import {
  exonCuts,
  exonOutlineStyle,
  exonStretches,
  outlinedCopies,
} from '@jbrowse/bandage-core/genes/exonOutline'
import { geneColors } from '@jbrowse/bandage-core/genes/geneColor'
import { genePins } from '@jbrowse/bandage-core/genes/genePins'
import { siteGenePins, siteGenes } from '@jbrowse/bandage-core/genes/siteGenes'
import {
  isDepthLinear,
  nodeThickness,
} from '@jbrowse/bandage-core/grammar/channels'
import { withDefaults } from '@jbrowse/bandage-core/grammar/defaults'
import {
  LINK_WIDTH_PRESETS,
  NODE_COLOR_PRESETS,
  NODE_WIDTH_PRESETS,
  presetOf,
} from '@jbrowse/bandage-core/grammar/presets'
import {
  resolveGraphSpec,
  walkLayerOf,
  walkSpecOf,
} from '@jbrowse/bandage-core/grammar/resolve'
import { labelledNodeLengths } from '@jbrowse/bandage-core/graphLabels'
import { transformedGraph } from '@jbrowse/bandage-core/graphTransform'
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
import { assemblyByPanSNPrefix, panSNContig } from '@jbrowse/bandage-core/pansn'
import {
  isReferenceWalk,
  pathOrigin,
} from '@jbrowse/bandage-core/pathAnchoring'
import {
  pathColorsLegible,
  pathLegend,
  walkLabelsOf,
} from '@jbrowse/bandage-core/pathColors'
import {
  backboneAssembly,
  featuresOnBackbone,
  graphBackbone,
  keyReferenceName,
  referenceLabel,
} from '@jbrowse/bandage-core/reference'
import {
  buildNeighbors,
  statedReferenceSpan,
} from '@jbrowse/bandage-core/referenceSpan'
import { LIFT_BACKDROP_CSS } from '@jbrowse/bandage-core/renderer/GeometryBuilder'
import { batchInk, nodeInk } from '@jbrowse/bandage-core/renderer/graphPaint'
import { siteEncodingOf } from '@jbrowse/bandage-core/siteEncoding'
import { threadLayers, threadPicks } from '@jbrowse/bandage-core/threadFold'
import { tubeMapNodeColors } from '@jbrowse/bandage-core/tubeMap/nodeColors'
import { axisScaleOf } from '@jbrowse/bandage-core/viewport'
import { facetLifts, walkLift } from '@jbrowse/bandage-core/walkHighlight'
import { liftedLabelOf, liftedLabelsOf } from '@jbrowse/bandage-core/walkLabels'
import {
  getContainingTrack,
  getContainingView,
  getEnv,
  getSession,
} from '@jbrowse/core/util'
import { getTrackName } from '@jbrowse/core/util/tracks'
import { computed } from 'mobx'

import {
  drawnSpec,
  foldBpOf,
  foldOf,
  isAutoColor,
  isBoxMode,
  openSitesOf,
  sitesOpen,
} from '../../graphSpec/hostSpec'
import {
  geneColorSetting,
  specWith,
  withGeneColor,
} from '../../graphSpec/specPath'
import { trackAdapterSnapshot } from '../../graphTrackConfig'
import { askedNames, statedUnabridged } from '../../hollowWalks'
import {
  canonicalAssemblyName,
  canonicalRegion,
  trackAssemblies,
  trackById,
} from '../../launchFromGraph/launchFromGraph'
import { locationIsSet, locationName } from '../../locationName.ts'
import { trackAdapterConfig } from '../../panSNAliases/trackAdapterConfig'
import { siteWidthOf } from '../../sitesDrawn'
import { sheetColorOf } from '../../synteny/sheetColors.ts'
import { leaderBubble, pinnedBubbles } from '../bubbleLeader'
import {
  GENE_ADAPTER_TYPES,
  annotationNoun,
  geneModelsFrom,
  laneFilterOf,
  pickGeneTrack,
  trackColorSetting,
} from '../genes/geneFeatures'
import {
  geneColor,
  statedGeneColor,
  withColorValue,
} from '../genes/geneTrackColor'
import { hostWindow, isLinearHost } from '../host'
import { pickColors } from '../pickColors'
import {
  REPEAT_ADAPTER_TYPES,
  pickRepeatTrack,
} from '../repeats/repeatFeatures'
import { withCalls } from '../repeats/walkCalls'
import {
  TINTED_TUBES,
  boxOf,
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
import {
  DEFAULT_MAX_GRAPH_NODES,
  MAX_GRAPH_REGION_BP,
  TUBE_MAP_MODES,
  dependOn,
  paneBase,
  sameAxis,
} from './paneBase'

import type { SubgraphRegion } from '../../GetSubgraph'
import type { WalkCut } from '../../GfaTabixAdapter/walkCut.ts'
import type { GraphDrawing } from '../../graphDrawing'
import type { LinksDrawn } from '../../linksDrawn'
import type { SiteWidthField } from '../../sitesDrawn'
import type { TrackGene } from '../genes/geneFeatures'
import type { HoverHighlight } from '../hoverHighlight'
import type { TubeMapPanelSplit } from '../tubeMapPanels'
import type { ViewWindow } from '../viewWindow'
import type { WalkRowGroupBy } from '../walkRowGroups'
import type { ScreenTransform } from './keepInView'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { FacetSetting } from '@jbrowse/bandage-core/facetGrid'
import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'
import type { SiteGeneRead } from '@jbrowse/bandage-core/genes/siteGenes'
import type { Problem } from '@jbrowse/bandage-core/grammar/read'
import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { TubeMapDrawing } from '@jbrowse/bandage-core/layout/tubeMapLayout'
import type { LayoutEngineKind } from '@jbrowse/bandage-core/layoutEngines'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { SmallSites } from '@jbrowse/bandage-core/levelOfDetail'
import type { AssemblyNames, Backbone } from '@jbrowse/bandage-core/reference'
import type { ThreadEvent } from '@jbrowse/bandage-core/threadFold'
import type { Graph, GraphNode } from '@jbrowse/bandage-core/types'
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

// Each cut's graph through the last steps run on it: a cut shown again is the
// same object, which the force layouts are cached by
const steppedGraphs = new WeakMap<Graph, { key: string; graph: Graph }>()

const NO_SITE_READS: ReadonlyMap<string, readonly SiteGeneRead<TrackGene>[]> =
  new Map()
const NO_PINS: GenePin[] = []

// the rows' `kept` entry that follows the lifted walks
export const LIFTED = 'lifted'

function samePin(a: GenePin, b: GenePin) {
  return (
    a.gene.name === b.gene.name &&
    a.gene.refName === b.gene.refName &&
    a.gene.start === b.gene.start &&
    a.gene.end === b.gene.end &&
    JSON.stringify(a.gene.fields) === JSON.stringify(b.gene.fields) &&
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

const statesDomain = (
  scale: { domainMin?: number; domainMax?: number } | undefined,
) => scale?.domainMin !== undefined && scale.domainMax !== undefined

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

type TubeColorKind = 'value' | 'tinted' | 'role' | 'path'

export const withGraphViews = paneBase
  .views(self => ({
    // the session's config for a track, by id
    sessionTrack(trackId: string) {
      return trackById(getSession(self), trackId)
    },
    // The graph spec the host states: a view's own, a track display's
    // config. Each host overrides it.
    get hostSpec(): GraphSpec {
      return {}
    },
    // what core's reader refused of a host's spec, which draws without it
    get specProblems(): readonly Problem[] {
      return []
    },
    // the ceiling a view of its own sets on its pane
    get paneHeight(): number | undefined {
      return undefined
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
    // `spec` is a new object whenever any setting changes, so what is
    // derived as an object compares by value, or a hover toggle would
    // recompute the reference ramp and regroup the walk rows
    const byValue = <T>(derive: () => T) =>
      computed(derive, {
        equals: (a, b) => JSON.stringify(a) === JSON.stringify(b),
      })
    const stated = byValue(() => withGeneColor(self.hostSpec, undefined))
    const full = byValue(() => withDefaults(stated.get()))
    const facet = byValue(() => facetSettingOf(stated.get().facet))
    const groupBy = byValue(() => {
      const g = groupByOf(stated.get().facet)
      return g && g.field !== 'walk' && g.field !== 'sample' ? g : undefined
    })
    const walkLayers = byValue(() =>
      (stated.get().walks ?? []).map(walkLayerOf),
    )
    const openSites = byValue(() => openSitesOf(stated.get()))
    return {
      // the spec as the host states it, relative to core's defaults, less its
      // genes' colour, which geneColorSource reads
      get statedSpec() {
        return stated.get()
      },
      // and with core's defaults filled
      get fullSpec() {
        return full.get()
      },
      // Walks lifted out of the drawing, each a layer with a lane of its own
      // and the rest fading, coloured by the encoding it states or by the
      // default one. See walkEncoding.ts. Empty lifts none.
      get walkLayers() {
        return walkLayers.get()
      },
      get chosenLayoutMode(): LayoutModeValue {
        return this.fullSpec.layout?.mode ?? 'force'
      },
      get chosenLayoutEngine(): LayoutEngineKind {
        return this.fullSpec.layout?.engine ?? 'fmmm'
      },
      get layoutQuality() {
        return this.fullSpec.layout?.quality ?? 2
      },
      get linearLayout() {
        return !!this.fullSpec.layout?.linear
      },
      get bubbleSpread() {
        return this.fullSpec.layout?.spread ?? 'auto'
      },
      get nodeColor() {
        return this.statedSpec.nodes?.encoding?.color
      },
      // the node colour preset a menu shows as picked: Auto for a colour
      // naming neither a field nor a constant, whatever domain it carries
      get chosenNodeColor() {
        const color = this.nodeColor
        return isAutoColor(color)
          ? 'auto'
          : presetOf(NODE_COLOR_PRESETS, color)?.value
      },
      // the reference span a colour by position states it ramps over
      get statedColorDomain() {
        const scale = this.nodeColor?.scale
        return scale?.domainMin !== undefined && scale.domainMax !== undefined
          ? { start: scale.domainMin, end: scale.domainMax }
          : undefined
      },
      get chosenHover(): HoverHighlight {
        return this.fullSpec.hover ?? 'nodes'
      },
      // a tip where a line's sequence continues outside the region
      get showEnds() {
        return this.fullSpec.ends?.show !== false
      },
      // whether a collapsed site's length names the RepeatMasker family of
      // one haplotype's own sequence there, which the source track's adapter
      // reads (GetRepeatNames)
      get repeatNames() {
        return !!this.fullSpec.labels?.repeats?.show
      },
      get chosenLinks(): LinksDrawn {
        return this.statedSpec.data?.links ?? 'walked'
      },
      // the transform's steps after the fold, merge and unstrand, which run
      // on the graph a cut gives as core runs them for a figure
      get graphSteps() {
        return isBoxMode(this.chosenLayoutMode)
          ? []
          : (this.statedSpec.transform ?? []).filter(
              step => step.type !== 'fold',
            )
      },
      // `graph` through graphSteps
      stepped(graph: Graph) {
        const steps = this.graphSteps
        if (steps.length === 0) {
          return graph
        }
        const key = JSON.stringify(steps)
        const held = steppedGraphs.get(graph)
        if (held?.key === key) {
          return held.graph
        }
        const made = transformedGraph(graph, { transform: steps })
        steppedGraphs.set(graph, { key, graph: made })
        return made
      },
      // the fold's sites drawn open, a node for each run of similar lengths
      get sitesOpen() {
        return sitesOpen(this.statedSpec)
      },
      // the fold's sites as a cut folds them
      get foldSites() {
        return foldOf(this.statedSpec)?.sites
      },
      // the sites, by where their haplotypes leave and rejoin the reference,
      // opened where sites are drawn collapsed
      get openSites() {
        return openSites.get()
      },
      // how a collapsed site's band is drawn, as the spec states it
      get chosenSite() {
        return siteEncodingOf(this.statedSpec.sites?.encoding)
      },
      get siteTicks() {
        return !!this.fullSpec.sites?.ticks?.show
      },
      // Haplotype threads where the spec folds, Bandage's graph where not
      get chosenDrawing(): GraphDrawing {
        return foldOf(this.statedSpec) ? 'threads' : 'bandage'
      },
      // the bp a stated fold folds under, which a cut folds at in place of
      // the zoom's
      get statedFoldBp() {
        return foldBpOf(this.statedSpec)
      },
      // the bp a tube map folds variants under, or `auto` as its width
      // needs; 0 draws every one
      get tubeMapFold(): number | 'auto' {
        return foldOf(this.statedSpec)?.threshold ?? 0
      },
      get tubes() {
        return this.statedSpec.tubes
      },
      // A sample table column whose values colour the tubes, the reference
      // charcoal; empty colours them by role
      get tubeMapColorBy() {
        return this.statedSpec.tubes?.encoding?.color?.field ?? ''
      },
      // The order and colours that column's values are written with
      get tubeMapColorScale() {
        return this.statedSpec.tubes?.encoding?.color?.scale
      },
      // Which track the genes come from; empty picks the assembly's
      // annotation track (pickGeneTrack).
      get geneTrackId() {
        return this.statedSpec.genes?.data?.track ?? ''
      },
      // Which track the walk rows read tandem repeat arrays from; empty
      // picks a track whose name says repeats (pickRepeatTrack).
      get repeatTrackId() {
        return this.statedSpec.repeats?.data?.track ?? ''
      },
      // The array the walk rows measure between and tile by, as
      // RepeatArray.key; empty measures the whole window untiled.
      get repeatKey() {
        return this.statedSpec.repeats?.key ?? ''
      },
      // Which of a general GFA's paths the anchored layouts put on x; empty
      // infers it, the assembly a subgraph was cut against, or the first
      // path of a whole file. See pathAnchoring.ts.
      get referencePath() {
        return this.statedSpec.data?.reference ?? ''
      },
      // See DEFAULT_MAX_GRAPH_NODES for what the numbers cost
      get maxGraphNodes() {
        return this.statedSpec.data?.limits?.nodes ?? DEFAULT_MAX_GRAPH_NODES
      },
      // The bp ceiling on a fine cut, a proxy for node count that only
      // holds at fine granularity; `maxGraphNodes` counts what came back.
      get maxRegionBp() {
        return this.statedSpec.data?.limits?.bp ?? MAX_GRAPH_REGION_BP
      },
      // How far the cut follows links past the region's own segments. At
      // 0 a detour that leaves the backbone before the window and rejoins
      // after it arrives as a fragment, since its interior is indexed only
      // under its own sequence, so one bubble draws as two unrelated
      // insertions. A hop follows alleles only, so it never walks the
      // backbone out of the window.
      get subgraphHops() {
        return this.statedSpec.data?.hops ?? 1
      },
      get subgraphContextBp() {
        return this.statedSpec.data?.context
      },
      // the haplotypes a GBZ or walk-indexed cut is for; unset is
      // trackHaplotypes
      get subgraphHaplotypes() {
        return this.statedSpec.data?.haplotypes
      },
      // the abridged walks a cut reads in full, `auto` unless the spec states
      // otherwise
      get unabridged() {
        return statedUnabridged(this.statedSpec.data ?? {})
      },
      // the haplotypes the user asked to always read in full, in the order
      // asked
      get askedInFull() {
        return askedNames(this.unabridged)
      },
      get legendShown() {
        return this.fullSpec.legend?.show !== false
      },
      // Whether a cut of the coarse tier shows its sequence end to end, to
      // within a px of either end
      get showsWholeSequence() {
        const view = self.containingView
        const seen =
          self.coarseTierCut &&
          isLinearHost(view) &&
          view.displayedRegions.length === 1
            ? hostWindow(view)
            : undefined
        return (
          !!seen &&
          seen.start - seen.regionStart <= seen.bpPerPx &&
          seen.regionEnd - seen.end <= seen.bpPerPx
        )
      },
      // Where the key goes beside a drawing laid out for the pane, as a force
      // layout is (legendPlacement for the drawing on screen). A column
      // narrows the drawing, so its marks stand off the ruler: at whole HPRC
      // chr1 by a median 155 px, 28 Mb. Over a whole sequence the key it would
      // hold goes in the corner, and the two line up
      get paneLegendPlacement() {
        const stated = this.fullSpec.legend?.placement ?? 'column'
        return stated === 'column' && this.showsWholeSequence
          ? 'corner'
          : stated
      },
      get drawPaths() {
        return !!this.fullSpec.paths?.show
      },
      get showBubbles() {
        return !!this.fullSpec.bubbles?.show
      },
      get showDeletionEdges() {
        return !!this.fullSpec.deletions?.show
      },
      get smallSites(): SmallSites {
        return this.fullSpec.sites?.small?.show ? 'nodes' : 'hidden'
      },
      get showGenes() {
        return !!this.fullSpec.genes?.show
      },
      get showReferenceStrip() {
        return !!this.fullSpec.strip?.show
      },
      // strip.collapsed draws the strip's blocks in one band
      get referenceStripCollapsed() {
        return this.fullSpec.strip?.collapsed === true
      },
      get showLengths() {
        return !!this.fullSpec.labels?.lengths?.show
      },
      get walkStrip() {
        return !!this.fullSpec.rows?.show
      },
      get walkRibbons() {
        return !!this.fullSpec.rows?.ribbons?.show
      },
      // heads along a stretch a walk runs backwards through a tube map's box
      get tubeArrows() {
        return this.fullSpec.tubes?.arrows?.show !== false
      },
      get walkBlocks() {
        return !!this.fullSpec.rows?.blocks?.show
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
      // The rows walk rows draw: `kept` names the samples whose walks show,
      // by the name before the haplotype number, or one haplotype as
      // `sample#haplotype`; `lifted` keeps the haplotypes of the lifted
      // walks, as they change; unset shows every walk the cut holds.
      get walkRowSamples() {
        const kept = this.statedSpec.rows?.kept
        return kept && kept.length > 0 && !kept.includes(LIFTED)
          ? kept
          : undefined
      },
      get walkRowsFollowLift() {
        return !!this.statedSpec.rows?.kept?.includes(LIFTED)
      },
      // `sort: 'shared'` stacks each row under the one it shares the most
      // sequence with, so ribbons stay short and shared blocks line up
      get walkRowOrder() {
        return this.statedSpec.rows?.sort
      },
      get hoverLightsEverything() {
        return this.chosenHover === 'everything'
      },
      // whether a coarse cut drew a change of the walks as a link
      // (withWalkEvents), which stands for a variant as a node does
      get drawsWalkEventLinks() {
        return !!self.graph?.edges.some(edge => edge.walkEvent)
      },
      // Whether the pointer may hover a link at all: every link on
      // `everything`, and on `nodes` a fold's deletion skip or a change of
      // the walks drawn as a link, which stand for a variant as a node does
      get hoverFindsLinks() {
        return (
          this.hoverLightsEverything ||
          (this.chosenHover === 'nodes' &&
            (!!self.threadEvents?.length || this.drawsWalkEventLinks))
        )
      },
      // whether the pointer hovers link `edgeIdx` where it finds one
      hoversLink(edgeIdx: number) {
        const graph = self.graph
        return (
          this.hoverLightsEverything ||
          (this.chosenHover === 'nodes' &&
            !!graph &&
            (!!graph.edges[edgeIdx]?.walkEvent ||
              linkEventLines(graph, self.threadEvents, edgeIdx).length > 0))
        )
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
    // While a graph that replaced the one laid out waits for its own
    // layout, that is still the one laid out.
    get drawnGraph() {
      return (
        self.layoutResult?.tubeMap?.graph ??
        (this.awaitsLayout ? self.laidOutGraph : self.graph)
      )
    },
    // What the cut of the drawing on screen left hollow, which the key
    // counts: the cut laid out, until one that replaced it is laid out too
    get drawnAbridged() {
      return this.awaitsLayout ? self.laidOutAbridged : self.abridged
    },
    // whether the layout on screen is of a graph another has replaced
    get awaitsLayout() {
      return self.laidOutGraph !== undefined && self.laidOutGraph !== self.graph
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
      const lengths = labelledNodeLengths(graph, self.fullSpec.labels)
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
    // The region `graph` was cut from, where its x is bp on that region's
    // sequence: undefined for a graph cut from none, and for one "Draw x
    // along" has put along another walk, whose bp the region does not name
    axisRegionOf(graph: Graph | undefined) {
      const loaded = self.loadedReferencePath
      const drawn = graph?.referencePath
      return loaded !== undefined && drawn !== undefined && drawn !== loaded
        ? undefined
        : self.graphRegion
    },
    // and the region the drawing on screen lies along
    get axisRegion(): SubgraphRegion | undefined {
      return this.axisRegionOf(
        self.awaitsLayout ? self.laidOutGraph : self.graph,
      )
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
    // Whether x can be put along another path: a graph whose nodes state
    // their own coordinates, as an rGFA's and a walk file's do, keeps those
    get referenceChoosable() {
      return (
        this.anchorPaths.length > 1 &&
        (self.unfoldedGraph ?? self.graph)?.anchoredBy === 'paths'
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
    // Whether the drawing is painted per path: the resolved spec's
    // paths.show, which core turns off past MAX_PATH_COLORS, where the
    // colours say nothing. The geometry, the hit index and the key all read
    // it; the settings dialog's switch reads the stated `drawPaths`.
    get effectiveDrawPaths() {
      return !!this.resolvedSpec?.paths?.show
    },
    // The path x is currently drawn on, which is not necessarily the one
    // `referencePath` asked for: an unmatched name falls back rather than
    // leaving the graph unanchored, and the picker has to show what happened.
    get activeReferencePath() {
      return self.graph?.referencePath
    },
    get openBubbleDomain() {
      const open = self.openBubbles.at(-1)
      return open && !open.offReference && open.end > open.start
        ? { start: open.start, end: open.end }
        : undefined
    },
    // An open bubble on the reference spans the ramp, so its own nodes take
    // every hue while the rest is grey. A drawing that follows the linear
    // view's window and draws only the view ramps over the view, so the hues
    // and the key's range describe what it draws. Undefined for a
    // graph with none of these, where the ramp spans the drawn extent
    // (computeReferenceRamp)
    get rampDomain() {
      return (
        this.openBubbleDomain ??
        self.statedColorDomain ??
        self.viewWindow ??
        this.axisRegion
      )
    },
    // Whether the chosen layout draws the graph's nodes, which a facet
    // splits and a hovered lane row's walk is lifted over
    get modeDrawsNodes() {
      return layoutModeByValue(self.chosenLayoutMode).drawsNodes
    },
    // the bp a stated fold folds a cut at, in a layout drawing nodes, where a
    // tube map folds its own
    get statedCutFoldBp() {
      return this.modeDrawsNodes ? self.statedFoldBp : undefined
    },
    // Whether what is hidden is drawn on zooming in: where no fold of 1 bp
    // or more is stated, as one folding to the zoom or none at all, whose
    // drawing alone hides sites too small at its scale
    get foldFollowsZoom() {
      return !((this.statedCutFoldBp ?? 0) > 0)
    },
    // Whether a cut with walks folds to threads, as every layout drawing
    // nodes does unless the spec has no fold
    get foldsToThreads() {
      return this.modeDrawsNodes && self.chosenDrawing === 'threads'
    },
    // how the graph on screen is folded again where it is not cut again
    get foldOptions() {
      return {
        region: self.graphRegion,
        threads: this.foldsToThreads,
        sites: self.foldSites,
        encoding: self.chosenSite,
      }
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
    // colour, else the one its place among the picks gives (pickColors), so
    // a haplotype keeps its colour across cuts. A colour scale shared by
    // every walk takes no per-walk colour.
    get coloredWalkLayers(): WalkLayer[] {
      const sheeted = this.sheetedWalkLayers
      const { graph } = self
      return graph && this.baseSpec.resolve?.scale?.color !== 'shared'
        ? pickColors(sheeted, walk => isReferenceWalk(graph, walk))
        : sheeted
    },
    // The lifted walks, each whose layer states no colour taking its sheet
    // colour. A facet panel lifts each alone, so takes no pick's colour
    get sheetedWalkLayers(): WalkLayer[] {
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
    // The walks picked, in the colours the screen draws them, and none for a
    // lane row hovered
    get pickedWalkLayers(): WalkLayer[] {
      return self.walkLayers.length === 0
        ? []
        : this.facetsWalks
          ? this.sheetedWalkLayers
          : this.coloredWalkLayers
    },
    // Panels lay their walks out without the reads
    get tubeMapReads() {
      const layout = self.layoutResult
      return (
        !layout?.tubeMapPanels &&
        (layout?.tubeMap?.layout.reads.length ?? 0) > 0
      )
    },
    // The spec as GGV draws it on the graph on screen, before core fills
    // its defaults (drawnSpec), a tube map's boxes left clear beside reads
    // or where no colour is stated: what nothing the window moves changes
    get baseSpec(): GraphSpec {
      return drawnSpec(self.statedSpec, {
        clearBoxes: !!self.layoutResult?.tubeMap && this.tubeMapReads,
      })
    },
    // and with the reference ramp over rampDomain, for the nodes and for the
    // lanes a walk colours by position
    get drawnSpec(): GraphSpec {
      const spec = this.baseSpec
      const region = this.axisRegion
      const domain = this.rampDomain
      const color = spec.nodes?.encoding?.color
      const lanes =
        region && domain
          ? specWith(
              spec,
              ['data', 'region'],
              spec.data?.region ??
                `${region.refName}:${Math.floor(domain.start)}-${Math.ceil(domain.end)}`,
            )
          : spec
      return domain && (color?.field === 'position' || isAutoColor(color))
        ? specWith(lanes, ['nodes', 'encoding', 'color', 'scale'], {
            ...color?.scale,
            domainMin: domain.start,
            domainMax: domain.end,
          })
        : lanes
    },
    // `spec` with `layers` as its walks, resolved on the graph on screen:
    // every default filled, each domain measured and each lane's colour
    // assigned across the list, a thread's by the picks it holds
    // (threadLayers), as walkLift reads them
    resolvedOf(
      spec: GraphSpec,
      layers: readonly WalkLayer[],
      domain?: { start: number; end: number },
    ) {
      const graph = self.drawnGraph
      const walks = layers.map(layer => {
        const walk = walkSpecOf(layer)
        const color = walk.encoding?.color
        // a span the spec states for this walk gives way only to an open
        // bubble, as the nodes' own does
        const over = statesDomain(color?.scale)
          ? domain && this.openBubbleDomain
          : domain
        return over && color?.field === 'position'
          ? {
              ...walk,
              encoding: {
                color: {
                  ...color,
                  scale: {
                    ...color.scale,
                    domainMin: over.start,
                    domainMax: over.end,
                  },
                },
              },
            }
          : walk
      })
      return graph
        ? resolveGraphSpec({ ...spec, walks }, graph, threadPicks(layers)).spec
        : undefined
    },
    // the spec every drawing of the graph on screen paints from
    get resolvedSpec() {
      const graph = self.graph
      return this.resolvedOf(
        this.drawnSpec,
        graph ? threadLayers(graph, this.coloredWalkLayers) : [],
        this.rampDomain,
      )
    },
    // the walks lifted on the graph on screen, as walkLift draws them, over
    // the reference ramp, or without it for a caller that must not wait on
    // following the window
    liftOf(layers: readonly WalkLayer[], ramp: boolean) {
      const { graph } = self
      const threaded = graph ? threadLayers(graph, layers) : []
      const resolved = ramp
        ? this.resolvedOf(this.drawnSpec, threaded, this.rampDomain)
        : this.resolvedOf(this.baseSpec, threaded)
      const lift =
        graph && resolved
          ? walkLift(graph, resolved, threadPicks(threaded))
          : undefined
      // A stated value is drawn and keyed, and core names it no palette, so
      // a layer stating the family it came from (pickColors) says so for
      // the highlight colour dialog
      const families = new Map(
        threaded.flatMap(({ walk, color }) =>
          color?.value && color.scheme ? [[walk, color.scheme]] : [],
        ),
      )
      return lift && families.size > 0
        ? {
            ...lift,
            walks: lift.walks.map(walk => {
              const scheme = families.get(walk.name)
              return scheme && walk.encoding.value
                ? { ...walk, encoding: { ...walk.encoding, scheme } }
                : walk
            }),
          }
        : lift
    },
    // The lifted walks the graph on screen carries, or undefined when none
    // is named or it carries none of those that were
    get walkLift() {
      const layers = this.coloredWalkLayers
      return !self.walkCut && layers.length > 0 && !self.layoutResult?.tubeMap
        ? this.liftOf(layers, true)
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
          ? (this.liftOf(self.walkLayers, false)?.walks.length ?? 0)
          : 0
      return lifted > (graph?.threadFold ? 0 : 1)
    },
    // One panel per lifted walk while the pane is faceted by walk, each a
    // lift of that walk alone, on a layout whose nodes the panels can split.
    // See facetLifts.
    get facetPanels() {
      const { graph } = self
      const lift = this.facetsWalks ? this.walkLift : undefined
      const stated = (layers: readonly WalkLayer[]) => ({
        ...this.drawnSpec,
        walks: layers.map(walkSpecOf),
      })
      return graph && lift
        ? graph.threadFold
          ? this.sheetedWalkLayers.flatMap(layer => {
              const own = this.liftOf([layer], true)
              return own
                ? facetLifts(graph, own, stated(threadLayers(graph, [layer])))
                : []
            })
          : facetLifts(graph, lift, stated(this.sheetedWalkLayers))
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
    // What the keys call the reference, the graph's key and the walk rows' alike
    get keyReference() {
      const graph = self.drawnGraph
      return graph
        ? keyReferenceName(
            graph,
            self.graphRegion,
            undefined,
            self.fullSpec.labels?.reference,
          )
        : 'the reference'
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
    // the lifted walks' walks[].labels, which name their copies of genes,
    // a loop's walks and every other place a walk is named
    get liftedLabels() {
      return liftedLabelsOf(this.walkLift?.walks)
    },
    // A label per walk, which the pickers, the keys and a bubble's label all
    // read, so a walk name repeated across records reads the same everywhere
    get walkLabels() {
      return walkLabelsOf(this.walkChoices)
    },
    // a lifted walk's walks[].label where it states one
    walkLabel(name: string) {
      return (
        liftedLabelOf(this.liftedLabels, name) ??
        this.walkLabels.get(name) ??
        name
      )
    },
    // the thickness nodes are drawn at, where widths take one value, and
    // the top of their scale's range over a scale's
    get contigThickness() {
      return nodeThickness(this.resolvedSpec?.nodes?.encoding?.strokeWidth)
    },
    // the node colour as drawn, whose field a key and a menu label name
    get drawnNodeColor() {
      return this.resolvedSpec?.nodes?.encoding?.color
    },
    // the width presets the drawing takes, a drawing's own default where
    // the spec states none
    get chosenNodeWidth() {
      const drawn = withDefaults(this.drawnSpec)
      return presetOf(NODE_WIDTH_PRESETS, drawn.nodes?.encoding?.strokeWidth)
        ?.value
    },
    get chosenLinkWidth() {
      const drawn = withDefaults(this.drawnSpec)
      return presetOf(LINK_WIDTH_PRESETS, drawn.links?.encoding?.strokeWidth)
        ?.value
    },
    // the band a collapsed site draws: plain where node widths, as drawn,
    // count no haplotypes, whichever is stated
    get chosenSiteWidth(): SiteWidthField {
      return isDepthLinear(this.resolvedSpec?.nodes?.encoding?.strokeWidth)
        ? siteWidthOf(self.chosenSite)
        : 'haplotypes'
    },
    // the preset the drawn colour is, for a label
    get drawnColorPreset() {
      const color = this.drawnNodeColor
      return color && presetOf(NODE_COLOR_PRESETS, color)
    },
    // the span the reference ramp runs over, where nodes are painted by
    // position
    get referenceRampDomain() {
      const color = this.drawnNodeColor
      const scale = color?.scale
      return color?.field === 'position' &&
        scale?.domainMin !== undefined &&
        scale.domainMax !== undefined
        ? { start: scale.domainMin, end: scale.domainMax }
        : undefined
    },
    // Why no node scheme is on screen to pick, for every control that
    // offers one: lifted walks colour their own lanes and grey the rest,
    // unless drawn as lines over the nodes (threads.mark 'line'), and reads
    // take a tube map's reds and blues
    get colorSchemeLock() {
      return this.walkLift && this.resolvedSpec?.threads?.mark !== 'line'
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
    // what the legend says a zoom would add, where a host draws a coarser
    // graph than it holds: a track's coarse tier, which carries no walks
    get tierNote(): string | undefined {
      return undefined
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
      return self.sourceTrack?.trackId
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
    // pick slices again by its own array. A graph folded to threads holds a
    // path per thread, so its rows are those of the cut it was folded from
    get cutWalkRows() {
      const whole = self.unfoldedGraph ?? self.graph
      const cut = self.walkCut
      const runs = cut?.walkRowRuns
      const visits = this.rowVisitsNeeded
      return cut && runs && visits && self.graphRegion
        ? walkRowsFromCut(cut, self.graphRegion, undefined, true)
        : runs
          ? walkRowsOf(runs)
          : whole
            ? walkRows(whole, self.axisRegionOf(whole), undefined, { visits })
            : undefined
    },
    // Ribbons, shared blocks and the shared order compare the rows node by
    // node, so the rows carry their visits
    get rowVisitsNeeded() {
      return (
        self.chosenLayoutMode === 'walkrows' &&
        (self.walkRibbons || self.walkBlocks || self.walkRowOrder === 'shared')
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
    // the session's name for a sequence of the assembly the cut is on
    sessionRefName(refName: string) {
      const region = self.graphRegion
      return region
        ? canonicalRegion(getSession(self), { ...region, refName }).refName
        : refName
    },
    // the session's name for each of the backbone's contigs, which the graph
    // may spell another way
    contigAliases(backbone: Backbone) {
      return Object.fromEntries(
        backbone.contigs.map(({ refName }) => {
          const contig = panSNContig(refName)
          return [contig, this.sessionRefName(contig)]
        }),
      )
    },
    // Whether x lies along the reference the track's graph came with, not a
    // walk "Draw x along" picked. An rGFA's backbone is fixed.
    get drawsLoadedReference() {
      const graph = self.graph
      return (
        // a fold states tags whichever walk it was folded along
        (self.unfoldedGraph ?? graph)?.anchoredBy === 'tags' ||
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
      return (
        view &&
        laneFilterOf(
          view,
          self.geneTrack?.trackId,
          getEnv(self).pluginManager.jexl,
        )
      )
    },
    // the colour the spec states for the genes, else the gene track's own
    get geneColorSource() {
      const stated = geneColorSetting(self.hostSpec)
      const source =
        stated && statedGeneColor(stated, getEnv(self).pluginManager.jexl)
      const track = self.geneTrack
      const config = track && self.sessionTrack(track.trackId)
      if (source || !config) {
        return source
      }
      const { pluginManager } = getEnv(self)
      const lane = trackColorSetting(self.containingView, config, pluginManager)
      return (
        lane &&
        geneColor(lane, `colored as in ${track.name}`, pluginManager.jexl)
      )
    },
    // the genes over the cut that the lane admits, or every one with the
    // reason where its filter does not compile or throws on a gene
    get geneLaneModels() {
      const features = self.geneTrackFeatures
      if (!features) {
        return undefined
      }
      try {
        const lane = this.geneLaneFilter
        return {
          models: geneModelsFrom(features, lane),
        }
      } catch (e) {
        return {
          models: geneModelsFrom(features, () => true),
          problem: `The filter of ${self.geneTrack?.name ?? 'the gene track'} does not run, so it leaves out no gene (${String(e)})`,
        }
      }
    },
    // the genes the spec names, where it names any
    namedGenes<T extends { name: string }>(genes: T[]) {
      const names = self.statedSpec.genes?.data?.names
      return names ? genes.filter(gene => names.includes(gene.name)) : genes
    },
    // named on the session's own contigs, as the cut's region is: a gene file
    // may spell them another way, `NC_000006.12` for `chr6`
    get geneFeatures() {
      const lane = this.geneLaneModels
      return (
        lane &&
        withColorValue(
          this.namedGenes(lane.models).map(gene => {
            const refName = self.sessionRefName(gene.refName)
            return refName === gene.refName ? gene : { ...gene, refName }
          }),
          this.geneColorSource,
        )
      )
    },
    // each haplotype's own genes, coloured as the reference's
    get ownGenes() {
      return withColorValue(
        this.namedGenes(self.ownGeneFeatures ?? []),
        this.geneColorSource,
      )
    },
    // the genes on each site off the reference, by its node, coloured as the
    // reference's. The spec's names pick among the genes as annotated, where a
    // site's may be C4A/B
    get siteGenes() {
      const reads = [...(self.siteGeneFeatures ?? NO_SITE_READS)].map(
        ([nodeId, bySample]) =>
          [
            nodeId,
            bySample.map(({ carrier, genes }) => ({
              carrier,
              genes: this.namedGenes([...genes]),
            })),
          ] as const,
      )
      return new Map(
        [...siteGenes(new Map(reads), this.geneFeatures)].map(
          ([nodeId, held]) => {
            const genes = withColorValue(
              held.map(h => h.gene),
              this.geneColorSource,
            )
            return [
              nodeId,
              held.map((h, i) => ({ ...h, gene: genes[i]! })),
            ] as const
          },
        ),
      )
    },
    // the drawn spec's genes, in the colour above
    get genesSpec() {
      const { genes } = self.drawnSpec
      const source = this.geneColorSource
      return source
        ? {
            ...genes,
            encoding: { ...genes?.encoding, color: source.channel },
          }
        : genes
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
        ? featuresOnBackbone(
            geneFeatures,
            backbone,
            self.contigAliases(backbone),
          )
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
    const notDrawn = computed(
      () => {
        const folded = nodesNotDrawn(self.drawnBatch)
        return self.outsideView.size > 0
          ? new Set([...folded, ...self.outsideView])
          : folded
      },
      { equals: sameKeys },
    )
    return {
      get folded() {
        return fold.get().nodes
      },
      // the folded nodes, those left out as outside the view and, with walks
      // lifted, the reference nodes inside a folded site that only the lanes
      // crossing it draw
      get notDrawn() {
        return notDrawn.get()
      },
      get foldedWithin() {
        return fold.get().within
      },
      get skipAlleles() {
        return self.drawnBatch.collapsed?.skipAlleles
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
    // wide as the run's even stroke, and with walks lifted at least as far as
    // their lanes reach, measured at the zoom the drawing was built for. A
    // drawing of another layout, or part way through a morph, lies off these
    // nodes and is not measured
    get nodeInk() {
      const { drawnGraph: graph, nodeById, drawnWalks, layoutResult } = self
      const spec = self.resolvedSpec
      if (!graph || !spec) {
        return undefined
      }
      const axis =
        drawnWalks.length > 0 &&
        !self.morphing &&
        self.settledLayout === layoutResult
          ? self.builtViewport?.view.axis
          : undefined
      return layoutResult && axis
        ? batchInk(
            graph,
            nodeById,
            spec,
            { walks: drawnWalks },
            self.drawnBatch,
            layoutResult.nodePositions,
            axis,
          )
        : nodeInk(
            graph,
            nodeById,
            spec,
            graph.threadFold ? drawnWalks : 0,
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
    // The samples walk rows or the strip can show, by name, and those with a walk its
    // call disagrees with, longest walk first
    get walkRowSampleChoices() {
      const rows = this.cohortWalkRows?.rows ?? []
      const shown = this.cohortWalkRows ?? self.cutWalkRows
      return {
        samples: [...new Set(shown?.rows.map(r => r.sample))].sort(),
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
        | FileLocation
        | undefined
      return location && locationIsSet(location) ? location : undefined
    },
    // the source track's samples TSV as a spec names its sample table
    get samplesUrl() {
      const location = this.walkRowSamplesTsv
      return location && locationName(location)
    },
    // the source track's samples TSV as core reads a sample table, by name
    get sampleTable() {
      const table = self.walkRowSampleTable
      return table && new Map(table.map(row => [row.name, row]))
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
      const scale = self.tubeMapColorScale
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
        palette: valueTubePalette(walks.map(valueOf), scale),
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
    // The samples or haplotypes the rows keep, in the order `kept` lists
    // them, `lifted` standing for the lifted walks' haplotypes
    get keptRowSamples() {
      const kept = self.statedSpec.rows?.kept
      return kept && kept.length > 0
        ? [
            ...new Set(
              kept.flatMap(name =>
                name === LIFTED ? this.liftedRowHaplotypes : [name],
              ),
            ),
          ]
        : undefined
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
      return self.walkBlocks && self.rowVisitsNeeded && this.walkRowBars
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
    // A lifted strand runs along a deletion as wide as it does along sequence.
    // One that ends in view is an arc; one that runs past the window is level
    // over the exons it skips, and its label says it is none
    get labelsOpenSkips() {
      return this.drawsNodes && !self.layoutResult?.tubeMap
    },
    // The bubbles as halos along their drawn nodes, and none for a bubble
    // the drawing folds whole or leaves out as outside the view. Reads
    // positionsVersion so a dragged node takes its halo with it.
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
      const { folded, foldedWithin, outsideView } = self
      const drawn =
        folded.size + outsideView.size > 0
          ? Object.fromEntries(
              Object.entries(positions).filter(
                ([id]) => !folded.has(id) && !outsideView.has(id),
              ),
            )
          : positions
      return bubbleHalos(self.graph, shown, drawn, self.repeatArrays).filter(
        halo =>
          !halo.nodeIds.every(
            id => foldedWithin.has(id) || outsideView.has(id),
          ),
      )
    },
    // What `reference-position` paints from, which is also what `auto`
    // resolves to on any anchored graph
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
        const own = self.ownGenes
        const genes = [
          ...genesInWindow(self.backboneGenes ?? [], self.viewWindow),
          ...own,
        ]
        const onSites = self.siteGenes
        return self.showGenes &&
          self.drawsNodes &&
          self.graph &&
          (genes.length > 0 || onSites.size > 0) &&
          positions
          ? outlinedCopies(
              [
                ...ownPinsInWindow(
                  genePins(
                    self.graph,
                    genes,
                    positions,
                    self.layoutResult?.stranded,
                  ),
                  new Set(own),
                  self.outsideView,
                ),
                ...siteGenePins(
                  self.graph.nodes,
                  onSites,
                  positions,
                  self.statedSpec.genes?.data?.names
                    ? undefined
                    : self.backboneGenes,
                ).filter(pin =>
                  [...pin.nodeIds].every(id => !self.outsideView.has(id)),
                ),
              ],
              self.fullSpec.genes?.copies,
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
  .views(self => {
    // the settled zoom, by value: a settled pan keeps it, so the outlines
    // below are not rebuilt for one
    const settledAxis = computed(() => self.settledBuildView?.view.axis, {
      equals: (a, b) => a === b || (!!a && !!b && sameAxis(a, b)),
    })
    // how wide each node with an exon is drawn, by value: a pan's rebuild
    // measures the same widths, and the outlines are not rebuilt for it
    const exonHalfWidths = computed(
      () => {
        const ink = self.nodeInk
        return new Map(
          self.genePins.flatMap(pin =>
            pin.exonsByNode.map(({ nodeId }): [string, number] => [
              nodeId,
              ink?.halfWidthPx(nodeId) ?? 0,
            ]),
          ),
        )
      },
      {
        equals: (a, b) =>
          a.size === b.size && [...a].every(([id, px]) => b.get(id) === px),
      },
    )
    return {
      // the genes' colours, or undefined where the outlines are gold
      get geneColors() {
        const spec = self.resolvedSpec
        return spec
          ? geneColors({ ...spec, genes: self.genesSpec }, !!self.walkLift)
          : undefined
      },
      // Each exon's stretch of drawn node, in layout units, so a pan does not
      // rebuild them; at the settled zoom, exons closer than their outline is
      // wide are outlined as one and one shorter is lengthened to that width,
      // a capsule, as its round caps would draw a ring. An open bubble rings
      // only its own exons
      // genes.encoding's line and opacity for the exon outlines
      get exonOutlineStyle() {
        return exonOutlineStyle(self.fullSpec.genes)
      },
      get exonOutlines() {
        const { genePins, walkLift } = self
        const halfWidths = exonHalfWidths.get()
        const focus = walkLift ? undefined : self.openBubbleFocus
        const pins = focus
          ? genePins.map(pin => ({
              ...pin,
              exonsByNode: pin.exonsByNode.filter(e =>
                focus.nodeIds.has(e.nodeId),
              ),
            }))
          : genePins
        const axis = settledAxis.get()
        const layout = self.layoutResult
        // a site drawn as a capsule or an arch is drawn larger than its scale,
        // so its exons are not outlined along it
        const kept = layout?.kept
        const notOutlined = kept
          ? new Set([
              ...self.notDrawn,
              ...Object.keys(kept.capsules),
              ...kept.arches,
            ])
          : self.notDrawn
        let minX = Infinity
        let maxX = -Infinity
        for (const points of Object.values(layout?.nodePositions ?? {})) {
          for (const { x } of points) {
            minX = Math.min(minX, x)
            maxX = Math.max(maxX, x)
          }
        }
        return exonStretches(
          pins,
          id => halfWidths.get(id) ?? 0,
          walkLift,
          undefined,
          notOutlined,
          axis,
          this.exonOutlineStyle.linePx,
          // the px the drawing spans, over which the genes are told apart
          axis && maxX > minX ? (maxX - minX) * axis.scaleX : undefined,
        )
      },
      // under threads.mark 'line', the lifted walks' lines and casings over
      // the exon outlines, which the outlines are cut along so the lines run
      // on unbroken over them
      get exonCuts() {
        const axis = settledAxis.get()
        return axis
          ? exonCuts(
              self.settledBatch,
              this.exonOutlines,
              axis,
              undefined,
              this.exonOutlineStyle.linePx,
            )
          : []
      },
    }
  })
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
    // Whether nodes take their scheme's colour: the drawing's own, or a tube
    // map's boxes. Walk rows draw bars with a key of their own.
    get paintsNodeColors() {
      return self.drawsNodes || !!self.layoutResult?.tubeMap
    },
    // Each tube map box in its node's colour, where the scheme paints one
    get tubeMapNodeColors() {
      const graph = self.drawnGraph
      const spec = self.resolvedSpec
      return self.layoutResult?.tubeMap && graph && spec
        ? tubeMapNodeColors(graph, spec)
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
    // fades it with the rest. A tube of a route is each walk it bundles.
    fadeUnhovered(
      colors: readonly string[],
      paths: readonly { name: string; members?: readonly string[] }[],
      kept?: string,
    ) {
      const hovered = new Set(self.hoveredRowWalks)
      const walks = new Set(self.hoveredRowWalks.map(w => pathOrigin(w).name))
      return hovered.size > 0
        ? colors.map((color, i) => {
            const name = paths[i]?.name ?? ''
            return hovered.has(name) ||
              paths[i]?.members?.some(m => walks.has(pathOrigin(m).name)) ||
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
    // The drawn node a node of the cut is in: the box of a tube map that
    // folded it or merged it into a run, and else itself. A split tube map merges each
    // panel's runs apart, so there it stays the cut's node, whose box each
    // panel finds.
    boxDrawing(nodeId: string | null) {
      const drawing = self.layoutResult?.tubeMapPanels
        ? undefined
        : self.layoutResult?.tubeMap
      return nodeId !== null && drawing
        ? (boxOf(drawing, drawing.fold?.foldedInto.get(nodeId) ?? nodeId) ??
            nodeId)
        : nodeId
    },
    // The cut, and the nodes of it a drawn node stands for: those a tube map
    // merged or folded into its box, and else itself. Not the fold's graph,
    // where a walk's bp past a variant folded away are off by its length.
    nodeMembers(
      node: GraphNode,
      drawing: TubeMapDrawing | undefined = self.layoutResult?.tubeMap,
    ) {
      const graph = self.awaitsLayout ? self.laidOutGraph : self.graph
      const boxed = drawing?.members.get(node.id) ?? [node.id]
      const folded = drawing?.fold?.members
      const ids = boxed.flatMap(id => folded?.get(id) ?? [id])
      const byId = graph && nodeMapOf(graph)
      const held = ids.flatMap(id => byId?.get(id) ?? [])
      return { graph, members: held.length > 0 ? held : [node] }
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
        : self.drawPaths && self.drawsNodes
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
      const region = self.axisRegion
      const span = this.hoveredSpan
      return region && span && self.chosenHover !== 'off'
        ? {
            refName: region.refName,
            assemblyName: region.assemblyName,
            ...span,
          }
        : undefined
    },
    // the bubble the leader line follows (see bubbleLeader)
    get leaderBubble() {
      return leaderBubble(self)
    },
    // the bubbles pinnedLeaders name, each with its pin; a pin that finds no
    // bubble in this cut is kept with none, for the key to report
    get pinnedLeaderBubbles() {
      return pinnedBubbles(
        self.pinnedLeaders,
        self.bubbles,
        self.graphRegion?.refName,
      )
    },
    // ...and their spans, for every linear view of the graph's assembly to
    // outline, whatever the pointer does
    get pinnedHighlights() {
      const region = self.axisRegion
      return region
        ? this.pinnedLeaderBubbles.flatMap(({ pin, bubble }) =>
            bubble && pin.outline !== false
              ? [
                  {
                    refName: region.refName,
                    assemblyName: region.assemblyName,
                    start: bubble.start,
                    end: bubble.end,
                    label: pin.label,
                  },
                ]
              : [],
          )
        : []
    },
    // ...and the hovered or selected bubble's span, for every linear view of
    // the graph's assembly to band. Not session state: a hover or selection
    // must never be saved. With hover off, leaderBubble follows the
    // selection alone.
    get leaderHighlight() {
      const region = self.axisRegion
      const bubble = this.leaderBubble
      return region && bubble && !bubble.offReference
        ? {
            refName: region.refName,
            assemblyName: region.assemblyName,
            start: bubble.start,
            end: bubble.end,
          }
        : undefined
    },
  }))
