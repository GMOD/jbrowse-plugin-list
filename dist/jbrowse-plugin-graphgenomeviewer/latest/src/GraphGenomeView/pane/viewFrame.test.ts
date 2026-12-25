import { expect, test } from 'vitest'

import { FRAME_EASE, frameLinks, frameParts, viewFrame } from './viewFrame'

import type { FrameParts } from './viewFrame'
import type { Graph, LayoutResult } from '@jbrowse/bandage-core/types'

const PADS = { padLeft: 10, padTop: 30, padRight: 10, padBottom: 10 }
const BOX = { width: 1020, height: 440 }
const ROOM = { x: 1000, y: 400 }
const CUT = { start: 0, end: 4000 }

const windowAt = (start: number, span = 1000) => ({
  refName: 'chr1',
  assemblyName: 'ref',
  start,
  end: start + span,
  bpPerPx: span / BOX.width,
  span,
  regionStart: 0,
  regionEnd: 4000,
})

function partsOf(
  at: (bp: number) => { x: number; y: number },
  allele?: { x: number; y: number }[],
) {
  const pieces = Array.from({ length: 160 }, (_, i) => {
    const bp0 = i * 25
    const bp1 = bp0 + 25
    const a = at(bp0)
    const b = at(bp1)
    return { bp0, bp1, x0: a.x, x1: b.x, y0: a.y, y1: b.y }
  })
  const reference = (id: string, start: number, length: number) => ({
    id,
    name: id,
    length,
    depth: 1,
    stable: { refName: 'chr1', start, rank: 0 },
  })
  const graph: Graph = {
    name: 'g',
    nodes: [
      reference('r1', 0, 1500),
      reference('r2', 1600, 2400),
      { id: 'a', name: 'a', length: 300, depth: 1 },
    ],
    edges: [
      { from: 'r1', to: 'a', fromStrand: '+', toStrand: '+' },
      { from: 'a', to: 'r2', fromStrand: '+', toStrand: '+' },
    ],
  }
  const layout: LayoutResult = { nodePositions: { a: allele ?? [] } }
  return frameParts(
    graph,
    layout,
    { pieces, ends: [] },
    new Set(['r1', 'r2', 'a']),
  )
}

const turn = (bp: number) => (bp / 4000) * Math.PI * 1.7
const curled = (bp: number) => ({
  x: 300 * Math.cos(turn(bp)),
  y: 300 * Math.sin(turn(bp)),
})
const straight = (bp: number) => ({ x: bp / 4, y: 7 })
const loop = [
  { x: -300, y: 150 },
  { x: -500, y: 260 },
  { x: -260, y: 190 },
]

const frameAt = (parts: FrameParts, start: number, span?: number) =>
  viewFrame(parts, CUT, windowAt(start, span), BOX, PADS) ?? {
    scale: NaN,
    translateX: NaN,
    translateY: NaN,
  }

test('a straight reference keeps the ruler scale and place', () => {
  const parts = partsOf(straight)
  for (const start of [0, 700, 3000]) {
    const { scale, translateX } = frameAt(parts, start)
    expect(scale).toBeCloseTo(4)
    expect((start / 4) * scale + translateX).toBeCloseTo(PADS.padLeft)
  }
})

test('the reference in the window, and an allele that meets it, are whole in the pads', () => {
  const parts = partsOf(curled, loop)
  for (let start = 0; start <= 3000; start += 50) {
    const t = frameAt(parts, start)
    const points = [
      ...Array.from({ length: 41 }, (_, i) => curled(start + i * 25)),
      ...(start <= 1600 && start + 1000 >= 1500 ? loop : []),
    ]
    for (const p of points) {
      const x = p.x * t.scale + t.translateX
      const y = p.y * t.scale + t.translateY
      expect(x).toBeGreaterThanOrEqual(PADS.padLeft - 0.01)
      expect(x).toBeLessThanOrEqual(BOX.width - PADS.padRight + 0.01)
      expect(y).toBeGreaterThanOrEqual(PADS.padTop - 0.01)
      expect(y).toBeLessThanOrEqual(BOX.height - PADS.padBottom + 0.01)
    }
  }
})

