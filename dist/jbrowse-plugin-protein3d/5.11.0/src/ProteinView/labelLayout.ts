/** A label to place: its residue's point on screen and the box its text needs */
export interface LabelRequest {
  x: number
  y: number
  width: number
  height: number
}

/** A placed label: the box's top-left corner and the leader's end on the box */
export interface PlacedLabel {
  boxX: number
  boxY: number
  leaderX: number
  leaderY: number
}

// up-right first, then the other diagonals, each at a longer leader in turn
const DIRECTIONS = [
  [1, -1],
  [-1, -1],
  [1, 1],
  [-1, 1],
] as const
const LEADS = [28, 52, 80]
// a residue's dot, which no box may cover
const DOT_RADIUS = 5

function overlaps(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
) {
  return (
    a.x < b.x + b.width &&
    b.x < a.x + a.width &&
    a.y < b.y + b.height &&
    b.y < a.y + a.height
  )
}

/**
 * Places each label on a diagonal leader from its residue, taking the first
 * candidate whose box stays inside `bounds` and covers no earlier box and no
 * residue's dot, so the labels of neighbouring residues (KRAS G12 and G13)
 * lean apart. A label with no free candidate takes the first.
 */
export function placeLabels(
  requests: readonly LabelRequest[],
  bounds: { width: number; height: number },
): PlacedLabel[] {
  const dots = requests.map(r => ({
    x: r.x - DOT_RADIUS,
    y: r.y - DOT_RADIUS,
    width: DOT_RADIUS * 2,
    height: DOT_RADIUS * 2,
  }))
  const boxes: { x: number; y: number; width: number; height: number }[] = []
  return requests.map(({ x, y, width, height }) => {
    const candidates = LEADS.flatMap(lead =>
      DIRECTIONS.map(([dx, dy]) => {
        const leaderX = x + dx * lead
        const leaderY = y + dy * lead
        return {
          leaderX,
          leaderY,
          box: {
            x: dx > 0 ? leaderX : leaderX - width,
            y: dy > 0 ? leaderY : leaderY - height,
            width,
            height,
          },
        }
      }),
    )
    const free = candidates.find(
      ({ box }) =>
        box.x >= 0 &&
        box.y >= 0 &&
        box.x + width <= bounds.width &&
        box.y + height <= bounds.height &&
        !boxes.some(b => overlaps(b, box)) &&
        !dots.some(d => overlaps(d, box)),
    )
    const { leaderX, leaderY, box } = free ?? candidates[0]!
    boxes.push(box)
    return { boxX: box.x, boxY: box.y, leaderX, leaderY }
  })
}

/**
 * Of a residue's copies projected to the screen, the one nearest the viewer
 * among those Mol* last saw unoccluded, or the nearest of all when none was.
 * A copy outside the canvas, behind the camera or past the far plane (depth
 * outside 0..1) never takes the label: a close-up of one p53 on DNA leaves the
 * other copies, some nearer the viewer, off its edges.
 */
export function nearestInFront<
  T extends { x: number; y: number; depth: number; visible?: boolean },
>(copies: readonly T[], canvas: { width: number; height: number }) {
  const front = copies.filter(
    c =>
      c.depth > 0 &&
      c.depth < 1 &&
      c.x >= 0 &&
      c.x <= canvas.width &&
      c.y >= 0 &&
      c.y <= canvas.height,
  )
  const pool = front.some(c => c.visible) ? front.filter(c => c.visible) : front
  let nearest: T | undefined
  for (const copy of pool) {
    if (copy.depth < (nearest?.depth ?? 1)) {
      nearest = copy
    }
  }
  return nearest
}
