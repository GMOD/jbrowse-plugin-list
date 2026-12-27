import { reaction } from 'mobx'

import { hostWindow } from '../GraphGenomeView/host'
import { MIN_CANVAS_HEIGHT } from '../GraphGenomeView/pane/paneBase'
import {
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  forceGraph,
  heldSteps,
  placement,
  wait,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

test('every held step of a 20-step pan is a pure translation, where the width sets the scale and where the height does', async () => {
  for (const [height, binds] of [
    [undefined, 'width'],
    [MIN_CANVAS_HEIGHT, 'height'],
  ] as const) {
    const held = await heldSteps(height)
    expect(held.binds).toBe(binds)
    const pairs = held.steps
      .slice(1)
      .map((step, i) => ({ step, before: held.steps[i]! }))
      .filter(({ step }) => step.same)
    expect(pairs.length).toBeGreaterThanOrEqual(15)
    for (const { step, before } of pairs) {
      expect(step.scale / before.scale).toBeCloseTo(1, 12)
      expect(step.translateY).toBeCloseTo(before.translateY, 9)
    }
  }
}, 60_000)

test('a force layout draws a window the same way however the view came to it', async () => {
  const { view, pane, cuts, panTo } = await forceGraph({ paths: true })
  await panTo(1_001_000)
  const fromTheLeft = placement(pane)
  await panTo(2_000_000)
  await panTo(1_001_000)
  const fromTheRight = placement(pane)
  expect(fromTheRight.cut).toEqual(fromTheLeft.cut)
  expect(fromTheRight.scale).toBeCloseTo(fromTheLeft.scale, 9)
  expect(fromTheRight.translateX).toBeCloseTo(fromTheLeft.translateX, 6)
  expect(fromTheRight.translateY).toBeCloseTo(fromTheLeft.translateY, 6)
  expect(pane.cutRegion).toMatchObject({ start: 950_272, end: 1_146_880 })
  expect(cuts).toHaveLength(2)

  const centre = view.offsetPx + WIDTH_PX / 2
  view.zoomTo(view.bpPerPx * 4, WIDTH_PX / 2)
  await wait(SETTLE_MS)
  expect(pane.cutRegion).not.toEqual(fromTheLeft.cut)
  view.zoomTo(view.bpPerPx / 4, WIDTH_PX / 2)
  await wait(SETTLE_MS)
  expect(view.offsetPx + WIDTH_PX / 2).toBeCloseTo(centre, 6)
  const zoomedBack = placement(pane)
  expect(zoomedBack.cut).toEqual(fromTheLeft.cut)
  expect(zoomedBack.scale).toBeCloseTo(fromTheLeft.scale, 9)
  expect(zoomedBack.translateX).toBeCloseTo(fromTheLeft.translateX, 6)
  expect(zoomedBack.translateY).toBeCloseTo(fromTheLeft.translateY, 6)
})

test('a snapped cut over the node limit falls back to the window alone, which a view always gets there however it came', async () => {
  const { view, pane, cuts, panTo } = await forceGraph({ paths: 'unfoldable' })
  pane.setMaxGraphNodes(12)
  await wait(SETTLE_MS)
  const snappedAt = (start: number) =>
    cuts.filter(c => c.region.start === start).length
  expect(snappedAt(950_272)).toBeGreaterThan(0)
  expect(pane.cutRegion).toMatchObject({ start: 1_000_000, end: 1_060_000 })
  expect(pane.error).toBeUndefined()
  expect(pane.graph!.nodes.length).toBeLessThanOrEqual(12)
  const first = placement(pane)
  const asked = snappedAt(950_272)

  await panTo(1_200_000)
  expect(pane.cutRegion).toMatchObject({ start: 1_200_000, end: 1_260_000 })
  expect(pane.error).toBeUndefined()
  await panTo(1_000_000)
  const back = placement(pane)
  expect(back.cut).toEqual(first.cut)
  expect(back.scale).toBeCloseTo(first.scale, 9)
  expect(back.translateX).toBeCloseTo(first.translateX, 6)
  expect(back.translateY).toBeCloseTo(first.translateY, 6)
  expect(snappedAt(950_272)).toBe(asked)
  expect(view.bpPerPx).toBe(60)

  pane.setMaxGraphNodes(1000)
  await wait(SETTLE_MS)
  expect(pane.cutRegion).toMatchObject({ start: 950_272, end: 1_146_880 })
})

test('a wide cut over the node limit falls back to the snapped cut and that to the window alone, each refused for itself, the snapped cut held while the view is inside it and the window while the ladder gives it', async () => {
  const { pane, view, panTo } = await forceGraph({ paths: 'unfoldable' })
  const rungs: string[] = []
  const stop = reaction(
    () => pane.cutRegion && `${pane.cutRung} ${pane.cutRegion.start}`,
    rung => {
      if (rung) {
        rungs.push(rung)
      }
    },
    { fireImmediately: true },
  )
  // the wide cut here holds 30 nodes, the snapped cut 17 and the window 9
  pane.setMaxGraphNodes(24)
  await wait(SETTLE_MS)
  expect(rungs).toEqual(['wide 950272', 'snapped 966656'])
  const recuts = pane.recuts
  await panTo(1_002_000)
  expect(pane.recuts).toBe(recuts)

  pane.setMaxGraphNodes(12)
  await wait(SETTLE_MS)
  expect(rungs.slice(2)).toEqual([
    'wide 950272',
    'snapped 966656',
    'window 1002000',
  ])
  expect(pane.graph!.nodes.length).toBeLessThanOrEqual(12)
  expect(pane.settleOn(hostWindow(pane.host!)!)).toBe(false)
  view.horizontalScroll(10)
  await wait(SETTLE_MS)
  expect(pane.cutRung).toBe('window')
  expect(pane.cutRegion).toMatchObject({ start: 1_002_600, end: 1_062_600 })
  expect(pane.error).toBeUndefined()
  stop()
})

test('a wide and a snapped cut the adapter refuses over its node limit fall back to the window alone, with no zoom-in notice', async () => {
  const env = createEnvironment({ paths: true })
  env.setDenseAbove(80_000)
  const { view, cuts } = env
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'walks',
    {},
    { type: 'LinearGraphDisplay', layout: { mode: 'force' } },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts.map(c => c.region.start)).toEqual([950_272, 966_656, 1_000_000])
  expect(pane.cutRegion).toMatchObject({ start: 1_000_000, end: 1_060_000 })
  expect(pane.dense).toBeUndefined()
  expect(pane.displayPhase).not.toBe('tooLarge')
  expect(pane.graph).toBeDefined()
})

