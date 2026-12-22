import { readFileSync } from 'node:fs'

import { layoutLabels } from '@jbrowse/bandage-core/labelLayout'
import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { nodeInk } from '@jbrowse/bandage-core/renderer/graphPaint'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { mockRpcCall } from './modelTestMocks'
import {
  createAnchoredModel,
  createModel,
  fakeRenderer,
} from './modelTestSupport'
import stateModelFactory from './viewModel'

import type { GraphPaneModel } from './model'
import type { MenuItem } from './modelTestSupport'
import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

const GAP571 = readFileSync(
  require.resolve('../../test_data/hprc2/hprc_gap571.gfa'),
  'utf8',
)

// chr1:27,851,829-27,856,000 laid out by the reference, with node lengths
// written, as the canvas draws it at the fit
async function drawnGap571(
  spec: GraphSpec = { labels: { lengths: { show: true } } },
) {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createAnchoredModel(spec)
  model.setWidth(1200)
  await model.loadGFA(GAP571, 'gap571')
  model.setLegendSize({ width: 150, height: 60 })
  model.zoomToFit()
  draw(model)
  return model
}

// the batch the canvas holds
function draw(model: GraphPaneModel) {
  const { batch, view } = model.buildDrawing(undefined, false)!
  model.setGeometryMetrics(0, batch, view)
}

// A reference of two 5 kb nodes, and between them two stretches the cut did
// not load, each walked by a haplotype: 200 bp and 2 kb. At the force
// layout's fit of about 0.09 px a bp they draw 18 px and 180 px, so the 200 bp
// one folds under 2π node thicknesses and the 2 kb one is drawn with its length
const PLACEHOLDERS = [
  'S\tr1\t*\tLN:i:5000',
  'S\tr2\t*\tLN:i:5000',
  'S\tsmall\t*\tLN:i:200\tnl:i:1',
  'S\tlarge\t*\tLN:i:2000\tnl:i:1',
  'L\tr1\t+\tr2\t+\t0M',
  'L\tr1\t+\tsmall\t+\t0M',
  'L\tsmall\t+\tr2\t+\t0M',
  'L\tr1\t+\tlarge\t+\t0M',
  'L\tlarge\t+\tr2\t+\t0M',
  'W\tGRCh38\t0\tchr1\t0\t10000\t>r1>r2',
  'W\tA\t1\tctg\t0\t5200\t>r1>small>r2',
  'W\tB\t1\tctg\t0\t7000\t>r1>large>r2',
  '',
].join('\n')

async function drawnPlaceholders() {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createModel()
  model.setWidth(1200)
  await model.loadGFA(PLACEHOLDERS, 'placeholders')
  model.setLegendSize({ width: 150, height: 60 })
  model.zoomToFit()
  draw(model)
  return model
}

test('the labels are laid out without the nodes the drawing on the canvas folds', async () => {
  const model = await drawnPlaceholders()
  model.setShown(['labels', 'lengths'], true)
  expect([...model.folded]).toEqual(['small+'])
  // the reference's nodes carry no length
  expect(model.overlayLabels.sizes.map(size => size.key)).toEqual([
    'node:large+',
  ])
  expect(model.overlayLabels.unlabelled).toBeUndefined()
})

