import { isBackbone } from '@jbrowse/bandage-core/anchoredNodes'
import { clampZoom } from '@jbrowse/bandage-core/pipeline'
import {
  buildNeighbors,
  nodeReferenceSpan,
} from '@jbrowse/bandage-core/referenceSpan'
import {
  curvePointAt,
  ownStrand,
  strandSides,
} from '@jbrowse/bandage-core/util/geometry'

import type { HostWindow } from '../host'
import type {
  ReferencePiece,
  ReferenceProfile,
} from '@jbrowse/bandage-core/pipeline'
import type { ReferenceSpan } from '@jbrowse/bandage-core/referenceSpan'
import type {
  Graph,
  GraphNode,
  LayoutResult,
} from '@jbrowse/bandage-core/types'
import type { BezierCurve } from '@jbrowse/bandage-core/util/geometry'

// How many px of the drawing the frame lets go of, each way, per px a stretch
// lies outside the view on the ruler. At 1 a straight reference keeps the
// ruler's scale; below it the scale changes slower as the view pans.
export const FRAME_EASE = { x: 1, y: 0.5 }

interface Span {
  start: number
  end: number
}

interface Point {
  x: number
  y: number
}

// A drawn extent and the stretch of the reference it belongs to; a link's
// is its centre line, which the lanes of lifted walks draw beside
interface PlacedBox {
  start: number
  end: number
  low: Point
  high: Point
  link?: true
}

interface LinkSpan {
  edge: number
  start: number
  end: number
}

export interface FrameParts {
  pieces: readonly ReferencePiece[]
  boxes: readonly PlacedBox[]
  links: readonly LinkSpan[]
}

type Axis = 'x' | 'y'

// Every node's stretch of the reference, as core's countedNodes places it: a
// reference node its own, an allele the stretch between its flanks, and a
// node too deep in an allele for the flank search its neighbour's
function locatedSpans(graph: Graph) {
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]))
  const neighbors = buildNeighbors(graph)
  const spans = new Map<string, ReferenceSpan>()
  for (const { id } of graph.nodes) {
    const span = nodeReferenceSpan({ nodeId: id, nodeById, neighbors })
    if (span) {
      spans.set(id, span)
    }
  }
  let frontier = [...spans.keys()]
  while (frontier.length > 0) {
    const next: string[] = []
    for (const id of frontier) {
      const span = spans.get(id)
      for (const neighborId of neighbors.get(id) ?? []) {
        if (span && !spans.has(neighborId)) {
          spans.set(neighborId, span)
          next.push(neighborId)
        }
      }
    }
    frontier = next
  }
  return spans
}

// Where on the reference a link leaves or enters a node: a reference node's
// end it joins, or an allele's whole stretch. None for an end the cut clipped
// away (core's clipToWindow), which lies past it: framed whole, a link of an
// inversion that runs past the cut shrank the drawing to hold all of its
// arrow, at human chr17:45.54-45.60 Mb to two thirds of the ruler's scale
function joinedAt(
  node: GraphNode,
  side: 'start' | 'end',
  span: ReferenceSpan | undefined,
): ReferenceSpan | undefined {
  if (!isBackbone(node)) {
    return span
  }
  const { length, stable, unclipped } = node
  const atStart =
    (side === 'start') === (ownStrand(node.id) === (stable.strand ?? '+'))
  const bp = atStart ? stable.start : stable.start + length
  const whole = unclipped
    ? atStart
      ? unclipped.start
      : unclipped.start + unclipped.length
    : bp
  return bp === whole ? { start: bp, end: bp } : undefined
}

function boxOf(line: readonly Point[]) {
  const low = { x: Infinity, y: Infinity }
  const high = { x: -Infinity, y: -Infinity }
  for (const { x, y } of line) {
    low.x = Math.min(low.x, x)
    low.y = Math.min(low.y, y)
    high.x = Math.max(high.x, x)
    high.y = Math.max(high.y, y)
  }
  return { low, high }
}

