import {
  FACET_GAP_PX,
  FACET_PAD_PX,
  facetCells,
  facetGrid,
} from '@jbrowse/bandage-core/facetGrid'
import { figureSvg } from '@jbrowse/bandage-core/figure'
import { walkSpecOf } from '@jbrowse/bandage-core/grammar/resolve'
import { rowLabelBox } from '@jbrowse/bandage-core/graphLabels'
import { keyColumnPx, keyHeightPx } from '@jbrowse/bandage-core/keyColumn'
import { LEGEND_INSET_PX } from '@jbrowse/bandage-core/labelLayout'
import { FIT_PADDING } from '@jbrowse/bandage-core/layout/fitAssumptions'
import {
  barEnd,
  boxesGenes,
  rowPitch,
  walkRowReadoutAt,
} from '@jbrowse/bandage-core/layout/walkRowDraw'
import {
  walkRowLabels,
  walkRowsExtent,
} from '@jbrowse/bandage-core/layout/walkRowLayout'
import { layoutModeByValue } from '@jbrowse/bandage-core/layoutModes'
import {
  countedNodes,
  drawingBounds,
  fitTransform,
  followTransform,
  layoutExtent,
  referenceProfile,
  referenceReach,
  shownBounds,
} from '@jbrowse/bandage-core/pipeline'
import { REFERENCE_STRIP_ZONE_PX } from '@jbrowse/bandage-core/referenceStrip'
import {
  buildGeometry,
  drawnOf,
  straightLayout,
} from '@jbrowse/bandage-core/renderer/GeometryBuilder'
import { layoutGeometryInputs } from '@jbrowse/bandage-core/renderer/geometryInputs'
import { laneBandOf } from '@jbrowse/bandage-core/renderer/laneBand'
import {
  clipsToReference,
  drawnSegments,
  reachOver,
  referenceSegments,
  trackScale,
  windowTranslateY,
} from '@jbrowse/bandage-core/trackFit'
import {
  GENE_ROW_PX,
  tubeMapGeneRows,
} from '@jbrowse/bandage-core/tubeMap/genes'
import { baseEdgeCurves } from '@jbrowse/bandage-core/util/edgeCurves'
import { contains, padded } from '@jbrowse/bandage-core/viewport'
import { walkPosition } from '@jbrowse/bandage-core/walkKey'

import { KEY_MIN_WIDTH_PX } from '../components/legendStyles'
import { DEFAULT_FRAME } from '../frame'
import { cutRuleOf, hostWindow, paneWindow } from '../host'
import { measureReadout } from '../readoutMeasure'
import { trackedDpr } from '../trackedDpr'
import { referenceTubePx } from '../tubeMapPanels'
import { positionsWithout } from '../viewWindow'
import { sectionHeadersPx, sectionPlacement } from '../walkRowGroups'
import { withHostViews } from './hostViews'
import { countedDown } from './mirrored'
import { fadeEntering } from './morph'
import {
  MAX_CANVAS_HEIGHT,
  MIN_CANVAS_HEIGHT,
  MIN_FIT_TUBE_PX,
  PAPER,
  SELECT_BRIGHTEN,
  VIEWPORT_PANES_BUILT,
  geometryPainted,
  paneViewportOf,
  sameAxis,
} from './paneBase'
import { frameLinks, frameParts, viewFrame } from './viewFrame'

import type { SubgraphRegion } from '../../GetSubgraph'
import type { Frame } from '../frame'
import type { BuildView } from './paneBase'
import type { FrameParts } from './viewFrame'
import type { FacetGrid, FacetSetting } from '@jbrowse/bandage-core/facetGrid'
import type {
  GeneGaps,
  RowPitch,
} from '@jbrowse/bandage-core/layout/walkRowDraw'
import type { Renderer } from '@jbrowse/bandage-core/renderer/types'
import type { TrackFit } from '@jbrowse/bandage-core/trackFit'
import type { Graph, LayoutResult } from '@jbrowse/bandage-core/types'
import type { LaneBand } from '@jbrowse/bandage-core/util/edgeCurves'
import type { LiftedWalk, WalkLift } from '@jbrowse/bandage-core/walkHighlight'

function heldLayoutOf(
  graph: Graph,
  layout: LayoutResult,
  region: SubgraphRegion | undefined,
) {
  const profile = referenceProfile(graph, layout.nodePositions)
  const counted = region ? countedNodes(graph, region) : new Set<string>()
  return {
    profile,
    bounds: region && shownBounds(graph, layout, region),
    segments: drawnSegments(graph, layout),
    counted,
    reference: referenceSegments(profile),
    parts: frameParts(graph, layout, profile, counted),
    region,
    // as it landed, since a morph then moves the positions in place
    landed: structuredClone({
      nodes: layout.nodePositions,
      routes: layout.deletionRoutes,
    }),
  }
}

const FRAME_SCALE_STEP = 1 / 64

const steppedScale = (scale: number) =>
  2 ** (Math.round(Math.log2(scale) / FRAME_SCALE_STEP) * FRAME_SCALE_STEP)

interface FrameInputs {
  parts: FrameParts
  graph: Graph
  landed: {
    nodes: LayoutResult['nodePositions']
    routes: LayoutResult['deletionRoutes']
  }
  deletions: Map<number, string[]> | undefined
  stranded: boolean | undefined
  lanes: LaneBand | undefined
  straight: boolean
}

// A held layout's frame parts with its links curved at one scale, for each
// set of what the curves depend on: the whole stretch's scale pinned, and the
// last few frame scales, so neither a pan nor a zoom within a step curves
// anything again
interface Curved {
  pinned?: { scale: number; parts: FrameParts }
  recent: Map<number, FrameParts>
}
const curvedParts = new WeakMap<FrameInputs, Curved>()
const CURVED_KEPT = 4

const curve = (inputs: FrameInputs, scale: number) =>
  frameLinks(
    inputs.parts,
    baseEdgeCurves(
      inputs.landed.nodes,
      inputs.graph,
      { scaleX: scale, scaleY: scale },
      inputs.deletions,
      0,
      inputs.landed.routes,
      inputs.stranded,
      undefined,
      inputs.lanes,
      inputs.straight,
    ),
  )

