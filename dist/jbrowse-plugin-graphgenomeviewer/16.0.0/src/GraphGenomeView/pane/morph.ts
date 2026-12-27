import { fadeAbgr } from '@jbrowse/bandage-core/renderer/colorBits'
import { strandSides } from '@jbrowse/bandage-core/util/geometry'

import type { ScreenTransform } from './keepInView'
import type { RenderBatch, Run } from '@jbrowse/bandage-core/renderer/types'
import type {
  Graph,
  LayoutResult,
  NodeSegment,
} from '@jbrowse/bandage-core/types'
import type { EdgeSides } from '@jbrowse/bandage-core/util/geometry'

type Positions = Record<string, NodeSegment[]>

// a link as one of its nodes sees it: the node at its other end, and which
// end of that node it attaches to
interface Attachment {
  id: string
  side: EdgeSides['from']
}

// Morphs above this many nodes snap instead: each frame rebuilds the
// geometry, which past it no longer fits a frame (GRAPH_SCALE_AND_LOD.md)
const MORPH_MAX_NODES = 3000
const MORPH_MS = 350
// the most of the morph one frame may take, so a busy main thread delays
// the motion rather than skipping it
const MORPH_MAX_STEP_MS = 34

function arcPrefix(line: NodeSegment[]) {
  const arc = [0]
  for (let i = 1; i < line.length; i++) {
    arc.push(
      arc[i - 1]! +
        Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y),
    )
  }
  return arc
}

// `line` as `count` points spaced evenly along its length
function resample(line: NodeSegment[], count: number): NodeSegment[] {
  if (line.length === 1 || count === 1) {
    return Array.from({ length: count }, () => ({ ...line[0]! }))
  }
  const arc = arcPrefix(line)
  const total = arc.at(-1)!
  const out: NodeSegment[] = []
  let j = 1
  for (let k = 0; k < count; k++) {
    const at = (total * k) / (count - 1)
    while (j < line.length - 1 && arc[j]! < at) {
      j++
    }
    const span = arc[j]! - arc[j - 1]!
    const f = span > 0 ? (at - arc[j - 1]!) / span : 0
    const a = line[j - 1]!
    const b = line[j]!
    out.push({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f })
  }
  return out
}

// The relaxation that places nodes new to a cut stops once no node moves a
// tenth of a pixel, or at the sweep cap. Over-relaxed, a 3,000-node chain
// shared every 30th node settles in 44 sweeps (~20 ms), where plain
// Gauss-Seidel had not settled at 400; with only its two ends shared it runs
// to the cap in ~50 ms.
const RELAX_SWEEPS = 400
const RELAX_OMEGA = 1.8
const RELAX_TOLERANCE_PX = 0.1

