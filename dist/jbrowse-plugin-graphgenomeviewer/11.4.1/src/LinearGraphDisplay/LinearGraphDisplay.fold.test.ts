import { FOLD_PX } from '@jbrowse/bandage-core/foldedCut'

import { snapLevel } from '../GraphGenomeView/host'
import {
  SETTLE_MS,
  WIDTH_PX,
  forceGraph,
  shownGraph,
  wait,
} from './displayTestSupport'

test('an rGFA force track folds by its snap level, so a zoom inside one cut folds as a fresh view of it does', async () => {
  const { view, pane, cuts } = await forceGraph()
  const foldAt = (span: number) =>
    Math.round((FOLD_PX * 2 ** (Math.ceil(Math.log2(span) * 2) / 2)) / WIDTH_PX)
  expect(pane.cutFoldBp).toBe(foldAt(60_000))
  view.zoomTo(50_000 / WIDTH_PX, WIDTH_PX / 2)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(pane.cutFoldBp).toBe(foldAt(50_000))
  const centre = view.offsetPx * view.bpPerPx + 25_000
  const fresh = await forceGraph({
    windowStart: centre - 25_000,
    windowBp: 50_000,
  })
  expect(fresh.pane.cutRegion).toEqual(pane.cutRegion)
  expect(fresh.pane.cutFoldBp).toBe(pane.cutFoldBp)
})

test('a zoom ladder of square-root-of-two steps, in and back out, folds anew at every second step, and the fold held stays within twice the one the view wants either way', async () => {
  const { view, pane } = await forceGraph()
  const recuts: boolean[] = []
  for (const by of [
    ...Array(6).fill(Math.SQRT1_2),
    ...Array(6).fill(Math.SQRT2),
  ]) {
    const before = pane.recuts
    view.zoomTo(view.bpPerPx * by, WIDTH_PX / 2)
    await wait(SETTLE_MS)
    recuts.push(pane.recuts > before)
    const want = (FOLD_PX * snapLevel(view.bpPerPx * WIDTH_PX)) / WIDTH_PX
    expect(pane.cutFoldBp! / want).toBeGreaterThan(0.5)
    expect(pane.cutFoldBp! / want).toBeLessThan(2)
  }
  expect(recuts).toEqual([
    false,
    true,
    false,
    true,
    false,
    true,
    false,
    true,
    false,
    true,
    false,
    true,
  ])
}, 30_000)

test('a site opened, sites shown open and links drawn between, inside a cut a pan and a zoom hold, each cut the held region again at the held fold, one fetch apiece, and release nothing, nor does the next pan inside the cut', async () => {
  const { view, pane, cuts, panTo } = await forceGraph({ paths: true })
  await panTo(1_010_000)
  view.zoomTo(view.bpPerPx * Math.SQRT1_2, WIDTH_PX / 2)
  await wait(SETTLE_MS)
  const held = {
    region: pane.cutRegion,
    fold: pane.cutFoldBp,
    recuts: pane.recuts,
  }
  expect(cuts).toHaveLength(1)
  expect(
    Math.round((FOLD_PX * snapLevel(view.bpPerPx * WIDTH_PX)) / WIDTH_PX),
  ).not.toBe(held.fold)
  for (const change of [
    () => {
      pane.toggleSite({ leaves: 1_020_000, rejoins: 1_030_000 })
    },
    () => {
      pane.setSitesOpen(true)
    },
    () => {
      pane.setLinks('between')
    },
  ]) {
    const before = cuts.length
    change()
    await wait(SETTLE_MS)
    expect(cuts.length - before).toBe(1)
    expect(cuts.at(-1)!.region).toEqual(held.region)
    expect(pane.cutRegion).toEqual(held.region)
    expect(pane.cutFoldBp).toBe(held.fold)
    expect(pane.cutFoldBelowBp).toBe(held.fold)
    expect(pane.recuts).toBe(held.recuts)
  }
  expect(pane.cutStale).toBe(false)
  const fetched = cuts.length
  await panTo(1_015_000)
  expect(pane.recuts).toBe(held.recuts)
  expect(cuts).toHaveLength(fetched)
})

test('a layout switched to force right after a zoom, before the window settles, folds its one cut as a fresh force view of the new window does', async () => {
  const { view, pane, cuts } = await shownGraph()
  view.zoomTo(30_000 / WIDTH_PX, WIDTH_PX / 2)
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  const centre = view.offsetPx * view.bpPerPx + 15_000
  const fresh = await forceGraph({
    windowStart: centre - 15_000,
    windowBp: 30_000,
  })
  expect(pane.cutRegion).toEqual(fresh.pane.cutRegion)
  expect(pane.cutFoldBp).toBe(fresh.pane.cutFoldBp)
})
