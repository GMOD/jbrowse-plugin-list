import { getSnapshot } from '@jbrowse/mobx-state-tree'
import { reaction, runInAction } from 'mobx'

import { HOLD_TIMES, hostWindow, snappedCut } from '../GraphGenomeView/host'
import {
  ASM,
  CONTIG,
  REF,
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  forceGraph,
  placement,
  screenExtent,
  screenXOf,
  wait,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

test('a force drawing is placed by its window alone: a pan only slides it, a zoom magnifies it before the next cut lands, and no screen map of the last frame stands in', async () => {
  const { view, pane, cuts } = await forceGraph()
  expect(pane.hostPlacesX).toBe(false)
  expect(pane.followsWindow).toBe(true)
  const { scale, translateX, translateY } = pane
  view.horizontalScroll(20)
  expect(pane.viewportOwner).toBe('fit')
  expect(pane.scale / scale).toBeCloseTo(1, 12)
  expect(pane.translateY).toBeCloseTo(translateY, 9)
  expect(pane.translateX).not.toBe(translateX)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  view.zoomTo(view.bpPerPx / 2, WIDTH_PX / 2)
  expect(pane.scale / scale).toBeCloseTo(2, 6)
  expect(pane.fittedTransform).toMatchObject({
    scale: pane.scale,
    translateX: pane.translateX,
    translateY: pane.translateY,
  })
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  expect(pane.scale / scale).toBeCloseTo(2, 1)
})

test('framed by the whole cut, a held cut is never refitted to a view it does not cover: a jump far along slides it away with the ruler until the new cut lands, and a jump to another sequence shows none of it', async () => {
  const { view, pane, holdCuts } = await forceGraph({
    paths: true,
    display: { frame: 'cut' },
  })
  const { scale, translateY } = pane
  const { padLeft: left, padRight: right } = pane.followPads
  const usable = pane.drawingWidth - left - right
  const ruler = (bp: number) => {
    const seen = hostWindow(pane.host!)!
    return left + (usable * (bp - seen.start)) / (seen.end - seen.start)
  }
  const answers = holdCuts()
  view.scrollTo(1_080_000 / view.bpPerPx)
  const off = pane.translateX
  expect(screenXOf(pane, 1_070_000, true)).toBeCloseTo(ruler(1_070_000), 6)
  view.scrollTo(1_090_000 / view.bpPerPx)
  expect(pane.translateX - off).toBeCloseTo((-10_000 * usable) / 60_000, 6)
  view.scrollTo(3_000_000 / view.bpPerPx)
  expect(pane.scale).toBe(scale)
  expect(pane.translateY).toBe(translateY)
  expect(screenExtent(pane).x1).toBeLessThan(0)
  await wait(SETTLE_MS)
  expect(answers.length).toBeGreaterThan(0)
  expect(pane.scale).toBe(scale)
  expect(screenExtent(pane).x1).toBeLessThan(0)

  view.setDisplayedRegions([
    { refName: 'chr2', start: 0, end: CONTIG, assemblyName: ASM },
  ])
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  expect(hostWindow(pane.host!)?.refName).toBe('chr2')
  expect(pane.graphRegion?.refName).toBe(REF)
  expect(screenExtent(pane).x0).toBeGreaterThan(pane.paneWidth)
})

test('a view flipped over a held force cut mirrors its drawing without another cut or layout, each bp as far from the right edge as it was from the left, and flipped back draws it as before', async () => {
  const { view, pane, cuts, layouts } = await forceGraph({ paths: true })
  const bps = [1_000_000, 1_015_000, 1_030_000, 1_045_000, 1_060_000]
  const xs = () => bps.map(bp => screenXOf(pane, bp)!)
  const before = xs()
  const drawn = placement(pane)
  const asked = [cuts.length, layouts()]
  const width = pane.drawingWidth
  expect(before).toEqual(before.toSorted((a, b) => a - b))

  view.horizontallyFlip()
  await wait(SETTLE_MS)
  expect(hostWindow(pane.host!)!.start).toBeCloseTo(1_000_000, 0)
  expect(pane.snapsHostCut).toBe(true)
  expect(pane.framesView).toBe(true)
  expect(pane.cutRegion).toEqual(drawn.cut)
  expect([cuts.length, layouts()]).toEqual(asked)
  expect(pane.scale).toBeCloseTo(drawn.scale, 9)
  xs().forEach((x, i) => {
    expect(x).toBeCloseTo(width - before[i]!, 3)
  })

  view.horizontallyFlip()
  await wait(SETTLE_MS)
  expect(pane.layoutResult).toBe(drawn.layout)
  xs().forEach((x, i) => {
    expect(x).toBeCloseTo(before[i]!, 6)
  })
})

test.each(['view', 'cut'] as const)(
  'in a flipped view framed by the %s, a held force drawing moves the way its ruler does as the view pans',
  async frame => {
    const { view, pane, cuts } = await forceGraph({
      paths: true,
      display: { frame },
    })
    view.horizontallyFlip()
    await wait(SETTLE_MS)
    const asked = cuts.length
    const x = () => screenXOf(pane, 1_030_000)!
    const before = x()
    view.horizontalScroll(100)
    const right = x()
    expect(right).toBeLessThan(before)
    expect(right).toBeGreaterThan(before - 250)
    view.horizontalScroll(-200)
    expect(x()).toBeGreaterThan(before)
    expect(cuts).toHaveLength(asked)
  },
)

test('a restored force track fetches its snapped cut once, folded for the window it is restored into', async () => {
  const { view, cuts, signals } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  const saved = {
    refName: REF,
    assemblyName: ASM,
    start: 950_272,
    end: 1_146_880,
  }
  view.showTrack(
    'graph',
    {},
    { type: 'LinearGraphDisplay', layout: { mode: 'force' }, cutRegion: saved },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts.map(c => c.region)).toEqual([saved])
  expect(signals.some(s => s.aborted)).toBe(false)
  const fresh = await forceGraph()
  expect(pane.cutFoldBp).toBe(fresh.pane.cutFoldBp)
})

test('a force track saved after a pan inside its held cut reopens on the same cut and fold, asks the adapter the same, and draws the same', async () => {
  const subgraphCalls = (env: ReturnType<typeof createEnvironment>) =>
    env.rpcCall.mock.calls
      .filter(([, method]) => method === 'GetSubgraph')
      .map(([, , args]) => JSON.stringify([args.region, args.opts]))
  const panned = await forceGraph({ paths: true })
  await panned.panTo(1_060_000)
  const { pane } = panned
  const saved = getSnapshot(pane)
  expect(snappedCut(hostWindow(pane.host!)!, HOLD_TIMES).start).not.toBe(
    950_272,
  )

  const env = createEnvironment({ paths: true })
  env.view.zoomTo(60_000 / WIDTH_PX)
  env.view.scrollTo(1_060_000 / env.view.bpPerPx)
  // the layout is the track's display config, which a session saves with
  // the track rather than the display
  env.view.showTrack('graph', {}, { ...saved, layout: { mode: 'force' } })
  const reopened = env.view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  reopened.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(reopened.cutRegion).toEqual(pane.cutRegion)
  expect(reopened.cutFoldBp).toBe(pane.cutFoldBp)
  expect(reopened.cutFoldBelowBp).toBe(pane.cutFoldBelowBp)
  expect(subgraphCalls(env)).toEqual(subgraphCalls(panned))
  expect(reopened.nodePositions).toEqual(pane.nodePositions)
  expect(reopened.framesView).toBe(true)
  expect(reopened.scale).toBeCloseTo(pane.scale, 9)
  expect(reopened.translateX).toBeCloseTo(pane.translateX, 6)
  expect(reopened.translateY).toBeCloseTo(pane.translateY, 6)
  expect(saved).toMatchObject({
    cutRegion: { start: 950_272, end: 1_146_880 },
    cutFoldBp: pane.cutFoldBp,
    cutRung: 'wide',
  })
})

test('a force track restored before its view shows a window waits for one, and fetches its cut once', async () => {
  const { view, cuts, signals } = createEnvironment()
  view.setDisplayedRegions([])
  const saved = {
    refName: REF,
    assemblyName: ASM,
    start: 950_272,
    end: 1_146_880,
  }
  view.showTrack(
    'graph',
    {},
    { type: 'LinearGraphDisplay', layout: { mode: 'force' }, cutRegion: saved },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(0)
  runInAction(() => {
    view.setDisplayedRegions([
      { refName: REF, start: 0, end: CONTIG, assemblyName: ASM },
    ])
    view.zoomTo(60_000 / WIDTH_PX)
    view.scrollTo(1_000_000 / view.bpPerPx)
  })
  await wait(SETTLE_MS)
  expect(cuts.map(c => c.region)).toEqual([saved])
  expect(signals.some(s => s.aborted)).toBe(false)
})

test('a snapped cut over the node limit leaves the drawing on screen until the window alone lands, and the track never shows an error for it', async () => {
  const { pane, cuts, panTo } = await forceGraph({
    paths: 'unfoldable',
    windowStart: 1_380_000,
  })
  const states: { phase: string; drawn: boolean; error: unknown }[] = []
  const stop = reaction(
    () => ({
      phase: pane.displayPhase,
      drawn: pane.layoutResult !== undefined,
      error: pane.error,
    }),
    state => states.push(state),
    { fireImmediately: true },
  )
  // past 1.5 Mb the bubbles run eight ranks deep: a window alone there
  // holds 31 nodes and its snapped cut 51
  pane.setMaxGraphNodes(40)
  await wait(SETTLE_MS)
  for (let i = 1; i <= 16; i++) {
    await panTo(1_380_000 + i * 15_000)
  }
  stop()
  expect(pane.cutRegion).toMatchObject({ start: 1_620_000, end: 1_680_000 })
  expect(cuts.some(c => c.region.start === 1_620_000)).toBe(true)
  expect(states.length).toBeGreaterThan(1)
  expect(states.filter(s => !s.drawn)).toEqual([])
  expect(states.filter(s => s.phase === 'error' || s.error)).toEqual([])
}, 30_000)
