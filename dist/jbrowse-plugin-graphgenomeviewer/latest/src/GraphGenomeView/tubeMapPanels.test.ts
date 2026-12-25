import { gfaGraph } from '@jbrowse/bandage-core/gfa/gfaTables'
import { tubeMapReferenceLayout } from '@jbrowse/bandage-core/layout/tubeMapLayout'
import { anchorGraph } from '@jbrowse/bandage-core/pathAnchoring'

import {
  PANEL_GAP,
  boxOf,
  columnKeyOf,
  drawBundleCounts,
  drawSqueezedLengths,
  graphOfPaths,
  memberAt,
  panelWalksThrough,
  referenceTubePx,
  NO_VALUE_TUBE,
  tubeMapPanelGroups,
  valueTubePalette,
  withTubeMapPanels,
} from './tubeMapPanels'

import type { TubeMapDrawing } from '@jbrowse/bandage-core/layout/tubeMapLayout'

// A carries an insertion on its first haplotype; B lacks segment 3
const GFA = [
  'S\t1\tACGTACGTAC',
  'S\t2\tGGGG',
  'S\t3\tTTTTTTTTTT',
  'S\t4\tCCCCCCCCCC',
  'L\t1\t+\t2\t+\t0M',
  'L\t2\t+\t3\t+\t0M',
  'L\t1\t+\t3\t+\t0M',
  'L\t3\t+\t4\t+\t0M',
  'L\t1\t+\t4\t+\t0M',
  'P\tref\t1+,3+,4+\t*',
  'P\tA#1#c\t1+,2+,3+,4+\t*',
  'P\tA#2#c\t1+,3+,4+\t*',
  'P\tB#1#c\t1+,4+\t*',
].join('\n')

function graph() {
  return anchorGraph(gfaGraph(GFA), 'ref')
}

test('a panel per sample holds its haplotypes, per walk each walk alone', () => {
  const g = graph()
  expect(tubeMapPanelGroups(g, { by: 'sample' })).toEqual([
    { key: 'A', paths: ['A#1#c', 'A#2#c'] },
    { key: 'B', paths: ['B#1#c'] },
  ])
  expect(tubeMapPanelGroups(g, { by: 'walk' }).map(p => p.key)).toEqual([
    'A#1#c',
    'A#2#c',
    'B#1#c',
  ])
  expect(
    tubeMapPanelGroups(g, { by: 'sample', sort: ['B'] }).map(p => p.key),
  ).toEqual(['B', 'A'])
})

test("the reference's tube is found wherever the layout lists it", () => {
  const { graph: drawn, layout } = tubeMapReferenceLayout(graph())!.tubeMap!
  const tracks = layout.tracks.map(t => ({
    ...t,
    width: drawn.paths![t.id]!.name === 'ref' ? 3 : 7,
  }))
  for (const listed of [tracks, tracks.toReversed()]) {
    expect(
      referenceTubePx({ graph: drawn, layout: { ...layout, tracks: listed } }),
    ).toBe(3)
  }
})

test('a bundle has its count on its tube over a white edge, and a lone haplotype none', () => {
  const g = graph()
  const bundled = {
    ...g,
    paths: g.paths!.map(p =>
      p.name === 'A#1#c' ? { ...p, members: ['A#1#c', 'A#2#c'] } : p,
    ),
  }
  const written: string[] = []
  drawBundleCounts(
    {
      strokeText: (text: string) => written.push(`edge of ${text}`),
      fillText: (text: string) => written.push(text),
    } as unknown as CanvasRenderingContext2D,
    {
      layers: [
        {
          rects: g.paths!.map((_, id) => ({
            id,
            x0: 0,
            x1: 100,
            y0: id * 20,
            y1: id * 20 + 20,
          })),
        },
      ],
    } as unknown as Parameters<typeof drawBundleCounts>[1],
    bundled,
    { x: v => v, y: v => v, yScale: 1, width: 200 },
  )
  expect(written).toEqual(['edge of ×2', '×2'])
})

