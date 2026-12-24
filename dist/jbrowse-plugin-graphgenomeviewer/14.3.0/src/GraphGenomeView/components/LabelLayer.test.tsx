import { render } from '@testing-library/react'

import LabelLayer, { chipReadoutAt } from './LabelLayer'

import type { GraphPaneModel } from '../model'
import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'

const pin: GenePin = {
  gene: {
    name: 'CFHR3',
    refName: 'HG00097#1#CM1',
    start: 5011,
    end: 5019,
    strand: 1,
    exons: [],
  },
  exons: '',
  exonsByNode: [],
  nodeIds: new Set(['h0+']),
  at: { x: 0, y: 0 },
  covered: 1,
  anchored: 1,
  body: [],
  onReference: false,
  walks: 1,
}

test("a chip's readout names the gene as the chip does, a copy with its haplotype, and gives its span 1-based on its contig", () => {
  const name = 'CFHR3 · HG00097#1'
  const genes = [{ item: { pin, name }, x: 100, y: 50, w: 90, text: name }]
  expect(chipReadoutAt({ genes }, 100, 50)).toEqual({
    label: name,
    readout: 'CM1:5,012-5,019',
  })
  expect(chipReadoutAt({ genes }, 400, 50)).toBeUndefined()
})

test("a pass's name is drawn in its thread's colour, with a leader to the thread", () => {
  const ink = 0xff_00_80_ff
  const model = {
    overlayLabels: {
      bubbles: [],
      genes: [],
      ticks: [],
      sizes: [],
      loopNames: [],
      passes: [
        {
          item: { walk: 'hap#1#ctg', pass: 0, ink, at: { x: 200, y: 120 } },
          x: 200,
          y: 112,
          w: 40,
          text: 'pass 1',
        },
      ],
    },
    highlightLabels: [],
    paneWidth: 400,
    canvasHeight: 300,
    hoveredBubble: null,
    bubbleFaded: () => false,
    bubbleIsOpen: () => false,
  }
  const { getAllByTestId } = render(
    <svg>
      <LabelLayer model={model as unknown as GraphPaneModel} />
    </svg>,
  )
  const [label] = getAllByTestId('graph-pass-label')
  expect(label!.textContent).toBe('pass 1')
  expect(label!.querySelector('line')!.getAttribute('stroke')).toBe(
    'rgba(255,128,0,1)',
  )
})

test('reference ticks are drawn as core placed them, a grey tick and its coordinate over a white halo', () => {
  const tick = {
    node: '1+',
    refName: 'chr1',
    coordinate: 75_080_000,
    text: '75,080,000',
    x1: 100,
    y1: 100,
    x2: 100,
    y2: 92,
    x: 100,
    y: 84,
    box: { x0: 70, x1: 130, y0: 75, y1: 88 },
  }
  const model = {
    overlayLabels: {
      bubbles: [],
      genes: [],
      ticks: [],
      sizes: [],
      loopNames: [],
      passes: [],
      referenceTicks: [tick],
    },
    highlightLabels: [],
    paneWidth: 400,
    canvasHeight: 300,
    hoveredBubble: null,
    bubbleFaded: () => false,
    bubbleIsOpen: () => false,
  }
  const { getByTestId } = render(
    <svg>
      <LabelLayer model={model as unknown as GraphPaneModel} />
    </svg>,
  )
  const ticks = getByTestId('graph-reference-ticks')
  expect(ticks.textContent).toBe('75,080,000')
  const [halo, line] = ticks.querySelectorAll('line')
  expect(halo!.getAttribute('stroke')).toBe('#fff')
  expect(line!.getAttribute('stroke')).toBe('#555')
  expect(line!.getAttribute('y2')).toBe('92')
  expect(ticks.querySelector('text')!.getAttribute('font-size')).toBe('10')
})

test("a loop's name is drawn where it is the only label", () => {
  const model = {
    overlayLabels: {
      bubbles: [],
      genes: [],
      ticks: [],
      sizes: [],
      passes: [],
      loopNames: [
        { item: { node: 'a' }, x: 100, y: 50, w: 60, text: 'HG002, 3 kb' },
      ],
    },
    highlightLabels: [],
    paneWidth: 400,
    canvasHeight: 300,
    hoveredBubble: null,
    notDrawn: new Set(),
  } as unknown as GraphPaneModel
  const { getByTestId } = render(<LabelLayer model={model} />)
  expect(getByTestId('graph-loop-name').textContent).toContain('HG002, 3 kb')
})