function framedPartsAt(inputs: FrameInputs, scale: number, pin: boolean) {
  const kept = curvedParts.get(inputs) ?? {
    recent: new Map<number, FrameParts>(),
  }
  curvedParts.set(inputs, kept)
  const found = pin
    ? kept.pinned?.scale === scale
      ? kept.pinned.parts
      : undefined
    : kept.recent.get(scale)
  const curved = found ?? curve(inputs, scale)
  if (!found && pin) {
    kept.pinned = { scale, parts: curved }
  }
  if (!found && !pin) {
    kept.recent.set(scale, curved)
    for (const old of kept.recent.keys()) {
      if (kept.recent.size > CURVED_KEPT) {
        kept.recent.delete(old)
      }
    }
  }
  return curved
}

const landedLayouts = new WeakMap<
  LayoutResult,
  ReturnType<typeof heldLayoutOf>
>()

export function holdReference(
  graph: Graph,
  layout: LayoutResult,
  region: SubgraphRegion | undefined,
) {
  if (!landedLayouts.has(layout)) {
    landedLayouts.set(layout, heldLayoutOf(graph, layout, region))
  }
}

// A walk in several pieces takes a panel for each, all under its one name,
// which facetCells gives one cell: such panels follow each other, in order
function onePanelACell(place: ReturnType<typeof facetCells>) {
  const { cells } = place
  if (new Set(cells).size === cells.length) {
    return place
  }
  const order = cells
    .map((cell, panel) => ({ cell, panel }))
    .sort((a, b) => a.cell - b.cell || a.panel - b.panel)
  return {
    ...place,
    cells: cells.map((_, i) => order.findIndex(({ panel }) => panel === i)),
  }
}

export const TOOLTIP_INSET_PX = 8
export const FACET_KEY_ROW_PX = 19
// a two-line tooltip and its inset
const TOOLTIP_ROOM_PX = 48
// the room a key's band along the pane's foot leaves under the drawing, for
// a name hung under it: a pinned leader's sits 14 px under its bubble and
// reaches 3 px below its baseline
const KEY_BAND_GAP_PX = 20
// The most of a tube map's height its key may take, and the paper between them
const KEY_SHARE = 1 / 3
const KEY_SQUEEZE_GAP_PX = 8
// The height any other drawing keeps over its key's band, whose track is never
// shorter than the two
const MIN_DRAWING_PX = 140
// What the ruler under a tube map on its own axis takes, labels and all
const TUBE_RULER_PX = 26
// A key of five lines, which most force drawings' are: their band is no less,
// so a key that loses or gains a line under that moves nothing
const FLAT_KEY_PX = 83
// The lines of it that key only marks past the view, two at MHC, which the
// band's gap holds all but 8 px of when a pan brings them in
const PAST_VIEW_KEY_PX = 34
// The key's band a force layout is laid out over, whatever the key measures:
// the key mounts after the cut can land, and nothing lays the cut out again
export const KEY_LAYOUT_BAND_PX = 115

export function walkRowGeneKey(
  pitch: RowPitch | undefined,
  hasGenes: boolean,
  gaps: GeneGaps | undefined,
): GeneGaps | undefined {
  if (!pitch || !hasGenes) {
    return undefined
  }
  return boxesGenes(pitch.rowPx, pitch.barPx)
    ? gaps
    : { untracked: 0, unread: 0, ...gaps, crowded: true }
}