const at = (p: ReferencePiece, bp: number) => {
  const f = (bp - p.bp0) / (p.bp1 - p.bp0)
  return { x: p.x0 + (p.x1 - p.x0) * f, y: p.y0 + (p.y1 - p.y0) * f }
}

// What a frame keeps whole once its stretch of the reference meets the view,
// fixed for one held layout: the reference's piece ends, each counted node
// off it, and each link between two counted nodes, placed on the reference
// by the stretch between the ends it joins. A link's drawn extent is the
// curve the drawing gives it, which frameLinks adds. The marks a coarse cut
// draws from the walk file's events (withWalkEvents) are kept out, so they
// move no part of the drawing a reader holds against the ruler: at chr15:20-30
// Mb on the hosted HPRC tier, the 476 kb skip just past the view's right edge
// widened the frame and moved ENTREP2's name 54 px
export function frameParts(
  graph: Graph,
  layout: LayoutResult,
  profile: ReferenceProfile,
  counted: ReadonlySet<string>,
): FrameParts {
  const spans = locatedSpans(graph)
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]))
  const ends = profile.pieces.flatMap(p => [
    { start: p.bp0, end: p.bp0, low: at(p, p.bp0), high: at(p, p.bp0) },
    { start: p.bp1, end: p.bp1, low: at(p, p.bp1), high: at(p, p.bp1) },
  ])
  const nodes = graph.nodes.flatMap(node => {
    const line = layout.nodePositions[node.id]
    const span = spans.get(node.id)
    return counted.has(node.id) &&
      !isBackbone(node) &&
      !node.walkEvent &&
      span &&
      line?.length
      ? [{ start: span.start, end: span.end, ...boxOf(line) }]
      : []
  })
  const links = graph.edges.flatMap((edge, i) => {
    const from = nodeById.get(edge.from)
    const to = nodeById.get(edge.to)
    const sides = strandSides(edge)
    const a =
      from && counted.has(from.id)
        ? joinedAt(from, sides.from, spans.get(from.id))
        : undefined
    const b =
      to && counted.has(to.id)
        ? joinedAt(to, sides.to, spans.get(to.id))
        : undefined
    return a && b && !edge.walkEvent
      ? [
          {
            edge: i,
            start: Math.min(a.start, b.start),
            end: Math.max(a.end, b.end),
          },
        ]
      : []
  })
  return { pieces: profile.pieces, boxes: [...ends, ...nodes], links }
}

const CURVE_STEPS = 16

// Points along a curve close enough that its box is the curve's own, which
// the control points' box can far exceed for a bow
const curveSamples = (c: BezierCurve) =>
  Array.from({ length: CURVE_STEPS + 1 }, (_, i) =>
    curvePointAt(c, i / CURVE_STEPS),
  )

// The parts with each link boxed by the curves the drawing gives it
export function frameLinks(
  parts: FrameParts,
  curves: ReadonlyMap<number, BezierCurve[]>,
): FrameParts {
  const linked = parts.links.flatMap(({ edge, start, end }) => {
    const drawn = curves.get(edge) ?? []
    return drawn.length > 0
      ? [
          {
            start,
            end,
            ...boxOf(drawn.flatMap(curveSamples)),
            link: true as const,
          },
        ]
      : []
  })
  return { ...parts, boxes: [...parts.boxes, ...linked], links: [] }
}

// How far start..end lies from the window, 0 where any of it is inside
const bpOutside = (window: Span, start: number, end: number) =>
  Math.max(0, window.start - end, start - window.end)

// The reference where the window's ends cross it, which a frame holds whole
function windowEnds({ pieces }: FrameParts, window: Span) {
  const marks: PlacedBox[] = []
  for (const p of pieces) {
    for (const bp of [window.start, window.end]) {
      if (p.bp0 < bp && bp < p.bp1) {
        const point = at(p, bp)
        marks.push({ start: bp, end: bp, low: point, high: point })
      }
    }
  }
  return marks
}

interface Reach {
  low: number
  high: number
  drawn: number
  away: number
  band: number
}