test('a snapped cut that leaves a haplotype asked for hollow for its size gives way to the window alone, the key says how far to zoom in, and zooming in cuts a narrower window that reads it', async () => {
  const env = createEnvironment({ paths: true })
  env.setMissedAbove(50_000)
  const { view, cuts } = env
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'walks',
    {},
    {
      type: 'LinearGraphDisplay',
      layout: { mode: 'force' },
      data: { unabridged: ['HG1#1'] },
    },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts.map(c => c.region.start)).toEqual([950_272, 1_000_000])
  expect(pane.cutRung).toBe('window')
  expect(pane.missedNote).toBe(
    'HG1#1 is too large to read in full here, so it stays length only. Zoom in to about 50 kb to read it.',
  )
  expect(pane.askedInFullChips).toEqual([
    {
      name: 'HG1#1',
      text: 'HG1#1 (too large here)',
      remove: 'Show HG1#1 as length only again',
    },
  ])
  const recuts = pane.recuts
  view.horizontalScroll(10)
  await wait(SETTLE_MS)
  expect(pane.cutRung).toBe('window')

  view.zoomTo(40_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.recuts).toBeGreaterThan(recuts)
  expect(pane.cutRung).toBe('window')
  const { start, end } = pane.cutRegion!
  expect(end - start).toBeLessThanOrEqual(50_000)
  expect(pane.missedNote).toBeUndefined()
  expect(pane.askedInFullChips).toMatchObject([
    { name: 'HG1#1', text: 'HG1#1' },
  ])

  pane.showLengthOnly('HG1#1')
  await wait(SETTLE_MS)
  view.horizontalScroll(10)
  await wait(SETTLE_MS)
  expect(pane.cutRung).not.toBe('window')
})
