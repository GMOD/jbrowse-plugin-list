import { nodeHoverName } from '@jbrowse/bandage-core/hoverText'
import { segmentAt } from '@jbrowse/bandage-core/layout/walkStrip'
import { anchorFromPaths } from '@jbrowse/bandage-core/pathAnchoring'
import { clampZoom, fittedTranslateY } from '@jbrowse/bandage-core/pipeline'
import { zoomAbout } from '@jbrowse/bandage-core/viewport'
import { getSession, isSessionModelWithWidgets } from '@jbrowse/core/util'
import { addDisposer, isAlive } from '@jbrowse/mobx-state-tree'
import { autorun } from 'mobx'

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
import { nodeOwnLocation } from '../../launchFromGraph/contributors'
import { liveViewIds } from '../../launchFromGraph/linearViewTarget'
import { BANDS } from '../../sitesDrawn'
import { withLayer } from '../graphLayers'
import { colorOfScheme } from '../nodeColor'
import { nodeSizeOf, sizeOf } from '../nodeSize'
import { foldedCut } from '../threadFoldCut'

import type { GraphGrammar } from './graphViews'
import type { ScreenTransform } from './keepInView'
import type { MorphEntering } from './morph'
import type { BuildView, HoveredTube, TubeMapRoutes } from './paneBase'
import type { GraphDrawing } from '../../graphDrawing'
import type { LinksDrawn } from '../../linksDrawn'
import type { Band } from '../../sitesDrawn'
import type { GraphLayer } from '../graphLayers'
import type { HoverHighlight } from '../hoverHighlight'
import type { FoldedCut } from '../threadFoldCut'
import type { WalkRowGroupBy } from '../walkRowGroups'
import type { BubbleSpread } from '@jbrowse/bandage-core/bubbleSpreads'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { ColorScheme } from '@jbrowse/bandage-core/colorSchemes'
import type { EdgeWidth } from '@jbrowse/bandage-core/edgeWidths'
import type { FacetSetting } from '@jbrowse/bandage-core/facetGrid'
import type { LayoutEngineKind } from '@jbrowse/bandage-core/layoutEngines'
import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'
import type { NodeWidth } from '@jbrowse/bandage-core/nodeWidths'
import type { LineEnds } from '@jbrowse/bandage-core/renderer/looseEnds'
import type { RenderBatch } from '@jbrowse/bandage-core/renderer/types'
import type { LayoutResult, Sites } from '@jbrowse/bandage-core/types'
import type {
  WalkEncoding,
  WalkLayer,
} from '@jbrowse/bandage-core/walkEncoding'

const ROW_HOVER_SETTLE_MS = 80

