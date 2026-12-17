import { fittedTranslateY } from '@jbrowse/bandage-core/pipeline'
import { reaction } from 'mobx'

import { HOLD_TIMES, hostWindow, snappedCut } from '../GraphGenomeView/host'
import {
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  forceGraph,
  graphX,
  lgvX,
  shownGraph,
  wait,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

test('a tube map on its own axis ties each reference box to its bp in the linear view', async () => {
  const { view, pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemap')
  await wait(SETTLE_MS)
  expect(pane.hostPlacesX).toBe(false)
  const boxes = new Map(pane.tubeMapConnectedBoxes!.map(b => [b.name, b]))
  const frame = pane.tubeMapFrame!
  const connectors = pane.tubeMapConnectors
  expect(connectors.length).toBeGreaterThan(3)
  for (const c of connectors) {
    const n = boxes.get(c.node)!
    expect(c.top0).toBeCloseTo(lgvX(view, n.bp0), 6)
    expect(c.top1).toBeCloseTo(lgvX(view, n.bp1), 6)
    expect(c.bottom0).toBeCloseTo(frame.x(n.x0), 6)
    expect(c.bottom1).toBeCloseTo(frame.x(n.x1), 6)
  }

  const c = connectors[1]!
  const zoneBottom = pane.connectorZoneBottom
  expect(zoneBottom).toBeGreaterThan(0)
  const mid = (c.top0 + c.top1 + c.bottom0 + c.bottom1) / 4
  expect(pane.tubeMapNodeAt(mid, zoneBottom / 2)).toBe(c.node)

  // a frame of a pan moves the tops with the linear view, the boxes stay
  view.horizontalScroll(50)
  expect(pane.tubeMapConnectors[1]).toEqual({
    ...c,
    top0: c.top0 - 50,
    top1: c.top1 - 50,
  })

  // on the reference axis the boxes already sit on their bp
  await pane.switchLayout('tubemapref')
  expect(pane.tubeMapConnectors).toEqual([])
})

test('a hosted drawing whose height changes after the host took the pane is placed again', async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemapref')
  await wait(SETTLE_MS)
  const expected = fittedTranslateY(
    pane.layoutBounds!,
    pane.usableHeight,
    pane.scaleY,
    pane.fitPads.top,
  )
  expect(pane.viewportOwner).toBe('host')
  expect(pane.translateY).toBeCloseTo(expected, 6)
})

test("a folded tube map draws the cut's reference as merged nodes, and the rest as ticks or routes", async () => {
  const { pane } = await shownGraph({ paths: true })
  const labels = () =>
    pane
      .layoutOptionMenuItems()
      .map(item => ('label' in item ? item.label : ''))
  expect(labels()).not.toContain('Fold variants')
  await pane.switchLayout('tubemap')
  await wait(SETTLE_MS)
  expect(labels()).toContain('Fold variants')
  // auto, with a column for every node in the pane's width, folds none
  expect(pane.tubeMapFold).toBe('auto')
  expect(pane.layoutResult?.tubeMap?.fold).toBeUndefined()
  expect(pane.drawnGraph).toBe(pane.layoutResult?.tubeMap?.graph)
  expect(pane.tubeMapKeys.foldBp).toBeUndefined()

  // the haplotype's three 100 bp insertions fold under 1 kb
  pane.setTubeMapFold(1000)
  await pane.recomputeLayout()
  const [merged] = pane.drawnGraph!.nodes
  expect(pane.drawnGraph!.nodes).toHaveLength(1)
  expect(merged!.stable).toMatchObject({ start: 1_000_000, rank: 0 })
  expect(merged!.length).toBe(60_000)
  expect(pane.nodeById!.get(merged!.id)).toBe(merged)
  expect(pane.tubeMapDeviations).toHaveLength(3)
  expect(pane.tubeMapKeys.foldBp).toBe(1000)
  expect(pane.tubeMapConnectors.map(c => c.node)).toEqual([merged!.id])

  // and stand as their own nodes under 50 bp
  pane.setTubeMapFold(50)
  await pane.recomputeLayout()
  const nodes = pane.drawnGraph!.nodes
  expect(nodes.filter(n => n.stable?.rank === 0)).toHaveLength(4)
  expect(nodes.filter(n => n.stable?.rank === 1)).toHaveLength(3)
  expect(pane.tubeMapDeviations).toEqual([])
  expect(pane.tubeMapKeys.foldBp).toBeUndefined()
})

test("a tube map's auto fold folds what its pane is too narrow for, and its key names the bp it took", async () => {
  const { view, pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemap')
  await wait(SETTLE_MS)
  expect(pane.drawnGraph!.nodes).toHaveLength(7)
  // too narrow for seven columns, and the 100 bp insertions fold only under
  // 1 kb
  view.setWidth(100)
  await pane.recomputeLayout()
  expect(pane.layoutResult?.tubeMap?.fold?.threshold).toBe(1000)
  expect(pane.drawnGraph!.nodes).toHaveLength(1)
  expect(pane.tubeMapKeys.foldBp).toBe(1000)
  expect(pane.tubeMapFold).toBe('auto')
})

test("a pan that changes nothing the tube map's legend says leaves it alone", async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemap')
  await wait(SETTLE_MS)
  let notified = 0
  const dispose = reaction(
    () => pane.tubeMapKeys,
    () => {
      notified++
    },
  )
  const frame = pane.tubeMapFrame
  pane.setTransform(pane.scale, pane.translateX - 20, pane.translateY)
  expect(pane.tubeMapFrame).not.toBe(frame)
  expect(notified).toBe(0)
  dispose()
})

test('a layout whose x is not reference bp draws its own viewport of the window alone, and still re-cuts', async () => {
  const { view, pane, cuts } = await shownGraph()
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  expect(pane.hostPlacesX).toBe(false)
  expect(pane.viewportOwner).not.toBe('host')
  expect(cuts).toHaveLength(2)
  expect(cuts[1]!.region).toMatchObject({ start: 950_272, end: 1_146_880 })
  view.scrollTo(2_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(3)
  expect(cuts[2]!.region).toMatchObject({ start: 1_933_312, end: 2_129_920 })
  await pane.switchLayout('anchored')
  await wait(SETTLE_MS)
  expect(pane.hostPlacesX).toBe(true)
  expect(graphX(pane, 2_030_000)).toBeCloseTo(lgvX(view, 2_030_000), 6)
})

test('walk rows fit their own bars in the track, since a walk can be longer than the window', async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('walkrows')
  await wait(SETTLE_MS)
  expect(pane.layoutResult?.referenceAxis).toBe(true)
  expect(pane.hostPlacesX).toBe(false)
  expect(pane.drawsGenomicCoordinates).toBe(false)
  expect(pane.viewportOwner).toBe('fit')
})

test('walk rows cut every snarl a GBZ walk takes past the window, so a walk comes whole', async () => {
  const { view, cuts } = createEnvironment({ paths: true })
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walks')
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  const before = cuts.length
  const forced = pane.graph
  expect(cuts.at(-1)!.snarls).toBeUndefined()
  await pane.switchLayout('walkrows')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(before + 1)
  expect(cuts.at(-1)!.snarls).toBe('overlapping')
  // the force cut is kept, so coming back fetches nothing
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(before + 1)
  expect(pane.graph).toBe(forced)
  expect(pane.cutOptions.snarls).toBeUndefined()
})

// A walk file cuts the same whatever the snarl option says
test('walk rows on an rGFA track cut for the step budget, not for snarls', async () => {
  const { pane, cuts } = await shownGraph({ paths: true })
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  const before = cuts.length
  await pane.switchLayout('walkrows')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(before + 1)
  expect(cuts.at(-1)!.snarls).toBeUndefined()
})

test('a launch in the force layout cuts the wide snapped window', async () => {
  const { view, cuts } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      layout: { mode: 'force' },
    },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(cuts[0]!.region).toMatchObject({ start: 950_272, end: 1_146_880 })
})