export const withFitViews = withHostViews
  .views(self => ({
    // `paneHeight` replaces the built-in ceiling rather than adding a second
    // clamp under it, and the floor still wins: a pane shorter than
    // MIN_CANVAS_HEIGHT leaves no room to hover a node and read its tooltip,
    // which is the reason that floor exists.
    get paneCeiling(): number {
      return Math.max(MIN_CANVAS_HEIGHT, self.paneHeight ?? MAX_CANVAS_HEIGHT)
    },
    // Whether a key in a corner keeps to the pane's bottom right, as in every
    // track, whose drawing leaves it room there. One corner whatever the ink,
    // so the key stays put as the drawing pans over it
    get keyHoldsFoot() {
      return !!self.host
    },
    // The fit's margin at the pane's foot, with a track's key in it. A tube
    // map squeezes clear of its key instead (keySqueezePx), and a drawing whose
    // x the host places stands at the top
    get fitPadBottom(): number {
      return this.keyHoldsFoot &&
        !self.layoutResult?.tubeMap &&
        !self.hostPlacesX
        ? this.keyBandPx
        : FIT_PADDING
    },
    // the height a fit fills: a track's own, or the pane's ceiling
    get fitRoom(): number {
      return self.host ? this.canvasHeight : this.paneCeiling
    },
    // Walk rows pack to fill the pane, as the strip does, so every walk of a
    // cohort is on screen; rows too thin to letter put their names and
    // readouts on hover
    get walkRowPitch(): RowPitch | undefined {
      const bars = self.walkRowBars
      if (!bars) {
        return undefined
      }
      return rowPitch(
        bars.rows.length + 1,
        this.fitRoom -
          this.fitPadTop -
          this.fitPadBottom -
          sectionHeadersPx(self.walkRowGroups?.sections ?? []),
      )
    },
    // Where each walk row and section header sits at the rows' pitch
    get walkRowPlacement() {
      const pitch = this.walkRowPitch
      return pitch
        ? sectionPlacement(self.walkRowGroups?.sections ?? [], pitch.rowPx)
        : undefined
    },
    // What the walk-rows key says of genes: where they went unread, or one
    // note that rows this thin box none, as the walk strip's key says
    get walkRowGeneKey() {
      return walkRowGeneKey(
        this.walkRowPitch,
        !!self.walkRowGenes?.size,
        self.walkRowGeneGaps,
      )
    },
    // Walk rows label from the bars themselves, which follow the selected
    // repeat and sample filter that the layout, run once per cut, cannot
    get drawnRowLabels() {
      const place = this.walkRowPlacement
      const labels = walkRowLabels(
        self.walkRowBars,
        self.layoutResult,
        this.walkRowPitch,
      )
      return self.walkRowBars && place
        ? labels.map((l, i) => ({ ...l, y: place.rowY(i) }))
        : labels
    },
    // The row labels on the canvas, each at its pane px `top`. A row scrolled
    // out is dropped rather than clamped to the edge, so a label never points
    // at a row that is not there.
    get visibleRowLabels() {
      return this.drawnRowLabels.flatMap(({ label, y }) => {
        const top = self.toScreen({ x: 0, y }).y
        return top >= 0 && top <= this.canvasHeight ? [{ label, y, top }] : []
      })
    },
    // The row labels are pinned to the pane's left edge, so the fit starts
    // the drawing past the widest one.
    get fitPadLeft() {
      return this.drawnRowLabels.reduce(
        (pad, r) => Math.max(pad, rowLabelBox(r.label, 0).x1 + 6),
        FIT_PADDING,
      )
    },
    // Extent of the drawing in layout units, shared by the pane height and
    // zoomToFit. On a reference-bp layout x is the cut window rather than
    // how far the drawing reaches: an allele anchored far outside it is a
    // fact about the graph, not a reason to draw the window at 6% of the
    // frame. Walk rows reach as far as the bars on screen, which a repeat
    // pick or a sample filter narrows after the layout ran, and far enough
    // that each readout is drawn whole beside its bar.
    get layoutBounds() {
      const layout = self.layoutResult
      const bars = self.walkRowBars
      const rowsExtent =
        bars && layout?.extent
          ? walkRowsExtent(bars, this.walkRowPitch, {
              widthPx: this.drawingWidth - this.fitPadLeft - FIT_PADDING,
              measure: measureReadout,
              comparing: self.rowVisitsNeeded,
            })
          : undefined
      return layout
        ? drawingBounds(layout, {
            region: self.axisRegion,
            extent: rowsExtent && {
              ...rowsExtent,
              maxY: rowsExtent.maxY + (this.walkRowPlacement?.headersPx ?? 0),
            },
          })
        : undefined
    },
    // The key's column down the pane's right edge. A faceted pane mounts no
    // key, so its last measured size is stale; a tube map of reads keys
    // marks that come and go with the fit's scale, so a column for them would
    // refit the drawing it is measured from.
    // A pane too narrow to hold both lets the key lie over the drawing, as
    // it does without a column
    get keyColumnPx() {
      return this.keyColumnOf(this.framedLegendSize)
    },
    keyColumnOf(
      legendSize: { width: number; height: number },
      placement = self.legendPlacement,
    ) {
      const column =
        self.facetPanels ||
        self.tubeMapReads ||
        !self.legendShown ||
        placement !== 'column'
          ? 0
          : keyColumnPx({ legendSize })
      return column < self.paneWidth ? column : 0
    },
    get framedLegendSize() {
      return self.keyFrame ?? self.legendSize
    },
    // How far the drawing, walk rows and their readouts reach: to the key's
    // column
    get drawingWidth() {
      return self.paneWidth - this.keyColumnPx
    },
    // The height that shows every row of the key, and the drawing's own
    // floor, which leaves room to hover a node and read its tooltip
    get canvasFloor() {
      return Math.max(
        MIN_CANVAS_HEIGHT,
        // a force drawing cannot squeeze as a tube map does, so its track is
        // tall enough to spare the key's band
        this.followsWindow && this.keyBandWanted > 0
          ? this.fitPadTop + MIN_DRAWING_PX + this.keyBandWanted
          : 0,
        self.facetPanels
          ? 0
          : keyHeightPx({
              legendSize: this.framedLegendSize,
              referenceStripZonePx: self.referenceStripZonePx,
            }),
      )
    },
    // Row i's readout as the pane places it, measured as it is drawn
    walkRowReadoutOf(i: number) {
      const bars = self.walkRowBars
      return bars
        ? walkRowReadoutAt(
            bars,
            i,
            {
              scaleX: self.scaleX,
              translateX: self.translateX,
              width: this.drawingWidth,
              measure: measureReadout,
            },
            { comparing: self.rowVisitsNeeded },
          )
        : undefined
    },
    // A hovered row's label and its readout in full, while its rows are too
    // thin to draw readouts or where the line drawn leaves some of it out
    get hoveredWalkRowText() {
      const i = self.walkRowList.findIndex(r => r.name === self.hoveredWalkRow)
      const row = self.walkRowList[i]
      const at = row ? this.walkRowReadoutOf(i) : undefined
      return row &&
        at &&
        (this.walkRowPitch?.readouts === false || at.full !== at.shown)
        ? { label: row.label, readout: at.full }
        : undefined
    },
    // The walk row under a pane point, as its index among the reference row
    // and the rows below it, where the point is on its bar or, for a line
    // that leaves some of its readout out, between the bar's end and the
    // line's
    walkRowAt(screenX: number, screenY: number) {
      const bars = self.walkRowBars
      const pitch = this.walkRowPitch
      const place = this.walkRowPlacement
      if (!bars || !pitch || !place) {
        return undefined
      }
      const i = place.rowAt(
        (screenY - self.translateY) / self.scaleY,
        bars.rows.length + 1,
      )
      const row = self.walkRowList[i]
      const y = place.rowY(i) * self.scaleY + self.translateY
      const bp = (screenX - self.translateX) / self.scaleX - bars.origin
      const at = row && pitch.readouts ? this.walkRowReadoutOf(i) : undefined
      const endX = row
        ? (bars.origin + barEnd(row)) * self.scaleX + self.translateX
        : 0
      const overCut =
        !!at &&
        at.full !== at.shown &&
        screenX >= endX &&
        screenX <= at.x + measureReadout(at.shown)
      return row &&
        Math.abs(screenY - y) <= pitch.barPx / 2 + 2 &&
        ((bp >= 0 && bp <= barEnd(row)) || overCut)
        ? i
        : undefined
    },
    // Room over a tube map for the rows its genes need, one inside the
    // padding and one more for each further gene that overlaps it, and
    // room for the reference strip. The key takes no room here: it has a
    // column beside the drawing, or lies over it.
    get fitPadTop() {
      const rows = tubeMapGeneRows(self.tubeMapGenes)
      return (
        FIT_PADDING +
        Math.max(0, rows - 1) * GENE_ROW_PX +
        self.referenceStripZonePx
      )
    },
    // The pane a force layout is sized for, the one the fit maps it into:
    // the width to the key's column, and the height the fit fills less the
    // reference strip a linear view draws over it, which shows only once the
    // layout lands.
    // Until the key is first measured its column is taken at the least it
    // measures, KEY_MIN_WIDTH_PX. The key mounts with the display's lazily
    // loaded component, which a load can do after its cut has landed, and
    // nothing lays the cut out again, so the layout read whichever came
    // first: chr13:60-70 Mb on the HPRC coarse tier drew its band 3 px lower
    // on one load than on the next. A key measured in the corner of the
    // drawing this layout replaces says nothing of the column either
    get layoutFit() {
      const { width, height } = this.framedLegendSize
      const placement = self.paneLegendPlacement
      const measured = placement === self.legendPlacement ? width : 0
      return {
        width:
          self.paneWidth -
          this.keyColumnOf(
            { width: measured || KEY_MIN_WIDTH_PX, height },
            placement,
          ),
        height:
          (self.host ? this.scaleRoom : this.paneCeiling) -
          (self.host?.initialized && self.showReferenceStrip
            ? REFERENCE_STRIP_ZONE_PX
            : 0) -
          this.layoutBandPx,
      }
    },
    // The height a force layout leaves the key's band past the fit's margin.
    // It reads nothing the first cut lands without, as the strip's zone, so a
    // cut is laid out the same first and later
    get layoutBandPx(): number {
      return self.host &&
        self.legendShown &&
        self.paneLegendPlacement === 'corner' &&
        self.facetSetting.field === ''
        ? Math.max(
            0,
            Math.min(
              KEY_LAYOUT_BAND_PX - FIT_PADDING,
              this.scaleRoom -
                2 * FIT_PADDING -
                (self.showReferenceStrip ? REFERENCE_STRIP_ZONE_PX : 0) -
                MIN_DRAWING_PX,
            ),
          )
        : 0
    },
    // What `band` px of key takes of the pane's foot: what the drawing can
    // spare at most, past which the key lies over it, and the fit's own margin
    // at least
    keyBandIn(band: number): number {
      return Math.max(
        FIT_PADDING,
        Math.min(band, this.scaleRoom - this.fitPadTop - MIN_DRAWING_PX),
      )
    },
    // A tube map on its own axis reads by panning along it, as in
    // sequenceTubeMap. Rather than shrink a long cut to a strip, the fit
    // stops where its tubes are MIN_FIT_TUBE_PX wide, or at whatever fits
    // the tallest pane, with the cut's left end on screen.
    get minFitScale() {
      const bounds = this.layoutBounds
      const layout = self.layoutResult
      const tubePx = layout?.tubeMap && referenceTubePx(layout.tubeMap)
      return bounds && bounds.h > 0 && tubePx && !layout.referenceAxis
        ? Math.min(
            MIN_FIT_TUBE_PX / tubePx,
            (this.paneCeiling - this.fitPadTop - FIT_PADDING) / bounds.h,
          )
        : 0
    },
    // The facet as a spec writes it: the bare field while nothing else is
    // written, the whole setting otherwise, and nothing while off
    get facetSpec(): string | FacetSetting | undefined {
      const { field, sort, columns } = self.facetSetting
      return field === ''
        ? undefined
        : sort.length === 0 && columns === undefined
          ? field
          : {
              field,
              sort: [...sort],
              ...(columns === undefined ? {} : { columns }),
            }
    },
    // Which grid cell each panel takes; see facetCells
    get facetPlacement() {
      const panels = self.facetPanels
      const { field, sort } = self.facetSetting
      return panels
        ? onePanelACell(
            facetCells(
              // a graph folded to threads names a panel's walk by its thread,
              // which two walks picked may share
              panels.map(
                ({ walks: [walk] }) => walk!.picked?.[0] ?? walk!.name,
              ),
              self.hostPlacesX || field === '' ? 'walk' : field,
              sort,
            ),
          )
        : undefined
    },
    // How the facet panels tile the pane in `room` px. A track whose x the
    // linear view places stacks full-width panels so each keeps that x.
    facetGridIn(room: number): FacetGrid | undefined {
      const place = this.facetPlacement
      const bounds = this.layoutBounds
      return place && bounds && bounds.w > 0
        ? facetGrid({
            count: place.count,
            bounds,
            pixelRows: self.pixelRows,
            width: self.paneWidth,
            room,
            columns: self.hostPlacesX
              ? 1
              : (place.columns ?? self.facetSetting.columns),
          })
        : undefined
    },
    // the key line under the facet grid and the gap above it, as many rows
    // as it wraps to
    get facetKeyPx() {
      return FACET_GAP_PX + Math.max(FACET_KEY_ROW_PX, self.facetKeyHeight)
    },
    // the facet grid's room leaves the key line under it
    get facetGrid() {
      return this.facetGridIn(this.fitRoom - this.facetKeyPx)
    },
    // The pane is as tall as the drawing, rather than a fixed box the drawing
    // floats in. A row layout's rows are px, so its height is a sum; an
    // isotropic layout has no height of its own and takes its aspect ratio
    // at the width's fit. Neither reads `scale`, so the fit reads this
    // without feeding back into it.
    // never shorter than the key, whatever ceiling `paneHeight` sets, so no
    // entry is cut off at the pane's foot
    get canvasHeight(): number {
      const bounds = this.layoutBounds
      const ceiling = Math.max(this.paneCeiling, this.canvasFloor)
      if (!bounds) {
        return ceiling
      }
      const grid = this.facetGrid
      if (grid) {
        return Math.max(MIN_CANVAS_HEIGHT, grid.total + this.facetKeyPx)
      }
      const floor = this.canvasFloor
      const pads = this.fitPads
      const padsY = pads.top + pads.bottom
      if (self.pixelRows) {
        return Math.min(ceiling, Math.max(floor, bounds.h + padsY))
      }
      const usableWidth =
        self.paneWidth - this.keyColumnPx - pads.left - pads.right
      return bounds.w > 0 && usableWidth > 0
        ? Math.min(
            ceiling,
            Math.max(
              floor,
              bounds.h * Math.max(usableWidth / bounds.w, this.minFitScale) +
                padsY,
            ),
          )
        : ceiling
    },
    // What the transform maps the drawing into: one facet panel while the
    // pane is faceted, since every panel shares it, else the pane
    get viewBox() {
      const grid = this.facetGrid
      return grid
        ? { width: grid.width, height: grid.height }
        : { width: self.paneWidth, height: this.canvasHeight }
    },
    // The fit's margins: a facet panel's all round, else room for the row
    // labels, and the genes and strip above
    get fitPads() {
      return this.facetGrid
        ? {
            left: FACET_PAD_PX,
            top: FACET_PAD_PX,
            right: FACET_PAD_PX,
            bottom: FACET_PAD_PX,
          }
        : {
            left: this.fitPadLeft,
            top: this.fitPadTop,
            right: FIT_PADDING,
            bottom: this.fitPadBottom,
          }
    },
    // What a track's tube map gives up at the pane's foot, past the margin
    // there, so its key lies clear of it: its tubes squeeze to the
    // height they have. At C4 with 60 haplotypes in 460 px that is 12% of the
    // drawing, where the key hid the right third of its top routes. It gives
    // up KEY_SHARE at most, and nothing to a key as tall as its room, which
    // would hide its right end all the same. A map of reads keys marks that
    // come and go with that height
    get keySqueezePx(): number {
      const { height } = this.framedLegendSize
      const bounds = this.layoutBounds
      const { top, bottom } = this.fitPads
      if (
        !bounds ||
        height <= 0 ||
        !self.host ||
        !self.layoutResult?.tubeMap ||
        self.tubeMapReads ||
        !self.legendShown ||
        self.legendPlacement !== 'corner'
      ) {
        return 0
      }
      const foot =
        height +
        2 * LEGEND_INSET_PX +
        (self.hostPlacesX ? KEY_SQUEEZE_GAP_PX : TUBE_RULER_PX)
      const room = this.viewBox.height - top
      const drawn = Math.min(bounds.h * self.scaleY, room - bottom)
      const kept = Math.max(room - foot, (1 - KEY_SHARE) * drawn)
      return foot < room && kept < drawn ? room - bottom - kept : 0
    },
    // the view box's height inside the fit's margins
    get usableHeight() {
      const { top, bottom } = this.fitPads
      return this.viewBox.height - top - bottom - this.keySqueezePx
    },
    // Where the rows of a drawing whose x the host places go: from the fit's
    // top margin down, close under the tracks whose bp it shares, however tall
    // the track is. The key never moves it: dropping it below the key, as
    // 13.24.0 did, left 200 px of paper between MHC's genes and a tube map 40
    // px tall.
    get hostTranslateY() {
      const bounds = this.layoutBounds
      return bounds && this.usableHeight > 0
        ? this.fitPads.top - bounds.minY * self.scaleY
        : undefined
    },
    get snapsHostCut() {
      return !!self.host && cutRuleOf(self.chosenLayoutMode) === 'snapped'
    },
    get placedByWindow() {
      const layout = self.layoutResult
      return (
        this.snapsHostCut &&
        self.axisRegion !== undefined &&
        self.drawnLayoutMode === 'force' &&
        !!layout &&
        !layout.referenceAxis &&
        !layout.pixelRows &&
        !layout.tubeMap
      )
    },
    get followsWindow() {
      return this.placedByWindow && !self.facetsWalks
    },
    // What a fitted drawing the window places is framed by: the whole cut, or
    // the part in view. A track says.
    get frame(): Frame {
      return DEFAULT_FRAME
    },
    // A frame has one view to take where the linear view displays one
    // region, wherever a pan takes it; facet panels each name the whole walk
    // they draw, so they fit it
    get framesView() {
      return (
        this.frame === 'view' &&
        this.trackFit === 'fit' &&
        this.followsWindow &&
        self.host?.displayedRegions.length === 1
      )
    },
    // How a drawing the window places meets the pane's height (core's
    // trackFit). A pane of its own fits the whole cut; a track says.
    get trackFit(): TrackFit {
      return 'fit'
    },
    // The height trackScale scales the drawing into: the pane's own, or the
    // most a track grows to, never the height it grew to
    get scaleRoom(): number {
      return this.canvasHeight
    },
    get heldLayout() {
      const { graph, layoutResult, axisRegion } = self
      return graph && layoutResult && this.followsWindow
        ? (landedLayouts.get(layoutResult) ??
            heldLayoutOf(graph, layoutResult, axisRegion))
        : undefined
    },
    get heldReference() {
      return this.heldLayout?.profile
    },
    get heldBounds() {
      return this.heldLayout?.bounds ?? this.layoutBounds
    },
    // fitPads where no facet grid tiles the pane, which a followed window
    // never has, read without the grid so a track grown to the drawing does
    // not read its own height. Without a key column the window spans the
    // pane edge to edge, as the ruler does.
    // Beside a column the window is narrowed to the room left. Drawing it at the
    // ruler's scale with the column over its right end was tried and declined
    // (2026-12-17, stress, 1900 px): the reference's median miss fell from 202 to
    // 61 px at a plain mouse locus but not at GSTM1, C4, LPA or CFHR, where the
    // layout's x is what strays from bp, and 10-20% of the window went under the
    // key, GSTM5 with it.
    get followPads() {
      const ruled = !self.legendShown || self.legendPlacement !== 'column'
      return {
        padLeft: ruled ? 0 : this.fitPadLeft,
        padTop: this.fitPadTop,
        padRight: ruled ? 0 : FIT_PADDING,
        padBottom: this.keyBandPx,
      }
    },
    // The band along the pane's foot that a drawing the window places leaves
    // its key, so it is framed clear of it. A name hung under the drawing, as
    // a pinned leader's, keeps KEY_BAND_GAP_PX of it
    get keyBandPx() {
      return this.keyBandIn(this.keyBandWanted)
    },
    // The height of the whole drawing's key, in view or not, so a row that
    // comes and goes with a pan leaves the drawing where it is. Within one
    // layout it only grows (fullKeyFrame): walk rows box their genes or not by the height
    // this leaves them, and the key says which
    get keyBandWanted() {
      const measured = self.fullKeyFrame || this.framedLegendSize.height
      const height =
        measured > 0 && this.followsWindow
          ? Math.max(FLAT_KEY_PX, measured - PAST_VIEW_KEY_PX)
          : measured
      return self.legendShown &&
        self.legendPlacement === 'corner' &&
        !self.facetPanels &&
        height > 0
        ? height + 2 * LEGEND_INSET_PX + KEY_BAND_GAP_PX
        : 0
    },
    get heldWindow() {
      const { host } = self
      return host && this.followsWindow ? hostWindow(host) : undefined
    },
    // The frame of the held layout, at the cut it was laid out for, while the
    // view shows some of that cut. A view wholly past it, waiting on its own
    // cut, slides the held drawing away with the ruler, as under `cut`. Its
    // links are curved first at the whole cut's scale, whose bows and
    // hairpins, sized in px, reach further than at any larger one, then again
    // at the scale that frame gives, to within a step of FRAME_SCALE_STEP
    get viewFrame() {
      const held = this.framesView ? this.heldLayout : undefined
      const region = held?.region
      const seen = this.heldWindow
      const inputs = this.frameInputs
      const first = this.heldScale
      const frameAt = (scale: number, pin: boolean) =>
        inputs && region && seen
          ? viewFrame(
              framedPartsAt(inputs, steppedScale(scale), pin),
              region,
              seen,
              { width: this.drawingWidth, height: this.canvasHeight },
              this.followPads,
              this.liftedLanes?.px,
            )
          : undefined
      const rough =
        held &&
        region &&
        first !== undefined &&
        seen?.refName === region.refName &&
        seen.start < region.end &&
        seen.end > region.start
          ? frameAt(first, true)
          : undefined
      return rough ? frameAt(rough.scale, false) : undefined
    },
    // The lanes of the lifted walks side by side, which a link's drawing
    // spreads across its centre line and a skip they take arches clear of,
    // as under threads.mark 'line' does one they do not take of at least the
    // spec's fold threshold
    get liftedLanes() {
      return laneBandOf(self.walkLift, self.contigThickness, self.resolvedSpec)
    },
    // Whether the layout holds the reference straight (stress, the anchored
    // and ordered modes), which lifts a link that turns strand into a loop;
    // the drawing, the hit test and the fit are all told it
    get straightLayout() {
      const { graph } = self
      const spec = self.resolvedSpec
      return !!graph && !!spec && straightLayout(spec, graph)
    },
    // What the links are curved from: the held layout as it landed, since a
    // morph then moves the positions in place
    get frameInputs() {
      const { graph, layoutResult } = self
      const landed = this.heldLayout?.landed
      const parts = this.heldLayout?.parts
      return graph && layoutResult && landed && parts
        ? {
            parts,
            graph,
            landed,
            deletions: self.deletionEdgeIndexes,
            stranded: layoutResult.stranded,
            lanes: this.liftedLanes,
            straight: this.straightLayout,
          }
        : undefined
    },
    get viewSpan() {
      return this.heldWindow?.span
    },
    get heldScale() {
      const pieces = this.heldReference
      const region = self.graphRegion
      const bounds = this.heldBounds
      const span = this.viewSpan
      return pieces && region && bounds && span
        ? trackScale(
            this.trackFit,
            pieces,
            region,
            span,
            bounds,
            this.drawingWidth,
            this.scaleRoom,
            this.followPads,
          )
        : undefined
    },
    // a window on another sequence puts the held cut past the pane's edge,
    // and a view past its sequence's end lays its bp there as the ruler does.
    // A mirrored drawing is placed by bp counted down, which run left to right
    // as its ruler does
    get followedTransform() {
      const { host } = self
      const seen = this.heldWindow
      const ruler = seen && host ? paneWindow(host) : undefined
      const pieces = this.heldReference
      const scale = this.heldScale
      const bounds = this.heldBounds
      const reversed = self.hostReversed
      return seen && ruler && pieces && scale !== undefined && bounds
        ? followTransform(
            reversed ? countedDown(pieces) : pieces,
            reversed ? { start: -ruler.end, end: -ruler.start } : ruler,
            scale,
            bounds,
            this.drawingWidth,
            this.canvasHeight,
            this.followPads,
          )
        : undefined
    },
    // A key over a drawing the window places sits in a band above what the
    // pane's width shows, where the track is tall enough for both, so it
    // covers none of it. Undefined where it is not, and the key then covers
    // the drawing's right end: falling back to a column there was tried and
    // declined, since the band's fit moves as tall structures pan in, which
    // rescaled the drawing ~27% mid-pan, and under heightMode 'grow' the
    // fallback closed a cycle through the track's height.
    get keyBandTop() {
      const followed = this.followedTransform
      const held = this.heldLayout
      const band =
        self.legendShown &&
        self.legendPlacement === 'overlay' &&
        !self.facetPanels
          ? keyHeightPx({
              legendSize: this.framedLegendSize,
              referenceStripZonePx: self.referenceStripZonePx,
            })
          : 0
      const reach =
        followed && held && band > 0 && clipsToReference(this.trackFit)
          ? reachOver(
              held.segments,
              -followed.translateX / followed.scale,
              (this.drawingWidth - followed.translateX) / followed.scale,
            )
          : undefined
      return followed &&
        reach &&
        band + 2 * FIT_PADDING + (reach.maxY - reach.minY) * followed.scale <=
          this.canvasHeight
        ? band + FIT_PADDING
        : undefined
    },
    get windowTransform() {
      const { graphRegion, layoutResult } = self
      const seen = this.heldWindow
      const bounds = this.heldBounds
      const held = this.heldLayout
      const followed = this.viewFrame ?? this.followedTransform
      const placed =
        seen && followed && held && bounds && clipsToReference(this.trackFit)
          ? {
              ...followed,
              translateY: windowTranslateY({
                segments: held.segments,
                reference: held.reference,
                held: referenceReach(held.profile, seen),
                scale: followed.scale,
                translateX: followed.translateX,
                bounds,
                paneWidth: this.drawingWidth,
                paneHeight: this.canvasHeight,
                pads: {
                  ...this.followPads,
                  padTop: this.keyBandTop ?? this.followPads.padTop,
                },
              }),
            }
          : followed
      return placed &&
        layoutResult &&
        (graphRegion?.refName !== seen?.refName ||
          graphRegion?.assemblyName !== seen?.assemblyName)
        ? {
            ...placed,
            translateX:
              self.paneWidth +
              this.drawingWidth -
              placed.scale * layoutExtent(layoutResult.nodePositions).minX,
          }
        : placed
    },
    // A drawing the window places is cut at the key's column, where a rule
    // divides it from the key, and at the reference strip's lower edge, so a
    // line that runs off does so at an edge the reader sees and nothing is
    // drawn under the key or through the strip
    get showsKeyRule() {
      return this.followsWindow && this.keyColumnPx > 0
    },
    get drawingCut() {
      const top = self.referenceStripShown ? self.referenceStripPx : 0
      const right = this.showsKeyRule ? self.paneWidth - this.drawingWidth : 0
      return this.followsWindow && (top > 0 || right > 0)
        ? { top, right }
        : undefined
    },
    // The key's column cut by a clip, which also takes it out of hit testing;
    // the strip's band by a mask, which leaves the strip's hover and click to
    // the canvas's handlers under it
    get drawingClip() {
      const right = this.drawingCut?.right ?? 0
      return right > 0 ? `inset(0px ${right}px 0px 0px)` : undefined
    },
    get drawingMask() {
      const top = this.drawingCut?.top ?? 0
      return top > 0
        ? `linear-gradient(to bottom, transparent ${top}px, black ${top}px)`
        : undefined
    },
    // Where the fit puts the drawing, beside the key, or undefined until
    // there is a layout and a measured canvas to fit it into
    get fittedTransform() {
      const bounds = this.layoutBounds
      const grid = this.facetGrid
      const { width, height } = grid ?? {
        width: this.drawingWidth,
        height: this.canvasHeight,
      }
      const pads = this.fitPads
      const fitted =
        bounds &&
        fitTransform(bounds, width, height, self.pixelRows, {
          minScale: this.facetGrid ? 0 : this.minFitScale,
          padLeft: pads.left,
          padTop: pads.top,
          padRight: pads.right,
          padBottom: pads.bottom,
        })
      // a track's tube map stands at the top, its key under it
      const top =
        self.host && self.layoutResult?.tubeMap
          ? this.hostTranslateY
          : undefined
      return (
        this.windowTransform ??
        (fitted && top !== undefined ? { ...fitted, translateY: top } : fitted)
      )
    },
  }))
  .views(self => ({
    // The hover tooltip's distance from the pane's right edge: in the corner,
    // unless the key reaches down into its room, and then beside the key. A
    // faceted pane mounts no key, so its last measured size is stale.
    get tooltipRightPx() {
      return !self.facetPanels &&
        self.legendPlacement !== 'corner' &&
        self.legendSize.width > 0 &&
        keyHeightPx(self) - LEGEND_INSET_PX >
          self.canvasHeight - TOOLTIP_ROOM_PX
        ? keyColumnPx(self)
        : TOOLTIP_INSET_PX
    },
    // and from its foot: over the key, where that lies along it
    get tooltipBottomPx() {
      const { height } = self.legendSize
      return self.keyHoldsFoot &&
        self.legendShown &&
        self.legendPlacement === 'corner' &&
        !self.facetPanels &&
        height > 0
        ? height + 2 * LEGEND_INSET_PX + TOOLTIP_INSET_PX
        : TOOLTIP_INSET_PX
    },
    // Where the hovered node is drawn on the pane, which the tooltip keeps
    // clear of
    get hoveredNodeScreenBox() {
      const id = self.hoveredNode
      const points = id === null ? undefined : self.nodePositions?.[id]
      return points?.reduce<
        { x0: number; x1: number; y0: number; y1: number } | undefined
      >((box, p) => {
        const { x, y } = self.toScreen(p)
        return box
          ? {
              x0: Math.min(box.x0, x),
              x1: Math.max(box.x1, x),
              y0: Math.min(box.y0, y),
              y1: Math.max(box.y1, y),
            }
          : { x0: x, x1: x, y0: y, y1: y }
      }, undefined)
    },
  }))
  .views(self => ({
    // every node's extent, in layout units, while there are nodes laid out
    get nodeExtent() {
      const extent = self.layoutResult
        ? layoutExtent(self.layoutResult.nodePositions)
        : undefined
      return extent && Number.isFinite(extent.minX) ? extent : undefined
    },
  }))
  .views(self => ({
    // The zoom and the window the transform shows plus a pane of overscan
    // all round, which a pan inside needs no rebuild for
    get liveBuildView(): BuildView {
      return {
        axis: self.axisScale,
        bounds: padded(paneViewportOf(self), VIEWPORT_PANES_BUILT),
      }
    },
    // Whether the window settled on this layout still holds the zoom and
    // the window the pane shows, or the whole drawing, which serves any window
    // at that zoom: a pane grown to hold its key builds nothing again
    get buildViewSettled() {
      const settled = self.settledBuildView
      const drawing = self.nodeExtent
      return (
        settled !== undefined &&
        settled.layout === self.layoutResult &&
        sameAxis(settled.view.axis, self.axisScale) &&
        (contains(settled.view.bounds, paneViewportOf(self)) ||
          (drawing !== undefined && contains(settled.view.bounds, drawing)))
      )
    },
  }))
  .views(self => ({
    // What the drawing is built for: the window last settled (afterAttach),
    // so a gesture rebuilds nothing until it ends, and the pane's view as it
    // is until one is
    get buildView() {
      return self.settledBuildView?.view ?? self.liveBuildView
    },
  }))
  .views(self => ({
    get geometryPainted() {
      return geometryPainted(self)
    },
    get paintSuperseded() {
      return !this.geometryPainted
    },
    // The app-wide readiness contract (AppReadyMarker, @jbrowse/capture)
    // reads this: a declared source still fetching, or a graph whose
    // settled geometry is not on the canvas yet.
    get showLoading() {
      return (
        self.error === undefined &&
        (self.isLoading ||
          self.hasPendingSource ||
          (self.graph !== undefined && !this.geometryPainted))
      )
    },
  }))
  .views(self => ({
    // The selection as a draw-time colour override, keyed by node so it
    // survives a rebuild renumbering the batch, and none while the drawing
    // folds it. The hover is paintHover's, on a layer of its own.
    applySelection(b: Renderer) {
      const id = self.selectedNode
      b.setNodeHighlights(
        id === null || self.folded.has(id)
          ? new Map()
          : new Map([[id, SELECT_BRIGHTEN]]),
      )
    },
    // the hovered node, unless the selection already lights it
    get hoverLayerNode() {
      const { litNode, selectedNode } = self
      return litNode === selectedNode ? null : litNode
    },
    // getDpr(), never a bare `devicePixelRatio`: it is capped at MAX_DPR so
    // this canvas costs what every other canvas in the app costs on a 3x
    // display, and it is the same read `syncCanvasSize` sizes the backing
    // store with. Tracked, so a new ratio repaints rather than leaving the
    // geometry at a different scale from the canvas under it.
    get paintTransform() {
      const dpr = trackedDpr()
      return {
        scaleX: self.scaleX * dpr,
        scaleY: self.scaleY * dpr,
        translateX: self.translateX * dpr,
        translateY: self.translateY * dpr,
        // the thicknesses in the vertex buffer are css px, expanded after
        // this transform, so they need the same ratio
        dpr,
      }
    },
  }))
  .views(self => ({
    // Draws the uploaded batch through the pane's transform
    paint(b: Renderer) {
      b.updateTransform(self.paintTransform)
      // Clear under a reference strip: GraphCanvas lays the paper below the
      // strip, so the linear view's gridlines show through between its blocks
      b.render(self.referenceStripShown ? [0, 0, 0, 0] : PAPER)
    },
  }))
  .views(self => ({
    // What the drawing is built from, `highlight`'s walks lifted, for `view`
    drawingOptions(
      highlight: WalkLift | undefined,
      drawPaths: boolean,
      view: BuildView,
    ) {
      const { graph, nodeById, layoutResult, deletionDrawing } = self
      const spec = self.resolvedSpec
      // walk rows' overlay draws every bar, the reference's among them;
      // its nodes stay in the hit index, so hovering the bar finds them
      const inputs =
        layoutResult &&
        deletionDrawing &&
        layoutGeometryInputs(layoutResult, deletionDrawing, {
          drawsRows: !!self.walkRowBars,
        })
      return graph && nodeById && inputs && spec
        ? {
            ...inputs,
            nodePositions: positionsWithout(
              inputs.nodePositions,
              self.outsideView,
              self.positionsVersion,
            ),
            graph,
            nodeById,
            spec: drawPaths ? spec : { ...spec, paths: { show: false } },
            highlight,
            axis: view.axis,
            viewportBounds: view.bounds,
            // passed so the shared edge-curve cache can tell a drag from a pan
            version: self.positionsVersion,
          }
        : undefined
    },
  }))
  .views(self => ({
    // What a hit test reads of the drawing on the canvas, off the options it
    // was built from and the batch it gave. The layout's own positions and
    // the live scale are tested: walk rows' overlay draws the bars of nodes
    // the batch holds none of, and a point is in the scale on screen, which
    // the batch's own may trail. Facet panels draw no path's colours
    get drawn() {
      const { nodePositions } = self
      const options = self.drawingOptions(
        undefined,
        self.effectiveDrawPaths && !self.facetPanels,
        self.buildView,
      )
      return options && nodePositions
        ? drawnOf(
            { ...options, nodePositions, axis: self.axisScale },
            self.drawnBatch,
          )
        : undefined
    },
  }))
  .views(self => ({
    // The drawing's batch with `highlight`'s walks lifted, for `view`. A
    // caller's autorun rebuilds it when that window moves, when a drag moves
    // the positions, and when any display option read here changes.
    buildDrawing(
      highlight: WalkLift | undefined,
      drawPaths: boolean,
      view = self.buildView,
    ) {
      const options = self.drawingOptions(highlight, drawPaths, view)
      const batch = options && buildGeometry(options)
      const entering = self.morphEntering
      if (
        options &&
        batch &&
        entering &&
        entering.layout === self.layoutResult
      ) {
        fadeEntering(batch, options.graph.edges, entering)
      }
      return batch && { batch, view }
    },
    // Each facet panel's drawing, which the panel paints and the key reads
    get facetDrawings() {
      return self.facetPanels?.map(panel => this.buildDrawing(panel, false))
    },
    // where the hovered node sits on a lifted walk, while one is hovered and
    // the walk's data states it. The pieces of one walk picked alone share
    // one key row (contigScale), which reads a node on any of them
    hoveredOn(walk: LiftedWalk) {
      const id = self.hoveredNode
      const node = id ? self.nodeById?.get(id) : undefined
      const pieces = walk.contigScale
        ? (self.walkLift?.walks ?? []).filter(
            w => w.contigScale === walk.contigScale,
          )
        : [walk]
      const positions = node
        ? pieces.map(w => walkPosition(w, node.id, node.length))
        : []
      const on = positions.find(position => position.onWalk)
      return node && (on ? on.at : 'not on this walk')
    },
    // Why the drawing cannot be written as SVG, which draws the canvas's
    // nodes, or walk rows' bars
    get figureUnavailable() {
      return !self.layoutResult
        ? 'Nothing is drawn yet'
        : self.walkRowGroups
          ? 'The SVG export cannot group walk rows yet: set Group by... to None first'
          : self.drawsNodes || self.walkRowBars
            ? undefined
            : `${layoutModeByValue(self.chosenLayoutMode).label} draws a picture of its own, which the SVG export does not`
    },
    // The drawing as a standalone SVG with its genes, its lifted walks' keys,
    // facet panels and the strip of walk rows; see figureSvg. A track's is
    // the scene its pane shows, framed as the screen frames it and cut where
    // the screen cuts it, its key above. A view's own pane fits it.
    figure() {
      const { graph, layoutResult } = self
      const framed = !!self.host && !self.facetGrid
      const top = self.drawingCut?.top ?? 0
      const shown = self.screenTransform
      return graph && layoutResult && !this.figureUnavailable
        ? figureSvg(graph, layoutResult, {
            spec: {
              ...self.drawnSpec,
              width: self.showsKeyRule ? self.drawingWidth : self.paneWidth,
              height: framed ? self.canvasHeight - top : self.paneCeiling,
              heightMode: undefined,
              growMaxHeight: undefined,
              frame: framed ? 'view' : 'cut',
              walks: self.pickedWalkLayers.map(walkSpecOf),
              rows: { ...self.drawnSpec.rows, show: !!self.walkStripRows },
              genes: self.genesSpec,
            },
            view: framed
              ? { ...shown, translateY: shown.translateY - top }
              : undefined,
            genes: self.showGenes
              ? [...(self.backboneGenes ?? []), ...self.ownGenes]
              : undefined,
            siteGenes: self.showGenes ? self.siteGenes : undefined,
            walkRows: self.walkRowBars,
            walkRowPitch: self.walkRowPitch,
            rowGenes: self.walkRowGenes,
            rowGeneGaps: self.walkRowGeneGaps,
            rowAnnotation: self.walkRowAnnotation,
            walkStrip: self.walkStripRows && {
              rows: self.walkStripRows,
              rowGenes: self.walkRowGenes,
              rowGeneGaps: self.walkRowGeneGaps,
            },
          })
        : undefined
    },
  }))
  .views(self => ({
    // A drawing in its own coordinates that still follows the linear view's
    // pan and zoom as a stretched picture until the re-cut lands. The view
    // drives it, so a horizontal drag or a zoom over it is the view's.
    get followsHostView() {
      const layout = self.layoutResult
      return (
        !!self.host &&
        !self.hostPlacesX &&
        !!layout &&
        !layout.referenceAxis &&
        !layout.pixelRows &&
        !layout.tubeMap &&
        !self.facetGrid
      )
    },
  }))