// a haplotype's own row wins over its sample's; a sample in no row goes last
test('a column groups samples by their value, named with how many', () => {
  const table = [
    { name: 'A', pop: 'EUR' },
    { name: 'A#2', pop: 'AFR' },
  ]
  expect(
    tubeMapPanelGroups(graph(), { by: 'column', field: 'pop', table }),
  ).toEqual([
    { key: 'AFR', paths: ['A#2#c'], label: 'AFR · 1 sample' },
    { key: 'EUR', paths: ['A#1#c'], label: 'EUR · 1 sample' },
    { key: '', paths: ['B#1#c'], label: 'pop: none · 1 sample' },
  ])
})

test("a walk's value in a column is its haplotype's row as the table spells it, else its sample's", () => {
  const table = [
    { name: 'HG00097#01', pop: 'GBR' },
    { name: 'HG00097', pop: 'EUR' },
  ]
  const valueOf = columnKeyOf('pop', table)
  expect(valueOf('HG00097#01#CM1')).toBe('GBR')
  expect(valueOf('HG00097#2#CM2')).toBe('EUR')
  expect(valueOf('HG00097')).toBe('EUR')
})

test("a panel's graph is the reference and its walks, and what they visit", () => {
  const b = graphOfPaths(graph(), ['B#1#c'])
  expect(b.paths!.map(p => p.name)).toEqual(['ref', 'B#1#c'])
  expect(b.nodes.map(n => n.name).sort()).toEqual(['1', '3', '4'])
  expect(b.edges.every(e => e.from !== '2+' && e.to !== '2+')).toBe(true)
  for (const visits of b.pathVisits!.values()) {
    expect(visits.every(v => v.path === 'ref' || v.path === 'B#1#c')).toBe(true)
  }
})

test('panels stack down the pane, a title gap above each', () => {
  const g = graph()
  const whole = tubeMapReferenceLayout(g)!
  const laidOut = tubeMapPanelGroups(g, { by: 'sample' }).map(group => ({
    ...group,
    result: tubeMapReferenceLayout(graphOfPaths(g, group.paths)),
  }))
  const split = withTubeMapPanels(whole, laidOut)
  const [a, b] = split.tubeMapPanels!
  expect(a!.top).toBe(PANEL_GAP)
  expect(b!.top).toBe(a!.top + a!.height + PANEL_GAP)
  expect(split.extent).toMatchObject({ minY: 0, maxY: b!.top + b!.height })
  expect(a!.result.tubeMap.layout.tracks).toHaveLength(3)
  expect(b!.result.tubeMap.layout.tracks).toHaveLength(2)
  const ys = Object.values(split.nodePositions).flatMap(s => s.map(p => p.y))
  expect(ys.reduce((a, b) => Math.min(a, b))).toBeGreaterThanOrEqual(PANEL_GAP)
  expect(ys.reduce((a, b) => Math.max(a, b))).toBeLessThanOrEqual(
    split.extent!.maxY!,
  )
})

test('one group draws the whole map, unsplit', () => {
  const g = graph()
  const whole = tubeMapReferenceLayout(g)!
  const split = withTubeMapPanels(whole, [
    {
      key: 'B',
      paths: ['B#1#c'],
      result: tubeMapReferenceLayout(graphOfPaths(g, ['B#1#c'])),
    },
  ])
  expect(split).toBe(whole)
})

// A's first haplotype carries the insertion its second does not; B never
// visits it
test("a hovered node's box in each panel, and how many walks pass it", () => {
  const g = graph()
  const a = tubeMapReferenceLayout(graphOfPaths(g, ['A#1#c', 'A#2#c']))!
  const node = (id: string) => g.nodes.find(n => n.id === id)!
  expect(boxOf(a.tubeMap!, '2+')).toBe('2+')
  expect(panelWalksThrough(g, node('2+'), a.tubeMap!.graph)).toEqual({
    here: 1,
    of: 2,
  })
  const b = tubeMapReferenceLayout(graphOfPaths(g, ['B#1#c']))!
  expect(boxOf(b.tubeMap!, '2+')).toBeUndefined()
  expect(boxOf(b.tubeMap!, '3+')).toBeDefined()
  expect(panelWalksThrough(g, node('3+'), b.tubeMap!.graph)).toEqual({
    here: 0,
    of: 1,
  })
})

