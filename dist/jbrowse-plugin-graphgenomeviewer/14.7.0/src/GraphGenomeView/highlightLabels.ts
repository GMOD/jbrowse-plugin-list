import { rowLabelBox } from '@jbrowse/bandage-core/graphLabels'
import { keyColumnBox } from '@jbrowse/bandage-core/keyColumn'
import { HALO_FACTOR } from '@jbrowse/bandage-core/labelLayout'
import {
  LABEL_PAD,
  LABEL_PX,
  boxAt,
  labelWidth,
  occupancy,
  placeLabels,
} from '@jbrowse/bandage-core/overlayLabels'
import { segmentMeetsBox } from '@jbrowse/bandage-core/util/hitDetection'

import type { HighlightSpan } from './highlightSpans'
import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'
import type { KeyFrame } from '@jbrowse/bandage-core/keyColumn'
import type { LabelLayout } from '@jbrowse/bandage-core/labelLayout'
import type { Box, Leader } from '@jbrowse/bandage-core/overlayLabels'
import type { AxisScale } from '@jbrowse/bandage-core/util/geometry'

const WIDTH_FACTOR = 1.6
const MAX_OVERHANG_PX = 24
const GAP_PX = 3
const STACK = 4
const TOPMOST_BASELINE = LABEL_PX + LABEL_PAD

export const highlightStrokePx = (contigThickness: number) =>
  Math.min(
    contigThickness * HALO_FACTOR * WIDTH_FACTOR,
    contigThickness + MAX_OVERHANG_PX,
  )

export interface HighlightLabelSource extends KeyFrame {
  axisScale: AxisScale
  translateX: number
  translateY: number
  contigThickness: number
  drawnRowLabels: { label: string; y: number }[]
  genePins: GenePin[]
  // where a key over the drawing lies, in place of its column
  keyBoxes?: Box[]
}

// Its labels but those a gene's own chip already writes
function highlightLabelText(
  span: HighlightSpan,
  geneNames: ReadonlySet<string>,
) {
  return span.labels.filter(label => !geneNames.has(label)).join(', ')
}

function takenBy(m: HighlightLabelSource, placed: LabelLayout) {
  const { scaleY } = m.axisScale
  const boxes: Box[] = [
    ...(m.keyBoxes ?? [keyColumnBox(m)]),
    ...m.drawnRowLabels.map(({ label, y }) =>
      rowLabelBox(label, y * scaleY + m.translateY),
    ),
    ...(m.referenceStripZonePx
      ? [{ x0: 0, x1: m.paneWidth, y0: 0, y1: m.referenceStripZonePx }]
      : []),
    ...[...placed.bubbles, ...placed.genes, ...placed.passes].map(l =>
      boxAt(l.x, l.y, l.w),
    ),
    ...placed.sizes.map(({ x, y, text }) => {
      const w = labelWidth(text)
      return {
        x0: x - w / 2,
        x1: x + w / 2,
        y0: y - LABEL_PX,
        y1: y + LABEL_PX,
      }
    }),
  ]
  const leaders: Leader[] = [...placed.genes, ...placed.passes].flatMap(l => {
    const leader = l.leader?.(l.x, l.y)
    return leader ? [leader] : []
  })
  return { boxes, leaders }
}

export function placeHighlightLabels(
  spans: readonly HighlightSpan[],
  m: HighlightLabelSource,
  placed: LabelLayout,
) {
  const geneNames = new Set(m.genePins.map(pin => pin.gene.name))
  const { scaleX, scaleY } = m.axisScale
  const lift = highlightStrokePx(m.contigThickness) / 2 + GAP_PX
  const { boxes, leaders } = takenBy(m, placed)
  const crossesLeader = (box: Box) =>
    leaders.some(({ x1, y1, x2, y2 }) =>
      segmentMeetsBox({ x: x1, y: y1 }, { x: x2, y: y2 }, box),
    )
  const frame = { width: m.paneWidth, height: m.canvasHeight }
  return placeLabels(
    spans.flatMap(span => {
      const text = highlightLabelText(span, geneNames)
      return text
        ? [
            {
              item: span,
              x: m.translateX + scaleX * span.labelAt.x,
              y: Math.max(
                TOPMOST_BASELINE,
                m.translateY + scaleY * span.labelAt.y - lift,
              ),
              text,
              stack: STACK,
              slide: labelWidth(text) / 2,
              cost: (box: Box) => (crossesLeader(box) ? Infinity : 0),
            },
          ]
        : []
    }),
    frame,
    occupancy(frame, boxes),
    boxes,
  )
}
