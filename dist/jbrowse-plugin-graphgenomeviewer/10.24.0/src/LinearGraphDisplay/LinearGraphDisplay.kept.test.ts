import { createElement } from 'react'

import {
  cutScale,
  referenceScale,
  windowScale,
} from '@jbrowse/bandage-core/pipeline'
import { REFERENCE_STRIP_ZONE_PX } from '@jbrowse/bandage-core/referenceStrip'
import { TRACK_FIT_LABELS, grownHeight } from '@jbrowse/bandage-core/trackFit'
import { waitFor } from '@testing-library/react'
import { renderToStaticMarkup } from 'react-dom/server'

import {
  ASM,
  REF,
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  crossesEdge,
  fakeRenderer,
  forceGraph,
  shownGraph,
  wait,
  windowInk,
  windowReferenceInk,
} from './displayTestSupport'
import { FOLD_PX } from './model'
import GraphCanvas from '../GraphGenomeView/components/GraphCanvas'
import { PaneSvgLayer } from '../GraphGenomeView/components/PaneLayer'
import {
  HOLD_TIMES,
  hostWindow,
  snapLevel,
  snappedCut,
} from '../GraphGenomeView/host'

import type { LinearGraphDisplayModel } from './model'
import type { NodeStroke } from '@jbrowse/bandage-core/renderer/types'
import type { MenuItem } from '@jbrowse/core/ui'

test("a chain hanging off where the cut's start runs through a reference node, which no window the cut holds shows, does not shrink the drawing", async () => {
  const { pane } = await forceGraph({ paths: 'unfoldable', loopAtStart: true })
  expect(pane.graph!.nodes.filter(n => /l\d+/.test(n.id))).toHaveLength(24)
  const { top, bottom } = pane.fitPads
  const usable = pane.canvasHeight - top - bottom
  expect(pane.layoutBounds!.h).toBeGreaterThan(20 * pane.heldBounds!.h)
  expect(pane.scale).toBeGreaterThan((10 * usable) / pane.layoutBounds!.h)
  const ink = windowInk(pane)
  expect(ink.y0).toBeGreaterThanOrEqual(top - 1e-6)
  expect(ink.y1).toBeLessThanOrEqual(pane.canvasHeight - bottom + 1e-6)
})

test("a width that moves an rGFA cut's fold by less than twice holds the cut and its fold", async () => {
  const { view, pane, cuts } = await forceGraph()
  const fold = pane.cutFoldBp
  const region = pane.cutRegion
  view.setWidth(990)
  await wait(SETTLE_MS)
  expect(Math.round((FOLD_PX * snapLevel(view.bpPerPx * 990)) / 990)).not.toBe(
    fold,
  )
  expect(pane.cutRegion).toEqual(region)
  expect(pane.cutFoldBp).toBe(fold)
  expect(cuts).toHaveLength(1)
})

test('a cut kept under other cut options is fetched again, not shown from the four kept', async () => {
  const { pane, cuts, panTo } = await forceGraph()
  await panTo(2_000_000)
  pane.setSubgraphContext(3)
  await panTo(1_000_000)
  expect(pane.cutRegion).toMatchObject({ start: 950_272 })
  expect(cuts.filter(c => c.region.start === 950_272).map(c => c.hops)).toEqual(
    [cuts[0]!.hops, 3],
  )
})

test('a cut kept under another reference path is fetched again, not shown from the four kept', async () => {
  const { pane, cuts, panTo } = await forceGraph({ paths: true })
  await panTo(2_000_000)
  pane.setReferencePath('HG1')
  await panTo(1_000_000)
  expect(cuts.filter(c => c.region.start === 950_272)).toHaveLength(2)
})

test("a cut kept from the track's other adapter is fetched again, not shown from the four kept", async () => {
  const { session, pane, cuts, panTo } = await forceGraph()
  await panTo(2_000_000)
  session.tracks[0]!.setSubschema('adapter', {
    type: 'GfaTabixAdapter',
    uri: 'other',
  })
  expect(pane.sourceAdapter?.segmentsLocation).toMatchObject({
    uri: 'other.segs.bed.gz',
  })
  await panTo(1_000_000)
  expect(cuts.filter(c => c.region.start === 950_272)).toHaveLength(2)
})