function reachAt(
  marks: readonly (readonly PlacedBox[])[],
  window: Span,
  pxPerBp: number,
  axis: Axis,
  scale: number,
  linkBandPx: number,
): Reach {
  const ease = FRAME_EASE[axis]
  let low = Infinity
  let high = -Infinity
  let lowDrawn = 0
  let highDrawn = 0
  let lowAway = 0
  let highAway = 0
  let lowBand = 0
  let highBand = 0
  for (const list of marks) {
    for (const box of list) {
      const away = pxPerBp * bpOutside(window, box.start, box.end)
      const band = box.link ? linkBandPx / 2 : 0
      const l = box.low[axis] * scale - band + ease * away
      const h = box.high[axis] * scale + band - ease * away
      if (l < low) {
        low = l
        lowDrawn = box.low[axis]
        lowAway = away
        lowBand = band
      }
      if (h > high) {
        high = h
        highDrawn = box.high[axis]
        highAway = away
        highBand = band
      }
    }
  }
  return {
    low,
    high,
    drawn: highDrawn - lowDrawn,
    away: ease * (lowAway + highAway),
    band: lowBand + highBand,
  }
}

const MOST_STEPS = 64

// The largest scale at which the reach fits `room`. The reach is convex in
// the scale, so stepping down to where its widest pair fits lands on it.
function scaleInto(
  marks: readonly (readonly PlacedBox[])[],
  window: Span,
  pxPerBp: number,
  axis: Axis,
  room: number,
  linkBandPx: number,
) {
  let scale = clampZoom(Infinity)
  let reach = reachAt(marks, window, pxPerBp, axis, scale, linkBandPx)
  for (let i = 0; i < MOST_STEPS && reach.high - reach.low > room + 1e-6; i++) {
    scale = Math.max(0, room + reach.away - reach.band) / reach.drawn
    reach = reachAt(marks, window, pxPerBp, axis, scale, linkBandPx)
  }
  return scale
}

// The view as the frame takes it: the window, slid back inside the cut where
// it runs past an end
function framedWindow(cut: Span, window: HostWindow) {
  const shown = window.end - window.start
  const start = Math.max(
    cut.start,
    Math.min(window.start, cut.end - Math.min(shown, cut.end - cut.start)),
  )
  return { start, end: Math.min(cut.end, start + shown) }
}

// The transform that frames the part of a held drawing the window shows: the
// reference in the window, and every counted node and link whose place on
// the reference meets it, whole inside the pads. The rest counts too, drawn
// back by FRAME_EASE of how far outside the window it reaches, so the frame
// follows a pan at a bounded speed and never jumps as a site comes in.
// `lanesPx`, how wide the lifted walks' lanes lie over a link, takes at
// most half the room: many lanes are wider than a short pane, and would leave
// the drawing none.
export function viewFrame(
  parts: FrameParts,
  cut: Span,
  window: HostWindow,
  box: { width: number; height: number },
  pads: {
    padLeft: number
    padTop: number
    padRight: number
    padBottom: number
  },
  lanesPx = 0,
) {
  const roomX = box.width - pads.padLeft - pads.padRight
  const roomY = box.height - pads.padTop - pads.padBottom
  const linkBandPx = Math.min(lanesPx, roomX / 2, roomY / 2)
  const framed = framedWindow(cut, window)
  const pxPerBp = roomX / window.span
  const marks = [parts.boxes, windowEnds(parts, framed)]
  if (parts.boxes.length > 0 && roomX > 0 && roomY > 0) {
    const scale = Math.min(
      scaleInto(marks, framed, pxPerBp, 'x', roomX, linkBandPx),
      scaleInto(marks, framed, pxPerBp, 'y', roomY, linkBandPx),
    )
    const x = reachAt(marks, framed, pxPerBp, 'x', scale, linkBandPx)
    const y = reachAt(marks, framed, pxPerBp, 'y', scale, linkBandPx)
    return {
      scale,
      translateX: pads.padLeft + (roomX - x.low - x.high) / 2,
      translateY: pads.padTop + (roomY - y.low - y.high) / 2,
    }
  }
  return undefined
}
