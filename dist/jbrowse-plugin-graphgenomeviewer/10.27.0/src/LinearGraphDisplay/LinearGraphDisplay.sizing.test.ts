import { UNIFORM_COLOR } from '@jbrowse/bandage-core/grammar/scale'
import { LEGEND_INSET_PX } from '@jbrowse/bandage-core/keyColumn'
import { REFERENCE_STRIP_ZONE_PX } from '@jbrowse/bandage-core/referenceStrip'
import { setConf } from '@jbrowse/core/configuration'

import {
  REF,
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  forceGraph,
  screenXOf,
  shownGraph,
  wait,
} from './displayTestSupport'
import { hostWindow } from '../GraphGenomeView/host'
import { forceLayouts } from '../GraphGenomeView/pane/paneBase'

import type { LinearGraphDisplayModel } from './model'

test('a 20-step pan at GSTM1 and at the amylase locus lays the graph out at most three times', async () => {
  for (const [start, end] of [
    [109_670_011, 109_705_011],
    [103_540_000, 103_780_000],
  ] as const) {
    const span = end - start
    const offset = (i: number) => Math.round((i - 10) * 0.05 * span)
    const { layouts, panTo } = await forceGraph({
      windowStart: start + offset(0),
      windowBp: span,
      contig: 250_000_000,
    })
    for (let i = 1; i <= 20; i++) {
      await panTo(start + offset(i))
    }
    expect(layouts()).toBeLessThanOrEqual(3)
  }
}, 60_000)

// Reset track settings, undo and the config editor write the deletions
// layer to the config, as setConf does here
test('a force track lays out with the FMMM engine by default, and an engine setting from anywhere lays it out again', async () => {
  const { view, rpcCall } = createEnvironment()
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
  const engines = () =>
    rpcCall.mock.calls
      .filter(c => c[1] === 'GraphComputeLayout')
      .map(c => c[2].options?.engine)
  expect(engines()).toEqual(['fmmm'])

  display.setLayoutEngine('stress')
  await vi.waitFor(() => {
    expect(engines()).toEqual(['fmmm', 'stress'])
  })

  setConf(display, ['deletions', 'show'], false)
  await vi.waitFor(() => {
    expect(engines()).toEqual(['fmmm', 'stress', 'stress'])
  })
})

test('a force track lays out for the pane it fits the drawing to: the width to the key column, and the track height less the reference strip', async () => {
  const sized = vi.spyOn(forceLayouts, 'layout')
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      layout: { mode: 'force' },
      heightMode: 'fixed',
    },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  const fits = () => sized.mock.calls.map(c => c[3])
  expect(fits()).toEqual([
    {
      width: display.paneWidth,
      height: 520 - REFERENCE_STRIP_ZONE_PX,
    },
  ])

  display.setLegendSize({ width: 200, height: 100 })
  display.resizeHeight(100)
  display.setLayoutEngine('stress')
  await vi.waitFor(() => {
    expect(fits()).toHaveLength(2)
  })
  expect(fits()[1]).toEqual({
    width: display.paneWidth - (200 + 2 * LEGEND_INSET_PX),
    height: 620 - REFERENCE_STRIP_ZONE_PX,
  })
  sized.mockRestore()
})

test('under grow a force layout is sized for growMaxHeight, never for the height the track grew to, and a drag leaves grow for fit', async () => {
  const sized = vi.spyOn(forceLayouts, 'layout')
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      layout: { mode: 'force' },
      heightMode: 'grow',
    },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.height).toBeLessThan(display.growMaxHeight)
  display.setLayoutEngine('stress')
  await vi.waitFor(() => {
    expect(sized.mock.calls.length).toBeGreaterThan(1)
  })
  expect(sized.mock.calls.map(c => c[3]?.height)).toEqual(
    sized.mock.calls.map(() => display.growMaxHeight - REFERENCE_STRIP_ZONE_PX),
  )
  const grown = display.height
  display.resizeHeight(50)
  expect(display.heightMode).toBe('fit')
  expect(display.height).toBe(grown + 50)
  sized.mockRestore()
})

test('the drawing is the track height, 520 px unless set, and resizing the track resizes it', async () => {
  const { display } = await shownGraph()
  expect(display.height).toBe(520)
  expect(display.canvasHeight).toBe(520)
  display.resizeHeight(-100)
  expect(display.canvasHeight).toBe(420)
})

// KIV-2 and AMY2A lost the key's last row, the strip's edge tab, to the
// track's height
test('a key taller than the track grows the track to show its last row, and a shrink after stays', async () => {
  const { display } = await shownGraph()
  expect(display.height).toBe(520)
  display.setLegendSize({ width: 200, height: 550 })
  expect(display.height).toBe(550 + 2 * LEGEND_INSET_PX)
  expect(display.canvasHeight).toBe(display.height)
  // the labels wait for the floor to be answered, which it is at once
  expect(display.answeredKeyFloor).toBe(display.canvasFloor)
  display.setLegendSize({ width: 200, height: 100 })
  expect(display.answeredKeyFloor).toBe(display.canvasFloor)

  display.resizeHeight(-100)
  expect(display.height).toBe(462)
})

test('a hosted drawing placed by its window lays the window beside the key, not under it', async () => {
  const { pane } = await shownGraph()
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  pane.setLegendSize({ width: 200, height: 100 })
  pane.zoomToFit()
  const seen = hostWindow(pane.host!)!
  expect(pane.keyColumnPx).toBe(200 + 2 * LEGEND_INSET_PX)
  expect(screenXOf(pane, seen.end, true)).toBeLessThanOrEqual(
    pane.paneWidth - pane.keyColumnPx - pane.fitPads.right + 1e-6,
  )
  expect(screenXOf(pane, seen.start)).toBeGreaterThanOrEqual(
    pane.fitPads.left - 1e-6,
  )
})

test('side by side grows a track too short for its panels, and a shrink after stays', async () => {
  const { display } = await shownGraph({ paths: true })
  display.resizeHeight(120 - display.height)
  display.liftWalks([REF, 'HG1'])
  display.setFacet('walk')
  expect(display.facetGrid!.total).toBeLessThanOrEqual(display.height)
  expect(display.height).toBeGreaterThan(120)

  display.resizeHeight(-50)
  expect(display.facetGrid!.total).toBeGreaterThan(display.height)
})

test("a launch names the pane's props without its type, and opens in that layout", async () => {
  const { view, cuts } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      layout: { mode: 'force' },
      nodes: { encoding: { color: { value: UNIFORM_COLOR } } },
    },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(display.chosenLayoutMode).toBe('force')
  expect(display.chosenNodeColor).toBe('uniform')
  expect(display.hostPlacesX).toBe(false)
})