test('a pan changes the scale no faster than the ease over the room, as a site enters too', () => {
  const parts = partsOf(curled, loop)
  const fastest = 2 * Math.max(FRAME_EASE.x / ROOM.x, FRAME_EASE.y / ROOM.y)
  for (let start = 0; start < 3000; start += 1) {
    const a = frameAt(parts, start)
    const b = frameAt(parts, start + 1)
    expect(Math.abs(Math.log(b.scale / a.scale))).toBeLessThanOrEqual(
      fastest * 1.001,
    )
  }
})

test('a zoom in inside the cut never draws it smaller, and draws it larger where it is curled', () => {
  const parts = partsOf(curled, loop)
  const scales = [0, 1, 2, 3, 4].map(i => {
    const span = 1000 / Math.SQRT2 ** i
    return frameAt(parts, 2000 - span / 2, span).scale
  })
  scales.slice(1).forEach((scale, i) => {
    expect(scale).toBeGreaterThan((scales[i] ?? Infinity) * 1.02)
  })
})

test('a window past the cut frames the cut end', () => {
  const parts = partsOf(curled, loop)
  expect(frameAt(parts, 3400)).toEqual(frameAt(parts, 3000))
})

const insidePads = (
  t: { scale: number; translateX: number; translateY: number },
  points: readonly { x: number; y: number }[],
) =>
  points.every(p => {
    const x = p.x * t.scale + t.translateX
    const y = p.y * t.scale + t.translateY
    return (
      x >= PADS.padLeft - 0.01 &&
      x <= BOX.width - PADS.padRight + 0.01 &&
      y >= PADS.padTop - 0.01 &&
      y <= BOX.height - PADS.padBottom + 0.01
    )
  })

test('a link whose skipped stretch meets the window is whole as its drawn curve bows, past its chord, and one far from it is not held', () => {
  const pieces = Array.from({ length: 160 }, (_, i) => {
    const bp0 = i * 25
    const bp1 = bp0 + 25
    const a = curled(bp0)
    const b = curled(bp1)
    return { bp0, bp1, x0: a.x, x1: b.x, y0: a.y, y1: b.y }
  })
  const reference = (id: string, start: number, length: number) => ({
    id,
    name: id,
    length,
    depth: 1,
    stable: { refName: 'chr1', start, rank: 0 },
  })
  const graph: Graph = {
    name: 'g',
    nodes: [reference('r1', 0, 1500), reference('r2', 1600, 2400)],
    edges: [{ from: 'r1', to: 'r2', fromStrand: '+', toStrand: '+' }],
  }
  const layout: LayoutResult = {
    nodePositions: {
      r1: [curled(0), curled(1500)],
      r2: [curled(1600), curled(4000)],
    },
  }
  const parts = frameParts(
    graph,
    layout,
    { pieces, ends: [] },
    new Set(['r1', 'r2']),
  )
  expect(parts.links).toEqual([{ edge: 0, start: 1500, end: 1600 }])
  const from = curled(1500)
  const to = curled(1600)
  const bow = {
    x0: from.x,
    y0: from.y,
    cx0: 900,
    cy0: -700,
    cx1: 900,
    cy1: -700,
    x1: to.x,
    y1: to.y,
  }
  const drawn = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20
    const u = 1 - t
    return {
      x:
        u * u * u * bow.x0 +
        3 * u * t * (bow.cx0 * u + bow.cx1 * t) +
        t * t * t * bow.x1,
      y:
        u * u * u * bow.y0 +
        3 * u * t * (bow.cy0 * u + bow.cy1 * t) +
        t * t * t * bow.y1,
    }
  })
  const curved = frameLinks(parts, new Map([[0, [bow]]]))
  expect(insidePads(frameAt(curved, 1000), drawn)).toBe(true)
  expect(insidePads(frameAt(parts, 1000), drawn)).toBe(false)
  expect(insidePads(frameAt(curved, 3000), drawn)).toBe(false)
})