// Where each node of `next` starts a morph from the drawing `prev` left on
// screen. A node both share starts where it was drawn, carried through the
// old transform onto the screen and back through the new one. A node new to
// the drawing starts collapsed on one point, the mean of where its links
// attach to its neighbours, so a new flank grows out of the node it hangs
// from and a new allele out of the line between its two ends. Collapsing on
// one neighbour stretched the link to the other across the pane: 289 px on
// the first frame of a 2x bovine zoom-out, against 162 px this way.
// Anything no shared node reaches starts where it ends. Each start has its
// end's point count, so a frame is a pointwise blend.
export function morphStarts(
  prev: Positions,
  prevTransform: ScreenTransform,
  next: Positions,
  nextTransform: ScreenTransform,
  edges: Graph['edges'],
): Positions {
  const toNext = (p: NodeSegment) => ({
    x:
      (p.x * prevTransform.scaleX +
        prevTransform.translateX -
        nextTransform.translateX) /
      nextTransform.scaleX,
    y:
      (p.y * prevTransform.scaleY +
        prevTransform.translateY -
        nextTransform.translateY) /
      nextTransform.scaleY,
  })
  const starts: Positions = {}
  for (const [id, line] of Object.entries(next)) {
    const before = prev[id]
    if (before?.length && line.length) {
      starts[id] = resample(before.map(toNext), line.length)
    }
  }

  const neighbours = new Map<string, Attachment[]>()
  const link = (id: string, other: Attachment) => {
    const list = neighbours.get(id)
    if (list) {
      list.push(other)
    } else {
      neighbours.set(id, [other])
    }
  }
  for (const edge of edges) {
    const { from, to } = edge
    if (from !== to && next[from]?.length && next[to]?.length) {
      const sides = strandSides(edge)
      link(from, { id: to, side: sides.to })
      link(to, { id: from, side: sides.from })
    }
  }

  const point = new Map<string, NodeSegment>()
  const attachedAt = (n: Attachment) =>
    point.get(n.id) ??
    (n.side === 'start' ? starts[n.id]![0]! : starts[n.id]!.at(-1)!)
  const queue = Object.keys(starts)
  const placed: string[] = []
  for (const id of queue) {
    for (const n of neighbours.get(id) ?? []) {
      if (starts[n.id] || point.has(n.id)) {
        continue
      }
      const back = neighbours.get(n.id)!.find(m => m.id === id)!
      point.set(n.id, { ...attachedAt(back) })
      queue.push(n.id)
      placed.push(n.id)
    }
  }
  // the sweep reads arrays: what the shared neighbours pull with is summed
  // once, and each placed node keeps the placed ones it links to by index
  const index = new Map(placed.map((id, i) => [id, i]))
  const px = new Float64Array(placed.map(id => point.get(id)!.x))
  const py = new Float64Array(placed.map(id => point.get(id)!.y))
  const pullX = new Float64Array(placed.length)
  const pullY = new Float64Array(placed.length)
  const links = placed.map((id, i) =>
    neighbours.get(id)!.flatMap(n => {
      const j = index.get(n.id)
      if (j === undefined) {
        const p = attachedAt(n)
        pullX[i]! += p.x
        pullY[i]! += p.y
        return []
      }
      return [j]
    }),
  )
  const degree = placed.map(id => neighbours.get(id)!.length)
  for (let sweep = 0; sweep < RELAX_SWEEPS; sweep++) {
    let moved = 0
    for (let i = 0; i < placed.length; i++) {
      let x = pullX[i]!
      let y = pullY[i]!
      for (const j of links[i]!) {
        x += px[j]!
        y += py[j]!
      }
      const dx = RELAX_OMEGA * (x / degree[i]! - px[i]!)
      const dy = RELAX_OMEGA * (y / degree[i]! - py[i]!)
      moved = Math.max(
        moved,
        Math.abs(dx * nextTransform.scaleX) +
          Math.abs(dy * nextTransform.scaleY),
      )
      px[i]! += dx
      py[i]! += dy
    }
    if (moved < RELAX_TOLERANCE_PX) {
      break
    }
  }
  placed.forEach((id, i) => {
    starts[id] = next[id]!.map(() => ({ x: px[i]!, y: py[i]! }))
  })
  for (const [id, line] of Object.entries(next)) {
    starts[id] ??= line.map(p => ({ ...p }))
  }
  return starts
}

function nearest(line: NodeSegment[], p: NodeSegment) {
  let best = 0
  let bestDistance = Infinity
  line.forEach((q, k) => {
    const d = (q.x - p.x) ** 2 + (q.y - p.y) ** 2
    if (d < bestDistance) {
      bestDistance = d
      best = k
    }
  })
  return best
}

// Where each deletion route starts: its end shape moved as its two nodes
// move, each point by the blend of the displacements at the node points its
// ends attach to. Routes are keyed by their link's index into `edges`.
export function routeStarts(
  routes: Record<number, NodeSegment[]>,
  edges: Graph['edges'],
  nodeStarts: Positions,
  nodeEnds: Positions,
): Positions {
  const shift = (id: string, at: NodeSegment) => {
    const a = nodeStarts[id]
    const b = nodeEnds[id]
    if (!a || !b || b.length === 0) {
      return { x: 0, y: 0 }
    }
    const k = nearest(b, at)
    return { x: a[k]!.x - b[k]!.x, y: a[k]!.y - b[k]!.y }
  }
  return Object.fromEntries(
    Object.entries(routes).map(([key, line]) => {
      const edge = edges[Number(key)]
      const d0 = shift(edge?.from ?? '', line[0]!)
      const d1 = shift(edge?.to ?? '', line.at(-1)!)
      return [
        key,
        line.map((p, k) => {
          const f = line.length > 1 ? k / (line.length - 1) : 0
          return {
            x: p.x + d0.x + (d1.x - d0.x) * f,
            y: p.y + d0.y + (d1.y - d0.y) * f,
          }
        }),
      ]
    }),
  )
}

