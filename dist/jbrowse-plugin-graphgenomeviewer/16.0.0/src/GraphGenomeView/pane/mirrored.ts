import type { ReferenceProfile } from '@jbrowse/bandage-core/pipeline'
import type { LayoutResult, NodeSegment } from '@jbrowse/bandage-core/types'

const mirrorLines = <T extends Record<string | number, NodeSegment[]>>(
  lines: T,
) =>
  Object.fromEntries(
    Object.entries(lines).map(([key, line]) => [
      key,
      line.map(p => ({ ...p, x: -p.x })),
    ]),
  ) as T

const negated = (x: number | undefined) => (x === undefined ? undefined : -x)

const mirrors = new WeakMap<LayoutResult, LayoutResult>()

/**
 * A force layout reading right to left, as a linear view that shows its
 * sequence reversed does: x mirrored and y kept, so an allele stays under the
 * reference and a deletion over it. One mirror a layout, so a cut shown again
 * finds what was read off its drawing
 */
export function mirroredLayout(layout: LayoutResult): LayoutResult {
  const held = mirrors.get(layout)
  if (held) {
    return held
  }
  const { nodePositions, deletionRoutes, extent, frame } = layout
  const mirrored: LayoutResult = {
    ...layout,
    nodePositions: mirrorLines(nodePositions),
    ...(deletionRoutes ? { deletionRoutes: mirrorLines(deletionRoutes) } : {}),
    ...(extent
      ? {
          extent: {
            ...extent,
            minX: negated(extent.maxX),
            maxX: negated(extent.minX),
          },
        }
      : {}),
    ...(frame
      ? { frame: { ...frame, minX: -frame.maxX, maxX: -frame.minX } }
      : {}),
  }
  mirrors.set(layout, mirrored)
  return mirrored
}

/**
 * The reference of a mirrored layout by bp counted down from 0, which runs left
 * to right with its x as a forward one's bp does, for what places a drawing
 * against a ruler: a window start-end is -end to -start on it
 */
export function countedDown({
  pieces,
  ends,
}: ReferenceProfile): ReferenceProfile {
  return {
    pieces: pieces
      .map(p => ({
        bp0: -p.bp1,
        bp1: -p.bp0,
        x0: p.x1,
        x1: p.x0,
        y0: p.y1,
        y1: p.y0,
      }))
      .reverse(),
    ends: ends.map(e => ({ ...e, bp: -e.bp })).reverse(),
  }
}