// A lifted strand runs along a deletion as wide as along sequence, and level over
// the exons it skips where the deletion ends past the window, so its length is
// the one label a lift keeps
test('with a walk lifted, a deletion that runs past the window writes what it skips and no node its length', async () => {
  const model = await drawnPlaceholders()
  model.setShown(['labels', 'lengths'], true)
  model.liftWalks(['B#1#ctg'])
  draw(model)
  expect(model.walkLift).toBeDefined()
  const node = (id: string, start: number) => ({
    id,
    name: id,
    length: 5000,
    depth: 3,
    stable: { refName: 'chr1', start, rank: 0 },
  })
  const past = {
    graph: {
      nodes: [
        node('r1+', 0),
        node('r2+', 5000),
        {
          id: 'skip+',
          name: 'skip',
          length: 0,
          depth: 1,
          replaces: { start: 5000, end: 52_000 },
          continuesPastRead: 'end' as const,
        },
      ],
      edges: [
        {
          from: 'r1+',
          to: 'skip+',
          fromStrand: '+' as const,
          toStrand: '+' as const,
        },
      ],
    },
    axisScale: { scaleX: 1, scaleY: 1 },
    translateX: 0,
    translateY: 0,
    nodePositions: {
      'r1+': [
        { x: 100, y: 200 },
        { x: 300, y: 200 },
      ],
      'skip+': [
        { x: 320, y: 160 },
        { x: 700, y: 160 },
      ],
    },
    drawnInk: undefined,
  }
  const labels = layoutLabels(
    new Proxy(model.labelSource, {
      get: (source, key): unknown =>
        key in past ? past[key as keyof typeof past] : Reflect.get(source, key),
    }),
  )
  expect(labels.sizes.map(size => size.text)).toEqual(['skips 47 kb'])
})

// a halo along nothing drawn, or along reference the fold draws as one even
// stroke, marks a site the drawing leaves out
function haloOnFold(model: GraphPaneModel) {
  const fold = model.drawnFold
  return (halo: { nodeIds: string[] }) =>
    halo.nodeIds.some(id => fold?.nodes.has(id)) ||
    halo.nodeIds.every(id => fold?.within.has(id))
}

test('a hit test reads the drawing on the canvas: its fold, the layout as laid out, the scale on screen and what the drawing was told of its links', async () => {
  const model = await drawnGap571()
  expect(model.drawnFold?.sites.length).toBeGreaterThan(0)
  // and what else bandage-core's drawnOf reads off the spec for itself
  expect(model.drawn).toMatchObject({
    nodePositions: model.nodePositions,
    graph: model.graph,
    axis: model.axisScale,
    version: model.positionsVersion,
    drawPaths: model.effectiveDrawPaths,
    deletions: model.deletionEdgeIndexes,
    hiddenEdges: model.hiddenEdgeIndexes,
    deletionRoutes: model.deletionRoutes,
    stranded: model.stranded,
    collapsed: model.drawnFold,
    straight: model.straightLayout,
  })
  expect(model.drawn?.nodePositions).toBe(model.nodePositions)
  expect(model.drawn?.collapsed).toBe(model.drawnFold)
})

test('a bubble is ringed along its drawn nodes, and not at all where the drawing folds it whole, until a zoom draws it again', async () => {
  const model = await drawnGap571({ bubbles: { show: true } })
  const onFold = haloOnFold(model)
  expect(model.drawnFold?.sites.length).toBeGreaterThan(0)
  expect(model.bubbleHalos.filter(onFold)).toEqual([])
  expect(model.overlayLabels.ticks.map(t => t.item).filter(onFold)).toEqual([])
  expect(model.bubbleHalos.length).toBeLessThan(model.bubbles.length)
  while (model.drawnFold?.sites.length) {
    model.zoom(2, 600, 200)
    draw(model)
  }
  expect(model.bubbleHalos).toHaveLength(model.bubbles.length)
})

test('a node the drawing folds is not lit as selected, nor ringed from the walk strip', async () => {
  const model = await drawnPlaceholders()
  const folded = 'small+'
  const drawn = 'large+'
  expect(model.folded.has(folded)).toBe(true)
  expect(model.folded.has(drawn)).toBe(false)
  const highlights = vi.fn()
  const renderer = { ...fakeRenderer(), setNodeHighlights: highlights }
  model.setSelectedNode(folded)
  model.applySelection(renderer)
  expect(highlights).toHaveBeenLastCalledWith(new Map())
  model.setSelectedNode(drawn)
  model.applySelection(renderer)
  expect([...highlights.mock.lastCall![0].keys()]).toEqual([drawn])
  model.setStripHover({ row: 'GRCh38', offset: 0 })
  model.setHoveredNode(folded)
  expect(model.walkStripLocator).toBeUndefined()
  model.setHoveredNode(drawn)
  expect(model.walkStripLocator).toBeDefined()
})

