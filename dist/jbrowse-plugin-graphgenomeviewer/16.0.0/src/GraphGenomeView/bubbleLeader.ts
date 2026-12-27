import { crosses } from '@jbrowse/bandage-core/overlayLabels'
import { segmentMeetsBox } from '@jbrowse/bandage-core/util/hitDetection'

import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { Box } from '@jbrowse/bandage-core/overlayLabels'

// Which bubble the leader line and its linear-view band follow.

// A bubble stated to lead, by its span on the graph's reference
export interface PinnedLeader {
  refName: string
  start: number
  end: number
  node?: string
  label?: string
  // false draws no line from the strip, only the name under the bubble and
  // the span's outline on the linear views: where the line would cross lanes
  // lifted along the reference
  line?: boolean
  // false outlines no span on the linear views, so the name under the bubble
  // is the pin's only mark
  outline?: boolean
}

// chr9 and 9 name one contig: a pin is written by hand, and an assembly
// answers to either
const sameRef = (a: string, b: string) =>
  a.replace(/^chr/i, '') === b.replace(/^chr/i, '')

// The bubbles that pinned leaders name: for each, the innermost bubble on the
// reference that lies within its span on its refName (holding its node, if it
// names one), or none, so a stale pin draws nothing rather than a wrong line.
// Within, not equal, so a span read off a VCF one bp wider still finds it.
export function pinnedBubbles(
  pins: readonly PinnedLeader[],
  bubbles: readonly MinigraphBubble[],
  refName: string | undefined,
) {
  return pins.map(pin => {
    let best: MinigraphBubble | undefined
    let bestSize = Infinity
    if (refName !== undefined && sameRef(pin.refName, refName)) {
      for (const b of bubbles) {
        if (
          !b.covering &&
          !b.offReference &&
          b.start >= pin.start &&
          b.end <= pin.end
        ) {
          const { inside } = insideNodes(b)
          if (
            (pin.node === undefined || inside.includes(pin.node)) &&
            inside.length < bestSize
          ) {
            best = b
            bestSize = inside.length
          }
        }
      }
    }
    return { pin, bubble: best }
  })
}

// A bubble's segments by name, as bubbleHalos matches them against the
// graph's node names: source and sink at the ends
export function insideNodes(bubble: MinigraphBubble) {
  const names = bubble.segments.split(',').filter(Boolean)
  return { inside: names.slice(1, -1), ends: [names[0]!, names.at(-1)!] }
}

// a drawn node's id is its name and its strand (90054679+)
export const unsigned = (id: string) =>
  /[+-]$/.test(id) ? id.slice(0, -1) : id

interface LeaderSource {
  hoveredBubble: MinigraphBubble | null
  hoveredNode: string | null
  // the hovered node while hover lights nodes
  litNode: string | null
  selectedNode: string | null
  chosenHover: string
  bubbles: MinigraphBubble[]
}

// As the reference strip picks its span (referenceStripLit): a hovered node
// before a hovered bubble, and with hover off only the selection. A node
// leads to the innermost bubble holding it, the one with the fewest nodes
// inside, since an enclosing bubble holds all of a nested one's.
export function leaderBubble(model: LeaderSource) {
  if (
    model.hoveredNode === null &&
    model.hoveredBubble &&
    model.chosenHover !== 'off'
  ) {
    return model.hoveredBubble
  }
  const node = model.litNode ?? model.selectedNode
  if (node === null) {
    return null
  }
  const name = unsigned(node)
  let best: MinigraphBubble | null = null
  let bestSize = Infinity
  for (const b of model.bubbles) {
    if (!b.covering) {
      const { inside } = insideNodes(b)
      if (inside.includes(name) && inside.length < bestSize) {
        best = b
        bestSize = inside.length
      }
    }
  }
  return best
}

// how far apart, in px, the points along a bubble's bounds a leader may end
// at are tried
const END_STEP_PX = 2

// The points along a box's edge, END_STEP_PX apart, corners included
function edgePoints({ x0, x1, y0, y1 }: Box) {
  const along = (from: number, to: number) => {
    const n = Math.max(1, Math.ceil((to - from) / END_STEP_PX))
    return Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)
  }
  return [
    ...along(x0, x1).flatMap(x => [
      { x, y: y0 },
      { x, y: y1 },
    ]),
    ...along(y0, y1).flatMap(y => [
      { x: x0, y },
      { x: x1, y },
    ]),
  ]
}

// Where a leader from `from` to a bubble drawn over `bounds` ends: the
// nearest point of the bounds, so the line stops at the bubble's edge and
// does not cut through its loop, or, where the line there would cross one of
// the `avoid` boxes (the coordinate ticks' and genes' names), the nearest
// point along the bounds' edge it reaches crossing none, and the nearest
// point where every one crosses something
export function leaderEnd(
  from: { x: number; y: number },
  bounds: Box,
  avoid: readonly Box[] = [],
) {
  const nearest = {
    x: Math.min(Math.max(from.x, bounds.x0), bounds.x1),
    y: Math.min(Math.max(from.y, bounds.y0), bounds.y1),
  }
  const inner = {
    x0: bounds.x0 + 1,
    x1: bounds.x1 - 1,
    y0: bounds.y0 + 1,
    y1: bounds.y1 - 1,
  }
  const clear = (to: { x: number; y: number }) => {
    const line = { x1: from.x, y1: from.y, x2: to.x, y2: to.y }
    return (
      !(
        inner.x0 < inner.x1 &&
        inner.y0 < inner.y1 &&
        segmentMeetsBox(from, to, inner)
      ) && avoid.every(box => !crosses(line, box))
    )
  }
  if (clear(nearest)) {
    return nearest
  }
  const length = (p: { x: number; y: number }) =>
    Math.hypot(p.x - from.x, p.y - from.y)
  let best: { x: number; y: number } | undefined
  for (const p of edgePoints(bounds)) {
    if ((!best || length(p) < length(best)) && clear(p)) {
      best = p
    }
  }
  return best ?? nearest
}
