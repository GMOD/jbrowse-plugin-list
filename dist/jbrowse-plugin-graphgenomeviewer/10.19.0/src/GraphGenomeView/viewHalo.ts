import type {
  GraphKey,
  GraphKeySectionId,
} from '@jbrowse/bandage-core/graphKey'
import type { ReferencePiece } from '@jbrowse/bandage-core/pipeline'

// The soft band behind the drawn reference inside the linear view: a grey of
// no hue, so it says nothing of position, haplotypes or length, and a soft
// edge, so it reads as a shaded region rather than as a bubble's crisp
// slate halo
export const VIEW_HALO_COLOR = '#8c8c8c'
export const VIEW_HALO_OPACITY = 0.5
// as wide as this many of the reference's own strokes, its edge blurred over
// one and a half strokes
export const VIEW_HALO_STROKES = 8
export const VIEW_HALO_KEY = 'shaded: in view'
export const VIEW_HALO_ENTRY = 'view-halo'

// Each piece of the drawn reference cut to the view's bp, in layout units
export function inViewReference(
  pieces: readonly ReferencePiece[],
  view: { start: number; end: number },
) {
  return pieces.flatMap(p => {
    const lo = Math.max(p.bp0, view.start)
    const hi = Math.min(p.bp1, view.end)
    const at = (bp: number) => (bp - p.bp0) / (p.bp1 - p.bp0)
    return hi > lo
      ? [
          {
            bp0: lo,
            bp1: hi,
            x0: p.x0 + (p.x1 - p.x0) * at(lo),
            y0: p.y0 + (p.y1 - p.y0) * at(lo),
            x1: p.x0 + (p.x1 - p.x0) * at(hi),
            y1: p.y0 + (p.y1 - p.y0) * at(hi),
          },
        ]
      : []
  })
}

const BEFORE_HALO = new Set<GraphKeySectionId>([
  'ramp',
  'walks',
  'node-width',
  'link-width',
])

// The key with the band's one line among the marks; its swatch is the
// plugin's, keyRow's
export function withViewHalo(key: GraphKey): GraphKey {
  const entry = { key: VIEW_HALO_ENTRY, text: VIEW_HALO_KEY }
  return key.some(section => section.id === 'halo')
    ? key.map(section =>
        section.id === 'halo'
          ? { ...section, entries: [...section.entries, entry] }
          : section,
      )
    : [
        ...key.filter(section => BEFORE_HALO.has(section.id)),
        { id: 'halo' as const, group: 'Marks', entries: [entry] },
        ...key.filter(section => !BEFORE_HALO.has(section.id)),
      ]
}