test('a node inside a run of folded sites is hit and outlined as wide as the run draws it', async () => {
  const model = await drawnGap571()
  const through = [...model.drawnFold!.through.keys()]
  const own = nodeInk(model.drawnGraph!, model.nodeById, model.resolvedSpec!)
  const widened = through.filter(
    id => model.nodeInk!.halfWidthPx(id) !== own.halfWidthPx(id),
  )
  expect(widened.length).toBeGreaterThan(0)
  const drawn = nodeInk(
    model.drawnGraph!,
    model.nodeById,
    model.resolvedSpec!,
    0,
    model.drawnFold!.through,
  )
  for (const id of through) {
    expect(model.nodeInk!.halfWidthPx(id)).toBe(drawn.halfWidthPx(id))
  }
})

test('Show small sites is off by default; turned on, it draws every node, neither way keys what it does not draw, and is saved with the session', async () => {
  const model = await drawnGap571()
  const item = () =>
    (model.showMenuItems() as MenuItem[]).find(
      i => i.label === 'Show small sites',
    )!
  expect(item().checked).toBe(false)
  const keyed = () =>
    model.graphKey.flatMap(s => s.entries.map(e => e.text)).join(' | ')
  expect(model.drawnFold?.sites.length).toBeGreaterThan(0)
  expect(keyed()).not.toMatch(/not drawn/)
  expect(model.figure()).not.toMatch(/not drawn/)
  item().onClick!()
  draw(model)
  expect(item().checked).toBe(true)
  expect(model.drawnFold?.sites).toEqual([])
  expect(keyed()).not.toMatch(/not drawn/)
  expect(model.figure()).not.toMatch(/not drawn/)
  const snapshot = getSnapshot(model)
  expect(snapshot.spec).toMatchObject({
    labels: { lengths: { show: true } },
    sites: { small: { show: true } },
  })
  expect(stateModelFactory().create(snapshot).smallSites).toBe('nodes')
})

test('legend.counts: false leaves the thickness entry and the count of folded sites out of the key', async () => {
  const model = await drawnGap571()
  const keyed = () =>
    model.graphKey.flatMap(s => s.entries.map(e => e.text)).join(' | ')
  const counted = keyed()
  expect(counted).toMatch(/hidden/)
  model.writeSpec(['legend', 'counts'], false)
  draw(model)
  expect(keyed()).not.toMatch(/hidden|to \d+ haplotypes/)
  model.writeSpec(['legend', 'counts'], true)
  draw(model)
  expect(keyed()).toBe(counted)
})

// panbandage's chrM:8,000-8,300: a skip drawn at one fit was too short to
// draw at the next, and a key column that followed the key back and forth
// re-fitted the drawing without end
test('while fitted, a key that shrinks keeps the column and the floor its fit was made beside; once the user moves the view, they follow it', async () => {
  const model = await drawnGap571()
  expect(model.viewportOwner).toBe('fit')
  model.setLegendSize({ width: 300, height: 400 })
  const column = model.keyColumnPx
  const floor = model.canvasFloor
  model.setLegendSize({ width: 150, height: 60 })
  expect(model.keyColumnPx).toBe(column)
  expect(model.canvasFloor).toBe(floor)
  model.setLegendSize({ width: 320, height: 420 })
  expect(model.keyColumnPx).toBeGreaterThan(column)
  model.setTransform(model.scaleX * 2, model.translateX, model.translateY)
  expect(model.viewportOwner).not.toBe('fit')
  model.setLegendSize({ width: 150, height: 60 })
  expect(model.keyColumnPx).toBeLessThan(column)
})
