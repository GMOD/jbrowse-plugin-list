import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'

// Which bubble the leader line and its linear-view band follow.

// A bubble stated to lead, by its span on the graph's reference
export interface PinnedLeader {
  refName: string
  start: number
  end: number
  node?: string
  label?: string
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