// The nodes a morph brings into the drawing, and how far they have faded in.
// `layout` is the layout they are new to, so a frame left over from a morph
// cut short fades nothing in the next.
export interface MorphEntering {
  layout: object
  ids: ReadonlySet<string>
  alpha: number
}

// Fades the strokes of entering nodes and of every link touching one, so a
// link that starts long, from a new node to a far neighbour, is not seen
// until the morph has drawn it in. The batch is built fresh each frame, so
// its colours are rewritten in place.
export function fadeEntering(
  batch: RenderBatch,
  edges: Graph['edges'],
  { ids, alpha }: MorphEntering,
) {
  const fade = (items: { color: number }[], run: Run | undefined) => {
    for (let k = 0; run && k < run.count; k++) {
      const item = items[run.start + k]!
      item.color = fadeAbgr(item.color, alpha)
    }
  }
  for (const id of ids) {
    fade(batch.nodeStrokes, batch.nodeStrokeRuns.get(id))
  }
  edges.forEach(({ from, to }, i) => {
    if (ids.has(from) || ids.has(to)) {
      fade(batch.edgeCurves, batch.edgeCurveRuns.get(i))
      fade(batch.arrows, batch.arrowRuns.get(i))
    }
  })
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2
}

// A layout change slides only between two free-placed drawings that share a
// node: a reference axis, walk rows, a tube map or a facet grid places nodes
// by rule, past MORPH_MAX_NODES a frame's geometry rebuild no longer fits in
// a frame, and with no node in common, as across a cut's fine and coarse
// tiers, every node would fade in from nothing over a blank track
export function canMorph(
  previous: LayoutResult,
  next: LayoutResult,
  nodeCount: number,
  faceted: boolean,
) {
  return !(
    previous.referenceAxis ||
    next.referenceAxis ||
    previous.pixelRows ||
    next.pixelRows ||
    next.tubeMap ||
    faceted ||
    nodeCount > MORPH_MAX_NODES ||
    !Object.keys(next.nodePositions).some(id => id in previous.nodePositions)
  )
}

export function motionAllowed() {
  return (
    typeof requestAnimationFrame !== 'undefined' &&
    !(
      'matchMedia' in window &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
  )
}

// Calls `blend` with the eased progress once a frame for MORPH_MS while
// `isLive` holds, then `onEnd`. `finish` jumps to the last frame, as does a
// morph cut short, since the layout cache keeps the positions it blends.
export function runMorph(
  blend: (t: number) => void,
  isLive: () => boolean,
  onEnd: () => void,
) {
  const run = {
    frame: 0,
    finish: () => {
      blend(1)
    },
  }
  let elapsed = 0
  let last = performance.now()
  const step = () => {
    if (!isLive()) {
      blend(1)
      onEnd()
      return
    }
    const now = performance.now()
    elapsed += Math.min(now - last, MORPH_MAX_STEP_MS)
    last = now
    const t = Math.min(1, elapsed / MORPH_MS)
    blend(easeInOut(t))
    if (t < 1) {
      run.frame = requestAnimationFrame(step)
    } else {
      onEnd()
    }
  }
  run.frame = requestAnimationFrame(step)
  return run
}

// Writes the blend of `starts` and `ends` at `t` into `into` IN PLACE, the
// way a node drag moves positions (settingActions' moveNode)
export function blendInto(
  into: Positions,
  starts: Positions,
  ends: Positions,
  t: number,
) {
  for (const [id, line] of Object.entries(into)) {
    const a = starts[id]
    const b = ends[id]
    if (!a || !b) {
      continue
    }
    line.forEach((p, k) => {
      p.x = t === 1 ? b[k]!.x : a[k]!.x + (b[k]!.x - a[k]!.x) * t
      p.y = t === 1 ? b[k]!.y : a[k]!.y + (b[k]!.y - a[k]!.y) * t
    })
  }
}
