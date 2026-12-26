import { hostWindow } from '../GraphGenomeView/host'
import {
  ASM,
  CONTIG,
  REF,
  SETTLE_MS,
  WIDTH_PX,
  forceGraph,
  screenXOf,
  wait,
  windowInk,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

test('a held cut asked for a fold of 19.6 bp, which it holds as 20, serves a zoom out by one square root of two and is folded anew at the second, not a step later', async () => {
  const { pane } = await forceGraph({ paths: 'unfoldable' })
  const span = 65_536
  await pane.recutAt({
    refName: REF,
    assemblyName: ASM,
    start: 1_000_000,
    end: 1_000_000 + span,
    bpPerPx: 1.96,
    span,
    regionStart: 0,
    regionEnd: CONTIG,
  })
  expect(pane.cutFoldBp).toBe(20)
  const asked = pane.wantedFoldBp(pane.cutRung, {
    refName: REF,
    assemblyName: ASM,
    start: 1_000_000,
    end: 1_000_000 + span,
    bpPerPx: 1.96,
    span,
    regionStart: 0,
    regionEnd: CONTIG,
  })
  expect(asked).toBeCloseTo(19.6, 9)
  expect(pane.foldHolds(asked * Math.SQRT2)).toBe(true)
  expect(pane.foldHolds(asked * 2)).toBe(false)
  expect(pane.foldHolds(asked / 2)).toBe(false)
  await wait(SETTLE_MS)
})

test("a zoom while a cut is in flight is judged by that cut's fold, not by the last cut's graph drawn whole, so a zoom in by four cuts again at once", async () => {
  const { view, pane, cuts, holdCuts } = await forceGraph({
    paths: 'unfoldable',
  })
  expect(pane.foldRefusal).toBeDefined()
  const answers = holdCuts()
  view.scrollTo(3_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  const inFlight = cuts.length
  expect(answers.length).toBeGreaterThan(0)
  view.zoomTo(view.bpPerPx / 4, view.width / 2)
  await wait(SETTLE_MS)
  expect(cuts.length).toBeGreaterThan(inFlight)
  for (const answer of answers) {
    answer()
  }
  await wait(SETTLE_MS)
}, 30_000)

test("the reference at the window's centre is drawn at the track's centre at every step of a pan inside the cut, the window's stretch its share of the widest stretch as wide as the view", async () => {
  const { view, pane, cuts } = await forceGraph()
  const { padLeft: left, padRight: right } = pane.followPads
  const centre = (left + pane.drawingWidth - right) / 2
  const scale = pane.scale
  for (const start of [1_000_000, 1_001_000, 985_000, 975_000, 970_000]) {
    view.scrollTo(start / view.bpPerPx)
    const seen = hostWindow(pane.host!)!
    const x0 = screenXOf(pane, seen.start)!
    const x1 = screenXOf(pane, seen.end, true)!
    expect((x0 + x1) / 2).toBeCloseTo(centre, 6)
    expect(x1 - x0).toBeCloseTo(pane.drawingWidth - left - right, 6)
    expect(pane.scale / scale).toBeCloseTo(1, 12)
    await wait(SETTLE_MS)
  }
  expect(cuts).toHaveLength(1)
})

test("framed by the whole cut, a view past its sequence's start draws the reference's start where the ruler puts bp 0, so a pan there slides the drawing as one inside does", async () => {
  const { view, pane, cuts } = await forceGraph({
    windowStart: 0,
    display: { frame: 'cut' },
  })
  const { padLeft: left, padRight: right } = pane.followPads
  const usable = pane.drawingWidth - left - right
  for (const px of [0, 50, 100]) {
    view.scrollTo(-px)
    expect(view.offsetPx).toBeCloseTo(-px, 9)
    expect(screenXOf(pane, 0)).toBeCloseTo(left + (usable * px) / WIDTH_PX, 6)
    await wait(SETTLE_MS)
  }
  expect(cuts).toHaveLength(1)
})

test('a zoom inside one level magnifies the held drawing as the view does, step by step, about the window centre, and clips nothing in the window', async () => {
  for (const paths of [false, true]) {
    const { view, pane, cuts } = await forceGraph({ paths })
    const cut = pane.cutRegion
    const { padTop: top, padBottom: bottom } = pane.followPads
    const first = pane.scale
    let before = { scale: first, span: 60_000 }
    for (const span of [58_000, 56_000, 54_000, 52_000, 50_000, 48_000]) {
      view.zoomTo(span / WIDTH_PX, WIDTH_PX / 2)
      await wait(SETTLE_MS)
      expect(pane.cutRegion).toEqual(cut)
      expect(pane.scale).toBeGreaterThanOrEqual(before.scale)
      if (!paths) {
        expect(pane.scale / before.scale).toBeCloseTo(before.span / span, 9)
      }
      const ink = windowInk(pane)
      expect(ink.x0).toBeGreaterThanOrEqual(-1e-6)
      expect(ink.x1).toBeLessThanOrEqual(pane.drawingWidth + 1e-6)
      expect(ink.y0).toBeGreaterThanOrEqual(top - 1e-6)
      expect(ink.y1).toBeLessThanOrEqual(pane.canvasHeight - bottom + 1e-6)
      before = { scale: pane.scale, span }
    }
    expect(before.scale).toBeGreaterThan(1.1 * first)
    expect(cuts).toHaveLength(1)
  }
}, 30_000)

test('a pan at any one width inside the level is a pure translation, and zoom then pan lands where pan then zoom does', async () => {
  const { view, pane, panTo } = await forceGraph({ paths: true })
  for (const span of [60_000, 54_000, 48_000]) {
    view.zoomTo(span / WIDTH_PX, WIDTH_PX / 2)
    await wait(SETTLE_MS)
    const { scale, translateY } = pane
    for (const start of [1_000_000, 1_002_000, 990_000]) {
      view.scrollTo(start / view.bpPerPx)
      expect(pane.scale / scale).toBeCloseTo(1, 12)
      expect(pane.translateY).toBeCloseTo(translateY, 9)
    }
    await wait(SETTLE_MS)
  }
  const at = (p: LinearGraphDisplayModel) => ({
    scale: p.scale,
    translateX: p.translateX,
    translateY: p.translateY,
  })
  await panTo(1_000_000)
  view.zoomTo(60_000 / WIDTH_PX, WIDTH_PX / 2)
  await wait(SETTLE_MS)
  await panTo(1_001_000)
  const zoomThenPan = at(pane)
  view.zoomTo(54_000 / WIDTH_PX, WIDTH_PX / 2)
  await panTo(995_000)
  view.zoomTo(60_000 / WIDTH_PX, WIDTH_PX / 2)
  await wait(SETTLE_MS)
  await panTo(1_001_000)
  const panThenZoom = at(pane)
  expect(panThenZoom.scale).toBeCloseTo(zoomThenPan.scale, 9)
  expect(panThenZoom.translateX).toBeCloseTo(zoomThenPan.translateX, 6)
  expect(panThenZoom.translateY).toBeCloseTo(zoomThenPan.translateY, 6)
}, 30_000)
