import {
  boxAt,
  labelWidth,
  overlaps,
} from '@jbrowse/bandage-core/overlayLabels'
import { describe, expect, it } from 'vitest'

import { placeHighlightLabels } from './highlightLabels'

import type { HighlightLabelSource } from './highlightLabels'
import type { HighlightSpan } from './highlightSpans'
import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'
import type { LabelLayout } from '@jbrowse/bandage-core/labelLayout'
import type { Leader } from '@jbrowse/bandage-core/overlayLabels'

const pin = (name: string): GenePin => ({
  gene: { name, refName: 'chr1', start: 0, end: 10, strand: 1, exons: [] },
  exons: '',
  exonsByNode: [],
  nodeIds: new Set(),
  body: [],
  at: { x: 0, y: 0 },
  covered: 1,
  anchored: 1,
  onReference: true,
  walks: 0,
})

const source = (genePins: GenePin[] = []): HighlightLabelSource => ({
  paneWidth: 800,
  canvasHeight: 400,
  legendSize: { width: 0, height: 0 },
  axisScale: { scaleX: 1, scaleY: 1 },
  translateX: 0,
  translateY: 0,
  contigThickness: 10,
  drawnRowLabels: [],
  genePins,
})

const span = (labels: string[]): HighlightSpan => ({
  key: 'chr1:0-10',
  labels,
  path: 'M380,200L420,200',
  labelAt: { x: 400, y: 200 },
})

const layout = (
  genes: { name: string; x: number; y: number; leader?: Leader }[] = [],
): LabelLayout => ({
  bubbles: [],
  ticks: [],
  genes: genes.map(({ name, x, y, leader }) => ({
    item: { pin: pin(name), name },
    x,
    y,
    text: name,
    w: labelWidth(name),
    leader: leader && (() => leader),
  })),
  passes: [],
  names: [],
  sizes: [],
  loopNames: [],
})

const LABEL = "N2's 19 kb element"

// where the label sits with nothing else on the pane
function freeY() {
  const [free] = placeHighlightLabels([span([LABEL])], source(), layout())
  expect(free).toBeDefined()
  return free?.y ?? Number.NaN
}

describe('placeHighlightLabels', () => {
  it('writes a label just over its mark where nothing else is', () => {
    const [placed] = placeHighlightLabels([span([LABEL])], source(), layout())
    expect(placed?.text).toBe(LABEL)
    expect(placed?.x).toBe(400)
    expect(placed?.y).toBeLessThan(200)
  })

  it('moves a label off the gene chips placed over its mark', () => {
    const y = freeY()
    const chips = [
      { name: 'zeel-1', x: 370, y },
      { name: 'peel-1', x: 440, y },
    ]
    const [placed] = placeHighlightLabels(
      [span([LABEL])],
      source(),
      layout(chips),
    )
    const box = placed && boxAt(placed.x, placed.y, placed.w)
    expect(box).toBeDefined()
    for (const chip of chips) {
      expect(
        box && overlaps(box, boxAt(chip.x, chip.y, labelWidth(chip.name))),
      ).toBe(false)
    }
  })

  it('moves a label off a gene chip leader that crosses its mark', () => {
    const y = freeY()
    const leader = { x1: 300, y1: y - 5, x2: 500, y2: y - 5 }
    const [placed] = placeHighlightLabels(
      [span([LABEL])],
      source(),
      layout([{ name: 'zeel-1', x: 100, y: 50, leader }]),
    )
    expect(placed).toBeDefined()
    expect(placed?.y).not.toBe(y)
  })

  it('leaves out a label a gene already writes, and keeps the others', () => {
    expect(
      placeHighlightLabels(
        [span(['peel-1'])],
        source([pin('peel-1')]),
        layout(),
      ),
    ).toEqual([])
    expect(
      placeHighlightLabels(
        [span(['peel-1', LABEL])],
        source([pin('peel-1')]),
        layout(),
      )[0]?.text,
    ).toBe(LABEL)
  })
})