test('a snapped cut found over the node limit stands for its own region, tier, fold and options alone, and the last 64 are remembered', async () => {
  const { view, pane, cuts, panTo } = await forceGraph({ paths: 'unfoldable' })
  // past 1.5 Mb a window alone holds 31 nodes and its snapped cut 51
  pane.setMaxGraphNodes(40)
  const snappedHere = () => snappedCut(hostWindow(pane.host!)!, HOLD_TIMES)
  const asked = (start: number) =>
    cuts.filter(c => c.region.start === start).length
  await panTo(1_620_000)
  const deep = snappedHere()
  expect(pane.cutRegion).toMatchObject({ start: 1_620_000, end: 1_680_000 })
  expect(asked(deep.start)).toBe(1)
  await panTo(1_800_000)
  expect(pane.cutRegion).toMatchObject({ start: 1_800_000, end: 1_860_000 })
  await panTo(1_000_000)
  expect(pane.cutRegion).toMatchObject({ start: 950_272, end: 1_146_880 })
  await panTo(1_620_000)
  expect(pane.cutRegion).toMatchObject({ start: 1_620_000 })
  expect(asked(deep.start)).toBe(1)

  view.setWidth(990)
  await wait(SETTLE_MS)
  expect(snappedHere()).toEqual(deep)
  expect(asked(deep.start)).toBe(2)
  pane.setSubgraphContext(3)
  await panTo(1_000_000)
  await panTo(1_620_000)
  expect(asked(deep.start)).toBe(3)
  expect(pane.cutRegion).toMatchObject({ start: 1_620_000 })
}, 30_000)

test('a snapped cut wider than the bp cap is never asked for: the window is cut alone', async () => {
  const { pane, cuts, panTo } = await forceGraph()
  pane.setMaxRegionBp(80_000)
  await panTo(1_100_000)
  const snapped = snappedCut(hostWindow(pane.host!)!, HOLD_TIMES)
  expect(snapped.end - snapped.start).toBeGreaterThan(80_000)
  expect(cuts.some(c => c.region.start === snapped.start)).toBe(false)
  expect(pane.cutRegion).toMatchObject({ start: 1_100_000, end: 1_160_000 })
})

test("a drawing its window places and fits to the track sits centred between the pane's top and bottom pads, below the reference strip", async () => {
  const { pane } = await forceGraph({ paths: true })
  pane.setHeightMode('fit')
  const { top, bottom } = pane.fitPads
  expect(top).toBeGreaterThan(REFERENCE_STRIP_ZONE_PX)
  const bounds = pane.heldBounds!
  const y0 = bounds.minY * pane.scale + pane.translateY
  const y1 = (bounds.minY + bounds.h) * pane.scale + pane.translateY
  expect(y0 - top).toBeCloseTo(pane.canvasHeight - bottom - y1, 6)
  expect(y0).toBeGreaterThan(top + 1)
})