test('a link that joins reference the cut clipped away holds no part of the frame, and one that joins reference in it does', () => {
  // an inversion from r2's start to past the cut, whose arrow runs over all of r2
  const node = (id: string, start: number, length: number, whole = length) => ({
    id,
    name: id,
    length,
    depth: 1,
    stable: { refName: 'chr1', start, rank: 0 },
    ...(whole === length ? {} : { unclipped: { start, length: whole } }),
  })
  const scaleWith = (whole: number) => {
    const graph: Graph = {
      name: 'g',
      nodes: [node('r1', 0, 1500), node('r2', 1500, 2500, whole)],
      edges: [{ from: 'r1', to: 'r2', fromStrand: '+', toStrand: '-' }],
    }
    const layout: LayoutResult = { nodePositions: {} }
    const pieces = [
      { bp0: 0, bp1: 1500, x0: 0, x1: 375, y0: 7, y1: 7 },
      { bp0: 1500, bp1: 4000, x0: 375, x1: 1000, y0: 7, y1: 7 },
    ]
    const parts = frameLinks(
      frameParts(graph, layout, { pieces, ends: [] }, new Set(['r1', 'r2'])),
      new Map([
        [
          0,
          [
            {
              x0: 375,
              y0: 5,
              cx0: 600,
              cy0: 5,
              cx1: 800,
              cy1: 5,
              x1: 1000,
              y1: 5,
            },
          ],
        ],
      ]),
    )
    return frameAt(parts, 1000).scale
  }
  // the ruler's scale, as in the first test
  expect(scaleWith(900_000)).toBeCloseTo(4)
  expect(scaleWith(2500)).toBeLessThan(2.5)
})

test('a link drawn as a band of lifted lanes is whole in the pads by half the band either side of its centre line', () => {
  const pieces = Array.from({ length: 160 }, (_, i) => {
    const bp0 = i * 25
    const bp1 = bp0 + 25
    const a = curled(bp0)
    const b = curled(bp1)
    return { bp0, bp1, x0: a.x, x1: b.x, y0: a.y, y1: b.y }
  })
  const reference = (id: string, start: number, length: number) => ({
    id,
    name: id,
    length,
    depth: 1,
    stable: { refName: 'chr1', start, rank: 0 },
  })
  const graph: Graph = {
    name: 'g',
    nodes: [reference('r1', 0, 1500), reference('r2', 1600, 2400)],
    edges: [{ from: 'r1', to: 'r2', fromStrand: '+', toStrand: '+' }],
  }
  const parts = frameParts(
    graph,
    { nodePositions: { r1: [curled(0)], r2: [curled(4000)] } },
    { pieces, ends: [] },
    new Set(['r1', 'r2']),
  )
  const from = curled(1500)
  const to = curled(1600)
  const bow = {
    x0: from.x,
    y0: from.y,
    cx0: 900,
    cy0: -700,
    cx1: 900,
    cy1: -700,
    x1: to.x,
    y1: to.y,
  }
  const curved = frameLinks(parts, new Map([[0, [bow]]]))
  const band = 30
  const framed = (bandPx: number) =>
    viewFrame(curved, CUT, windowAt(1000), BOX, PADS, bandPx)!
  // the bow's far tip, pushed out by half the band
  const reach = (t: { scale: number }) => {
    const tip = { x: -Infinity, y: Infinity }
    for (let i = 0; i <= 64; i++) {
      const u = i / 64
      const v = 1 - u
      const x = v * v * v * bow.x0 + 3 * v * u * 900 + u * u * u * bow.x1
      const y = v * v * v * bow.y0 + 3 * v * u * -700 + u * u * u * bow.y1
      tip.x = Math.max(tip.x, x)
      tip.y = Math.min(tip.y, y)
    }
    return [
      { x: tip.x + band / 2 / t.scale, y: tip.y },
      { x: tip.x, y: tip.y - band / 2 / t.scale },
    ]
  }
  expect(insidePads(framed(band), reach(framed(band)))).toBe(true)
  expect(insidePads(framed(0), reach(framed(0)))).toBe(false)
  // lanes wider than the pane leave the drawing half of it
  expect(framed(ROOM.y * 2)).toEqual(framed(ROOM.y / 2))
  expect(framed(ROOM.y * 2).scale).toBeGreaterThan(framed(0).scale / 3)
})

