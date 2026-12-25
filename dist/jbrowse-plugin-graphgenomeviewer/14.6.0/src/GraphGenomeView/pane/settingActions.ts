import { loadingText } from '@jbrowse/bandage-core/abridgedKey'
import { foldedCut } from '@jbrowse/bandage-core/foldedCut'
import { widthAt } from '@jbrowse/bandage-core/grammar/channels'
import {
  LINK_WIDTH_PRESETS,
  NODE_COLOR_PRESETS,
  NODE_WIDTH_PRESETS,
} from '@jbrowse/bandage-core/grammar/presets'
import { walkSpecOf } from '@jbrowse/bandage-core/grammar/resolve'
import {
  nodeHoverName,
  placeholderWalk,
  regionLabel,
} from '@jbrowse/bandage-core/hoverText'
import { segmentAt } from '@jbrowse/bandage-core/layout/walkStrip'
import { THREAD_CONTIG_THICKNESS } from '@jbrowse/bandage-core/nodeWidths'
import { panSNHaplotype, panSNSample } from '@jbrowse/bandage-core/pansn'
import { anchorFromPaths } from '@jbrowse/bandage-core/pathAnchoring'
import { clampZoom } from '@jbrowse/bandage-core/pipeline'
import { zoomAbout } from '@jbrowse/bandage-core/viewport'
import { getSession, isSessionModelWithWidgets } from '@jbrowse/core/util'
import { addDisposer, isAlive } from '@jbrowse/mobx-state-tree'
import { autorun } from 'mobx'

import {
  MERGE,
  THREADS,
  foldOf,
  ggvDefaults,
  isBoxMode,
  statedThickness,
  stepsInOrder,
  transformWith,
} from '../../graphSpec/hostSpec'
import { specAt } from '../../graphSpec/specPath'
import {
  nodeOwnLocation,
  nodeVisitFields,
} from '../../launchFromGraph/contributors'
import { liveViewIds } from '../../launchFromGraph/linearViewTarget'
import { BANDS } from '../../sitesDrawn'
import { LIFTED } from './graphViews'
import { keepInView, onScreen } from './keepInView'
import {
  blendInto,
  canMorph,
  morphStarts,
  motionAllowed,
  routeStarts,
  runMorph,
} from './morph'
import { VIEWPORT_DEBOUNCE_MS, dependOn, forceLayouts } from './paneBase'
import { withTubeMapViews } from './tubeMapViews'

import type { GraphDrawing } from '../../graphDrawing'
import type { SpecPath } from '../../graphSpec/specPath'
import type { LinksDrawn } from '../../linksDrawn'
import type { SiteWidthField } from '../../sitesDrawn'
import type { HoverHighlight } from '../hoverHighlight'
import type { WalkRowGroupBy } from '../walkRowGroups'
import type { ScreenTransform } from './keepInView'
import type { MorphEntering } from './morph'
import type { BuildView, HoverReadout, HoveredTube } from './paneBase'
import type { BubbleSpread } from '@jbrowse/bandage-core/bubbleSpreads'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { FacetSetting } from '@jbrowse/bandage-core/facetGrid'
import type { FoldedCut } from '@jbrowse/bandage-core/foldedCut'
import type {
  FoldStep,
  GraphData,
  SiteSpan,
  TransformStep,
  WalkColorField,
} from '@jbrowse/bandage-core/grammar/spec'
import type { LayoutEngineKind } from '@jbrowse/bandage-core/layoutEngines'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { RenderBatch } from '@jbrowse/bandage-core/renderer/types'
import type { LayoutResult } from '@jbrowse/bandage-core/types'
import type { WalkLayer, WalkScheme } from '@jbrowse/bandage-core/walkEncoding'

const ROW_HOVER_SETTLE_MS = 80

const WIDTH_PATHS = [
  ['nodes', 'encoding', 'strokeWidth'],
  ['links', 'encoding', 'strokeWidth'],
] as const