export const withSettingActions = withTubeMapViews
  .actions(self => ({
    showFold(cut: FoldedCut) {
      self.graph = cut.graph
      self.foldedBelowBp = cut.foldedBelowBp
      self.foldRefusal = cut.foldRefusal
      self.threadEvents = cut.threadEvents
      self.unfoldedGraph = cut.unfoldedGraph
      self.cutWalks = cut.cutWalks
    },
  }))
  .actions(() => ({
    // each host overrides: a view assigns its props, a track display writes
    // its config. Its own block, so the setters below reach the override
    // through `self`
    writeGrammar(_settings: GraphGrammar) {},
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
  .actions(self => {
    // a stated reference-position domain, kept through schemes that take
    // none so switching back restores it
    let keptDomain: typeof self.statedColorDomain
    return {
      setColorScheme(scheme: ColorScheme) {
        if (
          self.statedColorDomain ||
          self.chosenColorScheme === 'reference-position'
        ) {
          keptDomain = self.statedColorDomain
        }
        self.writeGrammar({
          encoding: {
            ...self.grammar.encoding,
            color: colorOfScheme(scheme, keptDomain),
          },
        })
      },
    }
  })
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
    setStatusMessage(message: string) {
      self.statusMessage = message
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
      self.layoutQuality = quality
    },
    setLayoutEngine(engine: LayoutEngineKind) {
      self.writeGrammar({ layoutEngine: engine })
    },
    setLinearLayout(linear: boolean) {
      self.linearLayout = linear
    },
    setLayoutMode(mode: LayoutModeValue) {
      self.writeGrammar({ layoutMode: mode })
    },
    setLinks(links: LinksDrawn) {
      self.writeGrammar({ links })
    },
    setSites(sites: Sites) {
      self.writeGrammar({ sites })
    },
    setDrawing(drawing: GraphDrawing) {
      self.writeGrammar({ drawing })
    },
    // the band menu's preset, keeping the site's ticks
    setBand(band: Band) {
      const preset = BANDS.find(option => option.value === band)?.site
      const { ticks } = self.chosenSite
      self.writeGrammar({
        encoding: {
          ...self.grammar.encoding,
          site: { ...(preset ?? self.chosenSite), ...(ticks ? { ticks } : {}) },
        },
      })
    },
    setRepeatNames(on: boolean) {
      self.repeatNames = on
    },
    // length ticks on or off, keeping the site's band
    setLengthTicks(on: boolean) {
      const { ticks: _ticks, ...band } = self.chosenSite
      self.writeGrammar({
        encoding: {
          ...self.grammar.encoding,
          site: on ? { ...band, ticks: { field: 'lengths' } } : band,
        },
      })
    },
    // a collapsed site opened, or an opened one collapsed again
    toggleSite(site: { leaves: number; rejoins: number }) {
      const same = (open: { leaves: number; rejoins: number }) =>
        open.leaves === site.leaves && open.rejoins === site.rejoins
      self.openSites = self.openSites.some(same)
        ? self.openSites.filter(open => !same(open))
        : [...self.openSites, { leaves: site.leaves, rejoins: site.rejoins }]
    },
    setLineEnds(lineEnds: LineEnds) {
      self.writeGrammar({ lineEnds })
    },
    setHover(hover: HoverHighlight) {
      self.writeGrammar({ hover })
      if (!self.hoverLightsEverything) {
        self.hoveredEdge = null
      }
    },
    setReferencePath(name: string) {
      self.referencePath = name
    },
    // Re-anchor in place rather than re-parsing: the coordinate walk is
    // already recorded on the graph, and only which path counts as rank 0
    // changes. An rGFA is left alone — its coordinates are not derived.
    // A graph with walks is re-anchored before its fold and folded again, so
    // a refusal is the new reference's
    anchorOnReferencePath() {
      const shown = self.graph
      const graph = self.unfoldedGraph ?? shown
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
        const cut = foldedCut(
          anchored,
          anchored.reads ? 0 : self.cutFoldBelowBp,
          {
            region: self.graphRegion,
            threads: self.foldsToThreads,
            sites: self.chosenSites,
            openSites: self.openSites,
          },
        )
        if (cut.graph === anchored) {
          forceLayouts.inherit(graph, anchored)
        }
        self.showFold(cut)
      }
      return self.graph !== shown
    },
    setLayer(layer: GraphLayer, on: boolean) {
      self.writeGrammar({ layers: withLayer(self.grammar.layers, layer, on) })
    },
    setShowPerf(show: boolean) {
      self.showPerf = show
    },
    setBubbleSpread(spread: BubbleSpread) {
      self.bubbleSpread = spread
    },
    setMaxGraphNodes(limit: number) {
      self.maxGraphNodes = limit
    },
    // the thickness the track states, never the drawing's own default, so a
    // width picked under one drawing does not fix another's thickness
    setNodeWidth(width: NodeWidth) {
      self.writeGrammar({
        size: sizeOf({
          width,
          px: nodeSizeOf(self.grammar.size).px,
          links: self.linkWidth,
        }),
      })
    },
    setLinkWidth(links: EdgeWidth) {
      self.writeGrammar({
        size: sizeOf({
          width: self.nodeWidth,
          px: nodeSizeOf(self.grammar.size).px,
          links,
        }),
      })
    },
    setTubeMapFold(bp: number) {
      self.tubeMapFold = bp
    },
    setTubeMapRoutes(routes: TubeMapRoutes) {
      self.tubeMapRoutes = routes
    },
    setTubeMapColorBy(field: string) {
      self.tubeMapColorBy = field
    },
    setGeneTrackId(trackId: string) {
      self.geneTrackId = trackId
    },
    setRepeatTrackId(trackId: string) {
      self.repeatTrackId = trackId
    },
    setRepeatKey(key: string) {
      self.repeatKey = key
    },
    setWalkLayers(walks: WalkLayer[]) {
      self.writeGrammar({ walks })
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
          self.writeGrammar({ facet: {} })
        }
      } else {
        self.writeGrammar({
          facet: {
            ...facet,
            field,
            sort: field === facet.field ? facet.sort : [],
          },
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
    setWalkColor(walk: string, color: Partial<WalkEncoding>) {
      this.setWalkLayers(
        self.walkLayers.map(l =>
          l.walk === walk ? { ...l, color: { ...l.color, ...color } } : l,
        ),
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
      const order = self.walkRowOrder
      self.writeGrammar({
        rows: {
          ...(samples ? { kept: samples } : {}),
          ...(order ? { order } : {}),
        },
      })
    },
    setWalkRowOrder(order: 'shared' | undefined) {
      const kept = self.grammar.rows?.kept
      self.writeGrammar({
        rows: { ...(kept ? { kept } : {}), ...(order ? { order } : {}) },
      })
    },
    setWalkRowGroupBy(groupBy: WalkRowGroupBy | undefined) {
      if (groupBy || self.walkRowGroupBy) {
        self.writeGrammar({ facet: groupBy ?? {} })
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
    setPointerInPane(inside: boolean) {
      self.pointerInPane = inside
    },
    setWalkStrip(show: boolean) {
      this.setLayer('walkStrip', show)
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
      const node =
        row && frame && self.graph
          ? segmentAt(self.graph, row, hover!.offset, frame.scaleX)
          : undefined
      self.hoveredNode = node ?? null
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
    },
    setHoveredEdge(edgeIdx: number | null) {
      self.hoveredEdge = self.hoverLightsEverything ? edgeIdx : null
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
        const region = self.graphRegion
        // refName/start/end are what makes the widget show a location rather
        // than a bare id, and they are the same span the linear view
        // highlights on hover.
        const span = region ? self.nodeSpan(nodeId) : undefined
        const name = nodeHoverName(self.graph, node)
        if (isSessionModelWithWidgets(session)) {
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
                contributingAssembly: nodeOwnLocation(node)?.sample,
                // and the haplotype, where the graph's names state one:
                // the assembly to load to open this node on its own
                // coordinates
                contributingHaplotype: nodeOwnLocation(node)?.haplotype,
                // Every haplotype whose path visits it, which only a path
                // GFA records. Absent on an rGFA, where
                // `contributingAssembly` is the first-seen assembly alone.
                sampleCount: node.samples?.length,
                samples: node.samples,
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
        const bounds = self.layoutBounds
        const { usableHeight } = self
        if (bounds && usableHeight > 0) {
          self.translateY = fittedTranslateY(
            bounds,
            usableHeight,
            self.scaleY,
            self.fitPads.top,
          )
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
    // whose x no longer means bp is refit.
    releaseHost() {
      if (self.viewportOwner === 'host') {
        if (self.xIsReferenceBp) {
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