test("an allele deeper than the flank search takes its neighbour's stretch, as the counted nodes do, so it and every link along the chain is held", () => {
  const chain = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'a10']
  const graph: Graph = {
    name: 'g',
    nodes: [
      {
        id: 'r1',
        name: 'r1',
        length: 1500,
        depth: 1,
        stable: { refName: 'chr1', start: 0, rank: 0 },
      },
      {
        id: 'r2',
        name: 'r2',
        length: 2400,
        depth: 1,
        stable: { refName: 'chr1', start: 1600, rank: 0 },
      },
      ...chain.map(id => ({ id, name: id, length: 10, depth: 1 })),
    ],
    edges: ['r1', ...chain].map((from, i) => ({
      from,
      to: chain[i] ?? 'r2',
      fromStrand: '+' as const,
      toStrand: '+' as const,
    })),
  }
  const layout: LayoutResult = {
    nodePositions: Object.fromEntries(
      chain.map((id, i) => [id, [{ x: i, y: 0 }]]),
    ),
  }
  const parts = frameParts(
    graph,
    layout,
    { pieces: [], ends: [] },
    new Set(['r1', 'r2', ...chain]),
  )
  const at = (x: number) => parts.boxes.find(b => b.low.x === x)
  expect(at(4)).toMatchObject({ start: at(3)?.start, end: at(3)?.end })
  expect(parts.boxes).toHaveLength(chain.length)
  expect(parts.links).toHaveLength(chain.length + 1)
})

// chr15:20-30 Mb on the hosted HPRC tier: a 476 kb skip of the walk file's,
// drawn from 70 kb past the view's right edge, widened the frame and moved
// ENTREP2's name 54 px
test("a coarse cut's walk-event marks hold no part of the frame, the tier's own allele and link as before", () => {
  const reference = (id: string, start: number, length: number) => ({
    id,
    name: id,
    length,
    depth: 1,
    stable: { refName: 'chr1', start, rank: 0 },
  })
  const mark = {
    refName: 'chr1',
    leavePos: 1500,
    rejoinPos: 1600,
    kind: 'link' as const,
    haplotypes: 1,
    ownBp: { least: 0, most: 0 },
    rows: [],
  }
  const graph: Graph = {
    name: 'g',
    nodes: [
      reference('r1', 0, 1500),
      reference('r2', 1600, 2400),
      { id: 'a', name: 'a', length: 300, depth: 1 },
      {
        id: 'e',
        name: 'e',
        length: 300,
        depth: 1,
        walkEvent: { ...mark, kind: 'node' },
      },
    ],
    edges: [
      { from: 'r1', to: 'a', fromStrand: '+', toStrand: '+' },
      { from: 'a', to: 'r2', fromStrand: '+', toStrand: '+' },
      { from: 'r1', to: 'r2', fromStrand: '+', toStrand: '+', walkEvent: mark },
      { from: 'r1', to: 'e', fromStrand: '+', toStrand: '+', walkEvent: mark },
      { from: 'e', to: 'r2', fromStrand: '+', toStrand: '+', walkEvent: mark },
    ],
  }
  const line = [straight(1500), straight(1600)]
  const parts = frameParts(
    graph,
    { nodePositions: { a: line, e: line } },
    { pieces: [], ends: [] },
    new Set(['r1', 'r2', 'a', 'e']),
  )
  expect(parts.links.map(l => l.edge)).toEqual([0, 1])
  expect(parts.boxes).toHaveLength(1)
})