test('a force layout does not cut again for a pan inside its snapped cut', async () => {
  const { view, pane, cuts, layouts, panTo } = await forceGraph()
  expect(cuts).toHaveLength(1)
  const layout = pane.layoutResult
  const laid = layouts()
  await panTo(1_002_000)
  await panTo(980_000)
  view.horizontalScroll(-100)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(layouts()).toBe(laid)
  expect(pane.layoutResult).toBe(layout)
})

test('quarter-window pans from chr7:102,451,360 to 102,576,360 hold one wide cut, 102,301,696-102,694,912, laid out once, and the pan past its end cuts once more', async () => {
  const { pane, cuts, layouts, panTo } = await forceGraph({
    windowStart: 102_451_360,
    windowBp: 100_000,
    contig: 110_000_000,
  })
  for (let start = 102_476_360; start <= 102_576_360; start += 25_000) {
    await panTo(start)
  }
  expect(cuts.map(c => [c.region.start, c.region.end])).toEqual([
    [102_301_696, 102_694_912],
  ])
  expect(layouts()).toBe(1)
  await panTo(102_601_360)
  expect(cuts).toHaveLength(2)
  expect(pane.cutRegion).toEqual(
    snappedCut(hostWindow(pane.host!)!, HOLD_TIMES),
  )
})