// A's second haplotype and C, which no panel shows, reach segment 2 only
// through a departure's own steps
test('a panel counts a walk that passes a node only through a departure', () => {
  const g = graph()
  const two = {
    ...g.nodes.find(n => n.id === '2+')!,
    departureVisits: [
      { path: 'A#2#c', sample: 'A', start: 10, strand: '+' as const },
      { path: 'C#1#c', sample: 'C', start: 10, strand: '+' as const },
    ],
  }
  const a = tubeMapReferenceLayout(graphOfPaths(g, ['A#1#c', 'A#2#c']))!
  expect(panelWalksThrough(g, two, a.tubeMap!.graph)).toEqual({
    here: 2,
    of: 2,
  })
})

test("a merged run's member is the one under the pointer's share of its width", () => {
  const spans: Record<string, { start: number; end: number }> = {
    left: { start: 100, end: 200 },
    deleted: { start: 200, end: 1000 },
    right: { start: 1000, end: 1100 },
  }
  const members = ['left', 'deleted', 'right']
  const at = (sx: number) => memberAt(members, id => spans[id], 0, 100, sx)
  expect(at(1)).toBe('left')
  expect(at(50)).toBe('deleted')
  expect(at(99)).toBe('right')
  expect(at(-20)).toBe('left')
  expect(at(140)).toBe('right')
  expect(memberAt(members, () => undefined, 0, 100, 50)).toBeUndefined()
})

const PATHS = {
  beginPath: () => {},
  moveTo: () => {},
  lineTo: () => {},
  closePath: () => {},
  stroke: () => {},
  fill: () => {},
  strokeText: () => {},
}

test('squeezed boxes of one length in a column share a label at the lowest', () => {
  const box = (name: string, x: number, y: number, pixelWidth = 4) => ({
    name,
    x,
    y,
    pixelWidth,
    contentHeight: 8,
    order: 1,
  })
  // sparse, as the layout's are: index 1 is a hole
  const nodes: ReturnType<typeof box>[] = []
  nodes[0] = box('a', 10, 20)
  nodes[2] = box('b', 10, 40)
  nodes[3] = box('snp', 10, 60)
  nodes[4] = box('ref', 100, 0, 400)
  nodes[5] = box('lone', 300, 80)
  const drawing = {
    columns: [],
    graph: {
      nodes: [
        { id: 'a', length: 32_738 },
        { id: 'b', length: 32_738 },
        { id: 'snp', length: 1 },
        {
          id: 'ref',
          length: 40_000,
          stable: { refName: 'chr1', start: 0, rank: 0 },
        },
        { id: 'lone', length: 6_367 },
      ],
    },
    layout: { nodes },
  } as unknown as TubeMapDrawing
  const written: [string, number][] = []
  const ctx = {
    ...PATHS,
    measureText: (text: string) => ({ width: text.length * 6 }),
    fillText: (text: string, _x: number, y: number) => written.push([text, y]),
  } as unknown as CanvasRenderingContext2D
  drawSqueezedLengths(ctx, drawing, {
    x: (tx: number) => tx,
    y: (ty: number) => ty,
    width: 1000,
  } as never)
  expect(written).toEqual([
    ['32.7 kb each', 44],
    ['6.4 kb', 84],
  ])
})

// 5 px boxes of these lengths at these places beside 100 kb of reference 2000 px
// wide, and the lengths written
function lengthsWritten(lengths: number[], left: number[], scale = 1) {
  const written: string[] = []
  const tips: number[] = []
  const ctx = {
    ...PATHS,
    moveTo: (x: number) => tips.push(x),
    measureText: (text: string) => ({ width: 6 * text.length }),
    fillText: (text: string) => written.push(text),
  } as unknown as CanvasRenderingContext2D
  const node = { order: 0, y: 0, contentHeight: 15 }
  const drawing = {
    columns: [],
    graph: {
      nodes: [
        {
          id: 'ref',
          length: 100_000,
          stable: { refName: 'chr1', start: 0, rank: 0 },
        },
        ...lengths.map((length, i) => ({ id: `${i}`, length })),
      ],
    },
    layout: {
      nodes: [
        { ...node, name: 'ref', x: 0, pixelWidth: 2000 },
        ...left.map((x, i) => ({ ...node, name: `${i}`, x, pixelWidth: 5 })),
      ],
    },
  } as unknown as TubeMapDrawing
  drawSqueezedLengths(ctx, drawing, {
    x: (tx: number) => tx * scale,
    y: (ty: number) => ty,
    width: 1000,
  } as never)
  return { written, tips }
}