test('a drawing placed by its window is clipped at the key column on its canvas, its hover layer and its overlays alike', async () => {
  const { pane } = await forceGraph()
  pane.setLegendSize({ width: 120, height: 40 })
  await wait(0)
  const clip = `clip-path:${pane.drawingClip}`
  const tagOf = (markup: string, testId: string) =>
    new RegExp(`<[a-z]+ [^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0]
  const canvas = renderToStaticMarkup(
    createElement(GraphCanvas, {
      model: pane,
      handle: { canvasRef: () => {}, canvas: null },
    }),
  )
  expect(tagOf(canvas, 'graph-genome-canvas')).toContain(clip)
  expect(tagOf(canvas, 'graph-hover-layer')).toContain(clip)
  const overlay = renderToStaticMarkup(
    createElement(PaneSvgLayer, {
      model: pane,
      zIndex: 2,
      testId: 'an-overlay',
    }),
  )
  expect(tagOf(overlay, 'an-overlay')).toContain(clip)
})

test('a force track restored with a viewport of its own is placed by its window once its cut lands, not where the session left the drawing', async () => {
  const { view } = createEnvironment({ paths: true })
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      layoutMode: 'force',
      cutRegion: {
        refName: REF,
        assemblyName: ASM,
        start: 950_272,
        end: 1_146_880,
      },
      scale: 2,
      translateX: 50,
    },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(pane.layoutResult).toBeDefined()
  expect(pane.viewportOwner).toBe('fit')
  expect(pane.windowTransform).toMatchObject({
    scale: pane.scale,
    translateX: pane.translateX,
    translateY: pane.translateY,
  })
})

test("the track's sizing is its heightMode slot, fit unless set, and the track menu switches it", async () => {
  const { pane } = await forceGraph()
  expect(pane.heightMode).toBe('fit')
  expect(pane.trackFit).toBe('fit')
  const sizing = pane
    .trackMenuItems()
    .find(item => 'label' in item && item.label === 'Track sizing') as
    | { subMenu: (MenuItem & { label: string; onClick: () => void })[] }
    | undefined
  expect(sizing?.subMenu.map(item => item.label)).toEqual([
    TRACK_FIT_LABELS.fit,
    TRACK_FIT_LABELS.grow,
    TRACK_FIT_LABELS.fixed,
  ])
  sizing!.subMenu[2]!.onClick()
  expect(pane.heightMode).toBe('fixed')
  expect(pane.trackFit).toBe('fixed')
})

test('by default a cut taller than the track is fitted to its 520 px, and only what hangs off the reference by one end may run past an edge', async () => {
  const { pane } = await forceGraph({ loopInside: true, paths: 'unfoldable' })
  expect(pane.height).toBe(520)
  expect(pane.scale).toBeCloseTo(
    cutScale(
      pane.heldReference!,
      pane.graphRegion!,
      pane.viewSpan!,
      pane.heldBounds!,
      pane.drawingWidth,
      520,
      pane.followPads,
    )!,
    9,
  )
  const { counted } = pane.heldLayout!
  expect(counted.size).toBeGreaterThan(0)
  expect(crossesEdge(pane, id => counted.has(id))).toBe(false)
})

test("at fixed a zoom magnifies a drawing whose cut is taller than the track, which fit holds still at the track's height", async () => {
  const { view, pane } = await forceGraph({
    loopInside: true,
    paths: 'unfoldable',
    display: { heightMode: 'fit' },
  })
  const { top, bottom } = pane.fitPads
  const usable = pane.canvasHeight - top - bottom
  expect(pane.heldBounds!.h * pane.scale).toBeCloseTo(usable, 6)
  const fitted = pane.scale
  view.zoomTo(view.bpPerPx / 1.2, WIDTH_PX / 2)
  expect(pane.scale).toBeCloseTo(fitted, 9)
  pane.setHeightMode('fixed')
  const fixed = pane.scale
  expect(fixed).toBeGreaterThan(2 * fitted)
  view.zoomTo(view.bpPerPx / 1.2, WIDTH_PX / 2)
  expect(pane.scale).toBeGreaterThan(fixed)
})

test("a drawing taller than a fixed track keeps the window's reference between the pads and runs past the pane's edges with no mark there and no line in the key", async () => {
  const { pane } = await forceGraph({
    loopInside: true,
    paths: 'unfoldable',
    display: { heightMode: 'fixed' },
  })
  const { top, bottom } = pane.fitPads
  const ink = windowReferenceInk(pane)
  expect(ink.y0).toBeGreaterThanOrEqual(top - 1e-6)
  expect(ink.y1).toBeLessThanOrEqual(pane.canvasHeight - bottom + 1e-6)
  expect(crossesEdge(pane)).toBe(true)
  const entries = pane.graphKey.flatMap(s => s.entries)
  expect(entries.map(e => e.key)).not.toContain('runs-past')
  expect(entries.map(e => e.text)).not.toContainEqual(
    expect.stringMatching(/above or below the pane/),
  )
  pane.setHeightMode('fit')
  expect(crossesEdge(pane)).toBe(false)
})

test("a fixed track whose reference zigzags taller than the track draws it at the largest scale that keeps the reference any view-width window shows inside, and holds the window's own whole at every pan", async () => {
  const { view, pane } = await forceGraph({
    zigzag: 4,
    loopInside: true,
    paths: 'unfoldable',
    display: { heightMode: 'fixed' },
  })
  const { top, bottom } = pane.fitPads
  const profile = pane.heldReference!
  const cut = pane.graphRegion!
  const span = pane.viewSpan!
  const width = pane.drawingWidth
  const pads = pane.followPads
  const scale = pane.scale
  expect(scale).toBeLessThan(windowScale(profile, cut, span, width, pads)! / 2)
  expect(scale).toBeGreaterThan(
    2 *
      cutScale(
        profile,
        cut,
        span,
        pane.heldBounds!,
        width,
        pane.canvasHeight,
        pads,
      )!,
  )
  expect(scale).toBeCloseTo(
    referenceScale(profile, cut, span, width, pane.canvasHeight, pads)!,
    9,
  )
  for (let step = 0; step < 4; step++) {
    const ink = windowReferenceInk(pane)
    expect(ink.y0).toBeGreaterThanOrEqual(top - 1e-6)
    expect(ink.y1).toBeLessThanOrEqual(pane.canvasHeight - bottom + 1e-6)
    expect(pane.scale).toBe(scale)
    view.horizontalScroll(-WIDTH_PX / 8)
    await wait(0)
  }
  pane.setHeightMode('grow')
  expect(pane.scale).toBeCloseTo(
    cutScale(
      profile,
      cut,
      span,
      pane.heldBounds!,
      width,
      pane.growMaxHeight,
      pads,
    )!,
    9,
  )
  expect(pane.height).toBeLessThanOrEqual(pane.growMaxHeight)
  expect(crossesEdge(pane)).toBe(false)
  const grown = windowReferenceInk(pane)
  expect(grown.y0).toBeGreaterThanOrEqual(top - 1e-6)
  expect(grown.y1).toBeLessThanOrEqual(pane.canvasHeight - bottom + 1e-6)
})

test("at grow the whole cut is scaled into growMaxHeight and the track is as tall as it, and at fixed the slot's height", async () => {
  const { pane } = await forceGraph({
    loopInside: true,
    paths: 'unfoldable',
    display: { heightMode: 'fixed' },
  })
  expect(pane.height).toBe(520)
  pane.setHeightMode('grow')
  expect(pane.scale).toBeCloseTo(
    cutScale(
      pane.heldReference!,
      pane.graphRegion!,
      pane.viewSpan!,
      pane.heldBounds!,
      pane.drawingWidth,
      pane.growMaxHeight,
      pane.followPads,
    )!,
    9,
  )
  const wanted = grownHeight(pane.heldBounds!, pane.scale, pane.followPads)
  expect(wanted).toBeLessThanOrEqual(pane.growMaxHeight)
  expect(pane.height).toBe(Math.max(pane.canvasFloor, wanted))
  expect(pane.canvasHeight).toBe(pane.height)
  expect(crossesEdge(pane)).toBe(false)
  const flat = await forceGraph()
  flat.pane.setHeightMode('grow')
  expect(flat.pane.height).toBe(
    Math.max(
      flat.pane.canvasFloor,
      grownHeight(flat.pane.heldBounds!, flat.pane.scale, flat.pane.followPads),
    ),
  )
  expect(flat.pane.height).toBeLessThan(520)
})

test('a pan past a held cut morphs into the fresh layout of the new cut: its first frame draws every node the two share where the old drawing showed it, and its last is a cold layout of that cut', async () => {
  // drawn whole, so the two cuts share node ids
  const { pane, holdCuts, panTo } = await forceGraph({ paths: 'unfoldable' })
  const frames: FrameRequestCallback[] = []
  vi.stubGlobal('matchMedia', () => ({ matches: false }))
  vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => {
    frames.push(frame)
    return frames.length
  })
  vi.stubGlobal('cancelAnimationFrame', () => {})
  const answers = holdCuts()
  await panTo(1_090_000)
  expect(answers).toHaveLength(1)
  const old = structuredClone(pane.nodePositions!)
  const shown = Object.fromEntries(
    Object.entries(old).map(([id, line]) => [
      id,
      line.map(p => pane.toScreen(p)),
    ]),
  )
  answers[0]!()
  await waitFor(() => {
    expect(pane.morphing).toBe(true)
  })
  expect(pane.cutRegion).toMatchObject({ start: 1_015_808, end: 1_212_416 })
  const shared = Object.keys(pane.nodePositions!).filter(id => old[id])
  expect(shared.length).toBeGreaterThan(5)
  // a node's two ends; the points between are spaced along its old line
  for (const id of shared) {
    const line = pane.nodePositions![id]!
    for (const [at, was] of [
      [line[0]!, shown[id]![0]!],
      [line.at(-1)!, shown[id]!.at(-1)!],
    ] as const) {
      expect(Math.abs(pane.toScreen(at).x - was.x)).toBeLessThan(0.5)
      expect(Math.abs(pane.toScreen(at).y - was.y)).toBeLessThan(0.5)
    }
  }
  for (let i = 0; i < 100 && pane.morphing; i++) {
    await wait(20)
    for (const frame of frames.splice(0)) {
      frame(performance.now())
    }
  }
  expect(pane.morphing).toBe(false)
  const landed = structuredClone(pane.nodePositions)
  vi.unstubAllGlobals()
  const cold = await forceGraph({
    paths: 'unfoldable',
    windowStart: 1_090_000,
  })
  expect(cold.pane.cutRegion).toEqual(pane.cutRegion)
  expect(landed).toEqual(cold.pane.nodePositions)
}, 30_000)

test('while a morph slides a re-cut in, the labels wait and the key holds the frame before it', async () => {
  const { pane } = await forceGraph()
  expect(pane.labelFrameSettled).toBe(true)
  expect(pane.graphKey.map(s => s.id)).not.toContain('not-shown')
  pane.setMorphing(true)
  expect(pane.labelFrameSettled).toBe(false)
  const { batch, view } = pane.buildDrawing(undefined, false)!
  const x = (view.bounds.minX + view.bounds.maxX) / 2
  const y = (view.bounds.minY + view.bounds.maxY) / 2
  const hollow: NodeStroke = {
    ...batch.nodeStrokes[0]!,
    points: [
      { x, y },
      { x: x + 1, y },
    ],
    placeholder: true,
  }
  pane.setGeometryMetrics(
    0,
    { ...batch, nodeStrokes: [...batch.nodeStrokes, hollow] },
    view,
  )
  expect(pane.graphKey.map(s => s.id)).not.toContain('not-shown')
  pane.setMorphing(false)
  expect(pane.labelFrameSettled).toBe(true)
  expect(pane.graphKey.map(s => s.id)).toContain('not-shown')
})

test('with Repeat names on, an SVG export waits for the names request to settle, answered or failed', async () => {
  const { pane, rpcCall } = await shownGraph()
  const answer = rpcCall.getMockImplementation()
  let release = () => {}
  rpcCall.mockImplementation((sid, method, args) =>
    method === 'GetRepeatNames'
      ? new Promise(resolve => {
          release = () => {
            resolve({ haplotypes: undefined, names: [] })
          }
        })
      : (answer?.(sid, method, args) ?? Promise.reject(new Error(method))),
  )
  expect(pane.svgReady).toBe(true)
  pane.setRepeatNames(true)
  expect(pane.svgReady).toBe(false)
  await vi.waitFor(() => {
    expect(rpcCall.mock.calls.map(([, method]) => method)).toContain(
      'GetRepeatNames',
    )
  })
  expect(pane.svgReady).toBe(false)
  release()
  await vi.waitFor(() => {
    expect(pane.svgReady).toBe(true)
  })
  const failed = await shownGraph()
  failed.pane.setRepeatNames(true)
  expect(failed.pane.svgReady).toBe(false)
  await vi.waitFor(() => {
    expect(failed.pane.svgReady).toBe(true)
  })
  expect(failed.rpcCall.mock.calls.map(([, method]) => method)).toContain(
    'GetRepeatNames',
  )
})