export const withSettingActions = withTubeMapViews
  .actions(self => ({
    showFold(cut: FoldedCut) {
      self.cutGraph = cut.graph
      self.graph = self.stepped(cut.graph)
      self.foldedBelowBp = cut.foldedBelowBp
      self.foldRefusal = cut.foldRefusal
      self.threadEvents = cut.threadEvents
      self.unfoldedGraph = cut.unfoldedGraph
      self.cutWalks = cut.cutWalks
    },
  }))
  .actions(() => ({
    // each host overrides: a view writes its spec, a track display its
    // config, whose slots nest as the spec does. `undefined` unsets the
    // setting. Its own block, so the setters below reach the override
    // through `self`
    writeSpec(_path: SpecPath, _value: unknown) {},
  }))
  .actions(self => ({
    // A pan or zoom never leaves the drawing wholly off screen, where
    // nothing says which way it went. A host's x is its own.
    keepDrawingInView() {
      const bounds = self.layoutBounds
      const view = self.viewBox
      if (
        !bounds ||
        self.viewportOwner === 'fit' ||
        !self.paneMeasured ||
        view.width <= 0 ||
        view.height <= 0
      ) {
        return
      }
      const t = keepInView(bounds, self, view)
      if (self.viewportOwner !== 'host') {
        self.translateX = t.translateX
      }
      self.translateY = t.translateY
    },
  }))
  .actions(self => ({
    // A node colour preset. Auto and a colour by position keep the
    // reference span a colour states, so a pick between the two holds it.
    setNodeColor(value: string) {
      const preset = NODE_COLOR_PRESETS.find(p => p.value === value)
      const domain = self.statedColorDomain
      const span = domain && { domainMin: domain.start, domainMax: domain.end }
      const channel = preset?.channel
      self.writeSpec(
        ['nodes', 'encoding', 'color'],
        span && value === 'auto'
          ? { scale: span }
          : span && channel?.field === 'position'
            ? { ...channel, scale: { ...channel.scale, ...span } }
            : channel,
      )
    },
  }))
  .actions(self => ({
    setError(error: unknown) {
      self.error = error
      self.isLoading = false
      self.statusMessage = ''
    },
    finishLoading() {
      self.isLoading = false
      self.statusMessage = ''
    },
    // A Load says it is loading its haplotype until its drawing lands,
    // whatever stage of the load is running, less the ellipsis the status
    // line draws after every message
    setStatusMessage(message: string) {
      self.statusMessage =
        message === '' || self.loadingInFull === undefined
          ? message
          : loadingText(self.loadingInFull).replace(/…$/, '')
    },
    setFetchMs(ms: number) {
      self.lastFetchMs = ms
    },
    setLayoutMs(ms: number) {
      self.lastLayoutMs = ms
    },
    setGeometryMetrics(ms: number, batch: RenderBatch, view: BuildView) {
      self.lastGeometryMs = ms
      self.lastGeometryStrokeCount = batch.nodeStrokes.length
      self.builtViewport = { view }
      self.drawnBatch = batch
      if (!self.morphing) {
        self.settledBatch = batch
        self.settledLayout = self.layoutResult
      }
    },
    setMorphing(morphing: boolean) {
      self.morphing = morphing
      if (!morphing) {
        self.settledBatch = self.drawnBatch
        self.settledLayout = self.layoutResult
      }
    },
    markPainted() {
      self.paintedViewport = self.builtViewport
    },
    setLayoutQuality(quality: number) {
      self.writeSpec(['layout', 'quality'], quality)
    },
    setLayoutEngine(engine: LayoutEngineKind) {
      self.writeSpec(['layout', 'engine'], engine)
    },
    setLinearLayout(linear: boolean) {
      self.writeSpec(['layout', 'linear'], linear || undefined)
    },
    // A tube map keeps the fold, `auto` folding as its width needs, and
    // merges its chains; a layout drawing nodes folds to threads unless the
    // spec folds otherwise, and merges none
    setLayoutMode(mode: LayoutModeValue) {
      const stated = self.statedSpec
      const fold = foldOf(stated)
      const boxes = isBoxMode(mode)
      const fromBoxes = isBoxMode(self.chosenLayoutMode)
      if (boxes && !fromBoxes) {
        self.nodeLayoutTransform = stated.transform
        this.writeTransform(
          stepsInOrder([
            ...(stated.transform ?? []).filter(step => step.type !== 'merge'),
            MERGE,
          ]),
        )
      }
      self.writeSpec(['layout', 'mode'], mode)
      if (fromBoxes && !boxes) {
        this.writeTransform(
          self.nodeLayoutTransform ??
            stepsInOrder(
              transformWith(stated.transform, fold ?? THREADS).filter(
                step => step.type !== 'merge',
              ),
            ),
        )
        self.nodeLayoutTransform = undefined
      }
    },
    setBubbleSpread(spread: BubbleSpread) {
      self.writeSpec(['layout', 'spread'], spread)
    },
    setLinks(links: LinksDrawn) {
      self.writeSpec(['data', 'links'], links)
    },
    writeTransform(transform: readonly TransformStep[]) {
      self.writeSpec(['transform'], transform)
    },
    // the fold step as `fold` says, the transform's other steps kept
    writeFold(fold: FoldStep | undefined) {
      this.writeTransform(transformWith(self.statedSpec.transform, fold))
    },
    setSitesOpen(open: boolean) {
      const fold = foldOf(self.statedSpec)
      if (fold) {
        const { sites: _was, ...rest } = fold
        this.writeFold(open ? { ...rest, sites: 'open' } : rest)
      }
    },
    // a collapsed site opened, or an opened one collapsed again
    toggleSite(site: { leaves: number; rejoins: number }) {
      const fold = foldOf(self.statedSpec)
      const same = (open: SiteSpan) =>
        open.leaves === site.leaves && open.rejoins === site.rejoins
      const open = self.openSites.some(same)
        ? self.openSites.filter(o => !same(o))
        : [...self.openSites, { leaves: site.leaves, rejoins: site.rejoins }]
      if (fold) {
        const { sites: _was, ...rest } = fold
        this.writeFold(open.length > 0 ? { ...rest, sites: open } : rest)
      }
    },
    // The fold to threads or none, and each width a drawing takes by default
    // where the spec states the other drawing's
    setDrawing(drawing: GraphDrawing) {
      const stated = self.statedSpec
      const threads = drawing === 'threads'
      const mode = self.chosenLayoutMode
      const was = ggvDefaults(mode, threads)
      const now = ggvDefaults(mode, !threads)
      this.writeFold(threads ? (foldOf(stated) ?? THREADS) : undefined)
      for (const path of WIDTH_PATHS) {
        if (
          JSON.stringify(specAt(stated, path)) ===
          JSON.stringify(specAt(was, path))
        ) {
          self.writeSpec(path, specAt(now, path))
        }
      }
    },
    // the bp a tube map folds variants under, or `auto`, the fold step's
    // threshold; None drops the step
    setTubeMapFold(bp: number | 'auto') {
      this.writeFold(
        bp === 'auto' || bp > 0
          ? { ...THREADS, ...foldOf(self.statedSpec), threshold: bp }
          : undefined,
      )
    },
    // the site band's width field, haplotypes or reaching, keeping its ticks
    setSiteWidth(field: SiteWidthField) {
      const preset = BANDS.find(option => option.value === field)?.site
      self.writeSpec(['sites', 'encoding'], preset)
    },
    setRepeatNames(on: boolean) {
      // switched on again, a source that failed to say which it names is
      // asked again
      if (on && self.namedHaplotypes && !self.namedHaplotypes.haplotypes) {
        self.namedHaplotypes = undefined
      }
      self.writeSpec(['labels', 'repeats', 'show'], on)
    },
    // on by default, so only switching them off is stated
    setTubeArrows(on: boolean) {
      self.writeSpec(['tubes', 'arrows', 'show'], on ? undefined : false)
    },
    setLengthTicks(on: boolean) {
      self.writeSpec(['sites', 'ticks', 'show'], on || undefined)
    },
    setHover(hover: HoverHighlight) {
      self.writeSpec(['hover'], hover)
      if (self.hoveredEdge !== null && !self.hoversLink(self.hoveredEdge)) {
        self.hoveredEdge = null
      }
    },
    setReferencePath(name: string) {
      self.writeSpec(['data', 'reference'], name || undefined)
    },
    // Re-anchor in place rather than re-parsing: the coordinate walk is
    // already recorded on the graph, and only which path counts as rank 0
    // changes. An rGFA is left alone — its coordinates are not derived.
    // A graph with walks is re-anchored before its fold and folded again, so
    // a refusal is the new reference's
    anchorOnReferencePath() {
      const shown = self.graph
      const graph = self.unfoldedGraph ?? self.cutGraph
      const anchored =
        graph?.anchoredBy === 'paths'
          ? anchorFromPaths(
              graph,
              self.referencePath ||
                self.loadedReferencePath ||
                self.graphRegion?.assemblyName,
            )
          : graph
      if (graph && anchored && anchored.referencePath !== graph.referencePath) {
        // reads name the cut's own nodes, so a graph drawing them is whole;
        // one in a layout that draws none folds, and keeps them on the whole
        const folds = self.modeDrawsNodes
          ? { ...anchored, reads: undefined }
          : anchored
        const cut = foldedCut(
          folds,
          folds.reads ? 0 : self.cutFoldBelowBp,
          self.foldOptions,
        )
        if (cut.graph === folds) {
          forceLayouts.inherit(graph, folds)
        }
        self.showFold({ ...cut, unfoldedGraph: cut.unfoldedGraph && anchored })
      }
      return self.graph !== shown
    },
    // The graph's walks folded as the layout now chosen folds them, for a
    // graph that is not cut again: at the bp the spec states in a layout
    // drawing nodes, and whole in one drawing each walk, as a tube map does,
    // which alone draws the reads kept on the whole graph. The merge and
    // unstrand steps run again, a tube map having none.
    refold() {
      const whole = self.unfoldedGraph ?? self.cutGraph
      const belowBp = self.statedCutFoldBp ?? 0
      if (whole?.paths?.length && belowBp !== self.cutFoldBelowBp) {
        self.cutFoldBelowBp = belowBp
        const cut =
          belowBp > 0
            ? foldedCut(
                { ...whole, reads: undefined },
                belowBp,
                self.foldOptions,
              )
            : foldedCut(whole, 0, self.foldOptions)
        self.showFold({
          ...cut,
          unfoldedGraph: cut.unfoldedGraph && whole,
        })
      } else if (self.cutGraph) {
        self.graph = self.stepped(self.cutGraph)
      }
    },
    // a part drawn or not, as its `show` says
    setShown(part: SpecPath, on: boolean) {
      self.writeSpec([...part, 'show'], on)
    },
    setShowPerf(show: boolean) {
      self.showPerf = show
    },
    setMaxGraphNodes(limit: number) {
      self.writeSpec(['data', 'limits', 'nodes'], limit)
    },
    setMaxRegionBp(bp: number) {
      self.writeSpec(['data', 'limits', 'bp'], bp)
    },
    setSubgraphHaplotypes(haplotypes: readonly string[] | undefined) {
      self.writeSpec(['data', 'haplotypes'], haplotypes)
    },
    setSubgraphHops(hops: number) {
      self.writeSpec(['data', 'hops'], hops)
    },
    setUnabridged(unabridged: GraphData['unabridged']) {
      self.writeSpec(['data', 'unabridged'], unabridged)
    },
    // A width preset, at the thickness the spec states, or where it states
    // none the thick threads' that core draws walks folded to threads at
    setNodeWidth(value: string) {
      const channel = NODE_WIDTH_PRESETS.find(p => p.value === value)?.channel
      const threaded =
        self.statedSpec.nodes?.encoding?.strokeWidth === undefined &&
        !!foldOf(self.statedSpec) &&
        self.foldRefusal === undefined &&
        !!(self.unfoldedGraph ?? self.graph)?.paths?.length
      self.writeSpec(
        ['nodes', 'encoding', 'strokeWidth'],
        channel &&
          widthAt(
            channel,
            threaded
              ? THREAD_CONTIG_THICKNESS
              : statedThickness(self.statedSpec),
          ),
      )
    },
    setLinkWidth(value: string) {
      self.writeSpec(
        ['links', 'encoding', 'strokeWidth'],
        LINK_WIDTH_PRESETS.find(p => p.value === value)?.channel,
      )
    },
    // a tube per haplotype, grouped by route under sort, or one per route
    // under stat
    setTubeRoutes({ stat, sort }: { stat?: 'route'; sort?: 'route' }) {
      self.writeSpec(['tubes', 'stat'], stat)
      self.writeSpec(['tubes', 'sort'], sort)
    },
    setTubeMapColorBy(field: string) {
      self.writeSpec(
        ['tubes', 'encoding', 'color'],
        field ? { field } : undefined,
      )
    },
    setGeneTrackId(trackId: string) {
      self.writeSpec(['genes', 'data', 'track'], trackId || undefined)
    },
    setRepeatTrackId(trackId: string) {
      self.writeSpec(['repeats', 'data', 'track'], trackId || undefined)
    },
    setRepeatKey(key: string) {
      self.writeSpec(['repeats', 'key'], key || undefined)
    },
    setWalkLayers(walks: readonly WalkLayer[]) {
      self.writeSpec(
        ['walks'],
        walks.length > 0 ? walks.map(walkSpecOf) : undefined,
      )
    },
    // Lift the walks named, in that order, keeping the colour any of them
    // already had
    liftWalks(names: string[]) {
      const had = new Map(self.walkLayers.map(l => [l.walk, l]))
      this.setWalkLayers(names.map(walk => had.get(walk) ?? { walk }))
    },
    // A picker's set, which lists only this cut's walks: the lifted walks it
    // cannot show keep their layers for when a cut has them again
    liftAmongChoices(names: string[]) {
      const shown = new Set(self.walkChoices.map(c => c.name))
      this.liftWalks([
        ...names,
        ...self.walkLayers.map(l => l.walk).filter(walk => !shown.has(walk)),
      ])
    },
    // The field the panels split on; a change of field drops the order
    // written for the old one and keeps the column count
    // Panels off clears only panels, leaving a walk-row grouping the facet
    // holds instead
    setFacet(field: FacetSetting['field']) {
      const facet = self.facetSetting
      if (field === '') {
        if (facet.field !== '') {
          self.writeSpec(['facet'], undefined)
        }
      } else {
        self.writeSpec(['facet'], {
          field,
          ...(field === facet.field && facet.sort.length > 0
            ? { sort: facet.sort }
            : {}),
          ...(facet.columns === undefined ? {} : { columns: facet.columns }),
        })
      }
    },
    toggleWalk(walk: string) {
      const layers = self.walkLayers
      this.setWalkLayers(
        layers.some(l => l.walk === walk)
          ? layers.filter(l => l.walk !== walk)
          : [...layers, { walk }],
      )
    },
    // A lifted walk's colour field or scheme, as the grammar spells them; a
    // rainbow stays only beside position
    setWalkColor(
      walk: string,
      { field, scheme }: { field?: WalkColorField; scheme?: WalkScheme },
    ) {
      self.writeSpec(
        ['walks'],
        (self.statedSpec.walks ?? []).map(w => {
          const color = w.encoding?.color ?? {}
          const nextField = field ?? color.field
          const stated = scheme ?? color.scale?.scheme
          const kept =
            stated === 'rainbow' && nextField !== 'position'
              ? undefined
              : stated
          return w.name === walk
            ? {
                ...w,
                encoding: {
                  color: {
                    ...(nextField ? { field: nextField } : {}),
                    ...(kept
                      ? { scale: { ...color.scale, scheme: kept } }
                      : {}),
                  },
                },
              }
            : w
        }),
      )
    },
    // Each lifted walk shaded along its own length, or each one flat colour
    shadeWalksAlong(along: boolean) {
      this.setWalkLayers(
        self.walkLayers.map(l => ({
          ...l,
          color: { ...l.color, field: along ? 'progress' : 'walk' },
        })),
      )
    },
    setWalkRowSamples(samples: string[] | 'lifted' | undefined) {
      self.writeSpec(
        ['rows', 'kept'],
        samples === 'lifted' ? [LIFTED] : samples,
      )
    },
    setWalkRowOrder(order: 'shared' | undefined) {
      self.writeSpec(['rows', 'sort'], order)
    },
    setWalkRowGroupBy(groupBy: WalkRowGroupBy | undefined) {
      if (groupBy || self.walkRowGroupBy) {
        self.writeSpec(['facet'], groupBy)
      }
    },
    // Pair with a linear view for the hover sync, without ever repointing an
    // existing pairing: a graph launched *from* an LGV is already paired with
    // it, and stealing that would break the sync the user came in on. So a
    // launch out of the graph only claims the slot when it is empty.
    //
    // A slot naming a view that has been closed is empty too. Held, the view
    // the graph opened next never got its hover, since a highlight is drawn
    // only in the paired view.
    pairWithLinearView(viewId: string) {
      const paired = self.connectedViewId
      const stillOpen =
        paired !== undefined &&
        liveViewIds([...getSession(self).views]).has(paired)
      if (!stillOpen) {
        self.connectedViewId = viewId
      }
    },
    setHoveredNode(nodeId: string | null, at?: { x: number; y: number }) {
      self.hoveredNode = nodeId
      self.hoveredAt = nodeId === null ? null : (at ?? null)
    },
    setHoveredPanel(panel: number | null) {
      self.hoveredPanel = panel
    },
    setHoveredTube(tube: HoveredTube | null) {
      const was = self.hoveredTube
      if (tube?.track !== was?.track || tube?.mismatch !== was?.mismatch) {
        self.hoveredTube = tube
      }
    },
    applyHoveredRowWalks(walks: string[]) {
      if (walks.join('\n') !== self.hoveredRowWalks.join('\n')) {
        self.hoveredRowWalks = walks
      }
    },
    setHoveredWalkRow(name: string | null) {
      self.hoveredWalkRow = name
    },
    setHoveredBubble(bubble: MinigraphBubble | null) {
      self.hoveredBubble = bubble
    },
    setHoveredChip(chip: HoverReadout | undefined) {
      const was = self.hoveredChip
      if (was?.label !== chip?.label || was?.readout !== chip?.readout) {
        self.hoveredChip = chip
      }
    },
    setPointerInPane(inside: boolean) {
      self.pointerInPane = inside
    },
    setWalkStrip(show: boolean) {
      this.setShown(['rows'], show)
      self.stripHover = null
    },
    // The pointer over the strip: the node under it becomes the hovered
    // node, so the drawing, the tooltip and a linked linear view follow
    setStripHover(hover: { row: string; offset: number } | null) {
      self.stripHover = hover
      const bars = self.walkStripRows
      const frame = self.walkStripFrame
      const row =
        hover && bars
          ? [bars.reference, ...bars.rows].find(r => r.name === hover.row)
          : undefined
      const read = self.walkStripGraph
      const node =
        row && frame && read
          ? segmentAt(read, row, hover!.offset, frame.scaleX)
          : undefined
      self.hoveredNode =
        node === undefined ? null : (self.walkStripHolders?.get(node) ?? null)
    },
    setAnsweredKeyFloor(floor: number) {
      self.answeredKeyFloor = floor
    },
    setKeyShapeOf(shapeOf: () => string) {
      self.keyShapeOf = shapeOf
    },
    setFacetKeyHeight(height: number) {
      if (height !== self.facetKeyHeight) {
        self.facetKeyHeight = height
      }
    },
    setKeyControlsSize(size: { width: number; height: number }) {
      if (
        size.width !== self.keyControlsSize.width ||
        size.height !== self.keyControlsSize.height
      ) {
        self.keyControlsSize = size
      }
    },
    setFullKeyHeight(height: number) {
      self.fullKeyHeight = height
      self.fullKeyFrame = Math.max(self.fullKeyFrame, height)
    },
    setLegendSize(size: { width: number; height: number }, shape?: string) {
      if (shape !== undefined) {
        self.measuredKeyShape = shape
      }
      if (
        size.width !== self.legendSize.width ||
        size.height !== self.legendSize.height
      ) {
        self.legendSize = size
      }
      // within one fit the frame only grows: the key of a drawing fitted
      // beside it can lose a mark at the new scale, and shrinking the frame
      // would move the fit back and forth
      const frame = self.keyFrame
      const next =
        !frame || self.viewportOwner !== 'fit'
          ? size
          : {
              width: Math.max(frame.width, size.width),
              height: Math.max(frame.height, size.height),
            }
      if (
        !frame ||
        (!self.keyFrameHeld &&
          (next.width !== frame.width || next.height !== frame.height))
      ) {
        self.keyFrame = next
      }
    },
    setKeyFrameHeld(held: boolean) {
      self.keyFrameHeld = held
    },
    resetKeyFrame() {
      self.keyFrame = undefined
      self.fullKeyFrame = self.fullKeyHeight
    },
    setHoveredEdge(edgeIdx: number | null) {
      self.hoveredEdge =
        edgeIdx !== null && self.hoversLink(edgeIdx) ? edgeIdx : null
    },
    setSelectedNode(nodeId: string | null) {
      self.selectedNode = nodeId
    },
    setDraggingNode(nodeId: string | null) {
      self.draggingNode = nodeId
    },
    setPanning(panning: boolean) {
      self.isPanning = panning
    },
    stopDragging() {
      self.draggingNode = null
      self.isPanning = false
    },
    clearHover() {
      self.hoveredChip = undefined
      self.hoveredNode = null
      self.hoveredAt = null
      self.hoveredTube = null
      self.hoveredPanel = null
      self.hoveredWalkRow = null
      self.hoveredBubble = null
      self.hoveredEdge = null
    },
    // Everything that names a part of the current graph. Reset when the graph
    // is replaced, and by clearGraph.
    clearInteractionState() {
      this.clearHover()
      self.hoveredRowWalks = []
      self.stripHover = null
      self.selectedNode = null
      self.draggingNode = null
      self.isPanning = false
    },
    showNodeDetails(nodeId: string) {
      const node = self.nodeById?.get(nodeId)
      if (node) {
        const session = getSession(self)
        const region = self.axisRegion
        // refName/start/end are what makes the widget show a location rather
        // than a bare id, and they are the same span the linear view
        // highlights on hover.
        const span = region ? self.nodeSpan(nodeId) : undefined
        const name = nodeHoverName(self.graph, node)
        const walk = placeholderWalk(node)
        const own = nodeOwnLocation(node)
        const { graph, members } = self.nodeMembers(node)
        if (isSessionModelWithWidgets(session) && walk !== undefined) {
          session.showWidget(
            session.addWidget('HollowWalkWidget', 'hollowWalk', {
              pane: self.id,
              walk,
              bp: node.length,
              place: own && regionLabel(own),
            }),
          )
        } else if (isSessionModelWithWidgets(session)) {
          session.showWidget(
            session.addWidget('BaseFeatureWidget', 'baseFeature', {
              featureData: {
                uniqueId: node.id,
                ...(name === undefined ? {} : { id: node.id, name }),
                length: node.length,
                depth: node.depth,
                rank: node.stable?.rank,
                stableName: node.stable?.refName,
                // The assembly that contributed this segment, split off the
                // stable name. On an HPRC graph this is the only thing that
                // says which of 400-odd haplotypes an allele came from.
                contributingAssembly:
                  node.stable && panSNSample(node.stable.refName),
                // and the haplotype, where the graph's names state one:
                // the assembly to load to open this node on its own
                // coordinates
                contributingHaplotype:
                  node.stable && panSNHaplotype(node.stable.refName),
                // Every haplotype whose path visits it, which only a path
                // GFA records. Absent on an rGFA, where
                // `contributingAssembly` is the first-seen assembly alone.
                sampleCount: node.samples?.length,
                samples: node.samples,
                ...(graph ? nodeVisitFields(graph, node, members) : {}),
                ...(region && span
                  ? {
                      refName: region.refName,
                      assemblyName: region.assemblyName,
                      start: span.start,
                      end: span.end,
                    }
                  : {}),
              },
            }),
          )
        }
      }
    },

    // A gesture on a hosted graph moves the linear view, and the frame
    // clock brings x back here; y stays the pane's own.
    setTransform(s: number, tx: number, ty: number) {
      const { host } = self
      if (self.viewportOwner === 'host' && host) {
        host.horizontalScroll(self.translateX - tx)
      } else {
        self.viewportOwner = 'user'
        self.scale = clampZoom(s)
        self.translateX = tx
      }
      self.translateY = ty
      self.keepDrawingInView()
    },
    zoom(factor: number, centerX: number, centerY: number) {
      const { host } = self
      if (self.viewportOwner === 'host' && host) {
        host.zoomTo(host.bpPerPx / factor, centerX)
        return
      }
      self.viewportOwner = 'user'
      const t = zoomAbout(self, factor, centerX, centerY, self.pixelRows)
      self.scale = t.scale
      self.translateX = t.translateX
      self.translateY = t.translateY
      self.keepDrawingInView()
    },
    settleBuildView() {
      self.settledBuildView = {
        view: self.liveBuildView,
        layout: self.layoutResult,
      }
    },
    // The positions themselves moved, as opposed to the window onto them.
    setPositionsDirty() {
      self.positionsVersion++
    },
    // one frame of a morph: the positions moved in place, and what it brings
    // in has faded in this far, in one rebuild
    setMorphFrame(entering: MorphEntering | undefined) {
      self.morphEntering = entering
      self.positionsVersion++
    },
    zoomToFit() {
      // A host owns x, so a fit while hosted places the rows only.
      if (self.viewportOwner === 'host') {
        const y = self.hostTranslateY
        if (y !== undefined) {
          self.translateY = y
        }
        return
      }
      // Nothing to fit into before the canvas is measured. The fit autorun
      // runs again once width lands, so skipping beats persisting a negative
      // scale into the session snapshot.
      const fit = self.fittedTransform
      if (fit) {
        self.scale = fit.scale
        self.translateX = fit.translateX
        self.translateY = fit.translateY
      }
    },
    clearPerfMetrics() {
      self.lastFetchMs = undefined
      self.lastLayoutMs = undefined
      self.lastGeometryMs = undefined
      self.lastGeometryStrokeCount = undefined
      self.builtViewport = undefined
    },
  }))
  .actions(self => {
    let settle: ReturnType<typeof setTimeout> | undefined
    let pending: string | undefined
    return {
      // A lane row's lift rebuilds the drawing (43 ms at 10k nodes), and a
      // sweep down a lane crosses a row every few px, so a move from one row
      // to the next lifts once the pointer has stayed on a row a moment.
      // Entering and leaving the rows apply at once.
      setHoveredRowWalks(walks: string[]) {
        const key = walks.join('\n')
        if (key === pending) {
          return
        }
        clearTimeout(settle)
        pending = undefined
        if (walks.length > 0 && self.hoveredRowWalks.length > 0) {
          pending = key
          settle = setTimeout(() => {
            pending = undefined
            // a hover cleared meanwhile, by a pan, stays cleared
            if (isAlive(self) && self.hoveredRowWalks.length > 0) {
              self.applyHoveredRowWalks(walks)
            }
          }, ROW_HOVER_SETTLE_MS)
        } else {
          self.applyHoveredRowWalks(walks)
        }
      },
    }
  })
  .actions(self => ({
    // The frame clock. Unclamped, since clampZoom's floor is there to keep a
    // scale finite and 1 / bpPerPx already is; clamped, a whole-chromosome
    // window would stop lining up.
    hostTransform(scale: number, translateX: number) {
      const engaging = self.viewportOwner !== 'host'
      if (engaging) {
        self.viewportOwner = 'host'
      }
      self.scale = scale
      self.translateX = translateX
      if (engaging) {
        self.zoomToFit()
      }
    },
    // A new layout under a view the user placed. One that replaces a
    // drawing is fitted unless both are on the reference's bp and some of it
    // is still on screen: a force run or a fresh cut draws in coordinates of
    // its own, where the old transform shows nothing in particular. The
    // first layout after a restored session keeps the saved view, pulled
    // into the pane once its width is known.
    followNewLayout(previous: LayoutResult | undefined) {
      const bounds = self.layoutBounds
      if (self.followsWindow && self.viewportOwner === 'user') {
        self.viewportOwner = 'fit'
      }
      if (
        self.viewportOwner !== 'user' ||
        !bounds ||
        previous === self.layoutResult
      ) {
        return
      }
      const keepsAxis = previous?.referenceAxis === true && self.xIsReferenceBp
      if (
        previous === undefined ||
        (keepsAxis &&
          (!self.paneMeasured || onScreen(bounds, self, self.viewBox)))
      ) {
        self.keepDrawingInView()
      } else {
        self.viewportOwner = 'fit'
        self.zoomToFit()
      }
    },
    // Faceting changes the box the drawing is fitted into, so a drawing the
    // user placed is fitted again; a host keeps its x
    refitView() {
      if (self.viewportOwner === 'user') {
        self.viewportOwner = 'fit'
      }
      self.zoomToFit()
    },
    // A drawing still on the reference stays where the host left it; one
    // whose x no longer means bp, or means another walk's, is refit.
    releaseHost() {
      if (self.viewportOwner === 'host') {
        if (self.xIsReferenceBp && self.axisRegion) {
          self.viewportOwner = 'user'
        } else {
          self.viewportOwner = 'fit'
          self.zoomToFit()
        }
      }
    },
  }))
  .actions(self => {
    let settleTimer: ReturnType<typeof setTimeout> | undefined
    let positionsDirtyFrame = 0

    // A node drag cannot wait — the node only moves on screen when its
    // geometry is rebuilt — but a bump costs a full geometry rebuild plus
    // invalidation of both hit-detection indexes, and mousemove fires in
    // bursts well above the frame rate. Coalescing to the next frame keeps the
    // drag live while bounding that work to once per frame instead of once
    // per event.
    function requestPositionsDirtyFrame() {
      cancelAnimationFrame(positionsDirtyFrame)
      positionsDirtyFrame = requestAnimationFrame(() => {
        if (isAlive(self)) {
          self.setPositionsDirty()
        }
      })
    }

    let morph: { frame: number; finish: () => void } | undefined

    function stopMorph() {
      if (morph) {
        cancelAnimationFrame(morph.frame)
        morph = undefined
      }
      if (isAlive(self) && self.morphing) {
        self.setMorphing(false)
      }
    }

    function finishMorph() {
      const running = morph
      stopMorph()
      running?.finish()
    }

    return {
      // Slides the drawing from what `previous` drew under `before` to the
      // layout just landed, so a re-cut or a relayout reads as one picture
      // moving rather than a jump. Positions move in place as a drag moves
      // them, a frame at a time; anything new grows out of its neighbours.
      morphFrom(previous: LayoutResult | undefined, before: ScreenTransform) {
        const next = self.layoutResult
        // the layout cache handing back the drawing on screen leaves its
        // morph running
        if (previous === next) {
          return
        }
        // The cache keeps the layouts a morph blends in place, so one cut
        // short is still finished, and this one starts from a copy of where
        // it had got to on screen
        const shown =
          morph && previous
            ? structuredClone(previous.nodePositions)
            : previous?.nodePositions
        finishMorph()
        const graph = self.graph
        if (
          !previous ||
          !shown ||
          !next ||
          !graph ||
          !canMorph(previous, next, graph.nodes.length, !!self.facetGrid) ||
          !motionAllowed()
        ) {
          return
        }
        // the fit autorun lands after this action; the start needs its frame
        if (self.viewportOwner === 'fit') {
          self.zoomToFit()
        }
        const routes = next.deletionRoutes ?? {}
        const ends = structuredClone({ nodes: next.nodePositions, routes })
        const nodeStarts = morphStarts(
          shown,
          before,
          next.nodePositions,
          self.screenTransform,
          graph.edges,
        )
        const starts = {
          nodes: nodeStarts,
          routes: routeStarts(routes, graph.edges, nodeStarts, ends.nodes),
        }
        const ids = new Set(
          Object.keys(next.nodePositions).filter(id => !shown[id]),
        )
        const blend = (t: number) => {
          blendInto(next.nodePositions, starts.nodes, ends.nodes, t)
          blendInto(routes, starts.routes, ends.routes, t)
          if (isAlive(self)) {
            self.setMorphFrame(
              t < 1 && ids.size > 0
                ? { layout: next, ids, alpha: t }
                : undefined,
            )
          }
        }
        self.setMorphing(true)
        blend(0)
        morph = runMorph(
          blend,
          () => isAlive(self) && self.layoutResult === next,
          () => {
            morph = undefined
            if (isAlive(self)) {
              self.setMorphing(false)
            }
          },
        )
      },
      finishMorph,
      // Moves the position objects IN PLACE, which is the one thing
      // jbrowse-components' upload invariant says not to do ("per-region
      // upload values must be freshly constructed, never mutated — backends
      // diff by reference identity"), so it is worth saying why this is not
      // that case and what it costs instead.
      //
      // Nothing here diffs by identity: the geometry is rebuilt wholesale and
      // handed over as one batch, so `nodePositions` identity is not a
      // protocol between the model and the backend the way a per-region map
      // is. What identity DOES drive is the fit: the zoom-to-fit autorun and
      // `layoutBounds` — and so `canvasHeight` — key off `layoutResult`, and
      // they mean "a new LAYOUT arrived", not "a node moved". Publishing a
      // fresh positions record per frame of a drag would refit the drawing
      // and resize the pane under the cursor, sixty times a second.
      //
      // So the change is announced by `positionsVersion` instead, and every
      // cache that would otherwise trust identity takes it as a key. The cost
      // of that trade is that the version is a thing to remember: a caller
      // that mutates here and does not bump it gets stale curves, stale hit
      // boxes and stale labels, silently. Everything downstream of it is
      // reached from this one action.
      moveNode(nodeId: string, dx: number, dy: number) {
        finishMorph()
        const positions = self.layoutResult?.nodePositions
        if (positions?.[nodeId]) {
          for (const seg of positions[nodeId]) {
            seg.x += dx
            seg.y += dy
          }
          requestPositionsDirtyFrame()
        }
      },
      // A gesture can wait: the geometry on screen holds while a pan or zoom
      // runs, as the build window carries a pane of overscan all round, so
      // the window settles once the view has rested off it. A new layout and
      // a fit move the view once, and settle it at once.
      afterAttach() {
        addDisposer(self, () => {
          clearTimeout(settleTimer)
        })
        addDisposer(
          self,
          autorun(
            () => {
              // every move of the view restarts the wait, so the window
              // settles once the gesture rests rather than while it runs
              dependOn(self.liveBuildView)
              clearTimeout(settleTimer)
              if (!self.buildViewSettled) {
                if (
                  self.settledBuildView?.layout !== self.layoutResult ||
                  self.viewportOwner === 'fit'
                ) {
                  self.settleBuildView()
                } else {
                  settleTimer = setTimeout(() => {
                    if (isAlive(self)) {
                      self.settleBuildView()
                    }
                  }, VIEWPORT_DEBOUNCE_MS)
                }
              }
            },
            { name: 'GraphBuildViewSettle' },
          ),
        )
      },
    }
  })