// each length is 24 px of text from 9 px right of its box
test('a length the pane would cut, or that would touch one drawn, is left out', () => {
  expect(
    lengthsWritten([4000, 5000, 6000, 7000], [-20, 100, 128, 190]).written,
  ).toEqual(['5 kb', '7 kb'])
})

test('a length points at the right edge of its own box', () => {
  expect(lengthsWritten([5000], [100]).tips).toEqual([107])
})

test("a length has a label only where its box would be 60 px wide at the ruler's scale, so a zoom in adds the shorter ones", () => {
  expect(lengthsWritten([2900, 3000], [100, 300]).written).toEqual(['3 kb'])
  expect(lengthsWritten([2900, 3000], [100, 300], 2).written).toEqual([
    '2.9 kb',
    '3 kb',
  ])
})

// A's first haplotype breaks into two contigs here, one either side of 3
test('a panel counts a haplotype whose assembly breaks in the window once', () => {
  const g = anchorGraph(
    gfaGraph(
      GFA.replace(
        'P\tA#1#c\t1+,2+,3+,4+\t*',
        'P\tA#1#c\t1+,2+,3+\t*\nP\tA#1#d\t4+\t*',
      ),
    ),
    'ref',
  )
  const a = tubeMapReferenceLayout(
    graphOfPaths(g, ['A#1#c', 'A#1#d', 'A#2#c']),
  )!
  const through = (id: string) =>
    panelWalksThrough(
      g,
      g.nodes.find(n => n.id === id)!,
      a.tubeMap!.graph,
    )
  expect(through('4+')).toEqual({ here: 2, of: 2 })
  expect(through('2+')).toEqual({ here: 1, of: 2 })
})

describe('valueTubePalette', () => {
  test('with no scale, deals a hue per value in sorted order and none to a blank', () => {
    expect([...valueTubePalette(['EUR', '', 'AFR', 'EUR'])]).toEqual([
      ['AFR', '#4e79a7'],
      ['EUR', '#f28e2b'],
    ])
  })

  test('domain orders the key and range colours it, the rest following', () => {
    expect([
      ...valueTubePalette(['breed dog', 'mixed', 'wolf', 'dingo'], {
        domain: ['wolf', 'dingo', 'breed dog'],
        range: ['#0072B2', '#F28E2B'],
      }),
    ]).toEqual([
      ['wolf', '#0072B2'],
      ['dingo', '#F28E2B'],
      ['breed dog', '#4e79a7'],
      ['mixed', '#59a14f'],
    ])
  })

  test('range past domain colours the values domain leaves out', () => {
    expect([
      ...valueTubePalette(['a', 'b', 'c'], { range: ['#111111', '#222222'] }),
    ]).toEqual([
      ['a', '#111111'],
      ['b', '#222222'],
      ['c', '#4e79a7'],
    ])
    expect([
      ...valueTubePalette(['a', 'b', 'c'], {
        domain: ['b'],
        range: ['#111111', '#222222'],
      }),
    ]).toEqual([
      ['b', '#111111'],
      ['a', '#222222'],
      ['c', '#4e79a7'],
    ])
  })

  test('a value listed twice keeps the colour range gives it', () => {
    expect([
      ...valueTubePalette(['a', 'b'], {
        domain: ['a', 'b', 'a'],
        range: ['#111111', '#222222'],
      }),
    ]).toEqual([
      ['a', '#111111'],
      ['b', '#222222'],
    ])
  })

  test('a listed value no walk has keeps its hue and leaves the key', () => {
    const scale = { domain: ['wolf', 'dingo'] }
    expect([...valueTubePalette(['dingo'], scale)]).toEqual([
      ['dingo', valueTubePalette(['wolf', 'dingo'], scale).get('dingo')],
    ])
  })

  test('unknown colours every value domain leaves out, grey where it is empty', () => {
    const scale = { domain: ['wolf'], range: ['#0072B2'] }
    expect(
      valueTubePalette(['wolf', 'x'], { ...scale, unknown: '#111111' }).get(
        'x',
      ),
    ).toBe('#111111')
    expect(
      valueTubePalette(['wolf', 'x'], { ...scale, unknown: '' }).get('x'),
    ).toBe(NO_VALUE_TUBE)
  })
})
