import { UNIFORM_COLOR } from '@jbrowse/bandage-core/grammar/scale'
import { LEGEND_INSET_PX } from '@jbrowse/bandage-core/keyColumn'
import { FIT_PADDING } from '@jbrowse/bandage-core/layout/fitAssumptions'
import { REFERENCE_STRIP_ZONE_PX } from '@jbrowse/bandage-core/referenceStrip'
import { setConf } from '@jbrowse/core/configuration'

import { KEY_MIN_WIDTH_PX } from '../GraphGenomeView/components/legendStyles'
import { hostWindow } from '../GraphGenomeView/host'
import { KEY_LAYOUT_BAND_PX } from '../GraphGenomeView/pane/fitViews'
import { forceLayouts } from '../GraphGenomeView/pane/paneBase'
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
test('a force track lays out with the stress engine by default, and an engine setting from anywhere lays it out again', async () => {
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
  expect(engines()).toEqual(['stress'])

  display.setLayoutEngine('fmmm')
  await vi.waitFor(() => {
    expect(engines()).toEqual(['stress', 'fmmm'])
  })

  setConf(display, ['deletions', 'show'], false)
  await vi.waitFor(() => {
    expect(engines()).toEqual(['stress', 'fmmm', 'fmmm'])
  })
})

// The key is measured once the display's lazily loaded component mounts,
// which a load can do before its cut lands or after it. A layout read the
// pane at the moment it ran, and nothing laid it out again, so
// chr13:60-70 Mb on the HPRC coarse tier drew its band 3 px lower on one
// load than the next
test('a force layout is sized for the pane drawn, whether the cut lands before the key is measured or after, and with the key hidden', async () => {
  const fitsWhen = async (keyFirst: boolean, legend: { show: boolean }) => {
    const asked = vi.spyOn(forceLayouts, 'ready')
    const { view } = createEnvironment()
    view.zoomTo(60_000 / WIDTH_PX)
    view.scrollTo(1_000_000 / view.bpPerPx)
    view.showTrack(
      'graph',
      {},
      {
        type: 'LinearGraphDisplay',
        layout: { mode: 'force' },
        legend: { placement: 'column', ...legend },
      },
    )
    const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
    // what the stack measures in the page: a key in a column at its least
    // width, or the controls alone where the key is hidden
    const measure = () => {
      display.setLegendSize(
        legend.show
          ? { width: KEY_MIN_WIDTH_PX, height: 159 }
          : { width: 60, height: 22 },
      )
    }
    if (keyFirst) {
      measure()
    }
    display.startRenderingBackend(fakeRenderer())
    await wait(SETTLE_MS)
    if (!keyFirst) {
      measure()
    }
    const widths = asked.mock.calls.map(c => c[2]?.width)
    asked.mockRestore()
    return { widths, drawn: display.drawingWidth, pane: display.paneWidth }
  }
  const beside = await fitsWhen(true, { show: true })
  expect(beside.drawn).toBe(
    beside.pane - (KEY_MIN_WIDTH_PX + 2 * LEGEND_INSET_PX),
  )
  expect(beside.widths.length).toBeGreaterThan(0)
  expect(beside.widths).toEqual(beside.widths.map(() => beside.drawn))
  expect(await fitsWhen(false, { show: true })).toEqual(beside)

  const hidden = await fitsWhen(true, { show: false })
  expect(hidden.drawn).toBe(hidden.pane)
  expect(hidden.widths).toEqual(hidden.widths.map(() => hidden.pane))
  expect(await fitsWhen(false, { show: false })).toEqual(hidden)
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
      legend: { placement: 'column' },
    },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  const fits = () => sized.mock.calls.map(c => c[3])
  expect(fits()).toEqual([
    {
      width: display.paneWidth - (KEY_MIN_WIDTH_PX + 2 * LEGEND_INSET_PX),
      height: 600 - REFERENCE_STRIP_ZONE_PX,
    },
  ])

  display.setLegendSize({ width: 200, height: 100 })
  display.resizeHeight(100)
  display.setLayoutEngine('fmmm')
  await vi.waitFor(() => {
    expect(fits()).toHaveLength(2)
  })
  expect(fits()[1]).toEqual({
    width: display.paneWidth - (200 + 2 * LEGEND_INSET_PX),
    height: 700 - REFERENCE_STRIP_ZONE_PX,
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
  display.setLayoutEngine('fmmm')
  await vi.waitFor(() => {
    expect(sized.mock.calls.length).toBeGreaterThan(1)
  })
  expect(sized.mock.calls.map(c => c[3]?.height)).toEqual(
    // less the band its key takes past the fit's margin
    sized.mock.calls.map(
      () =>
        display.growMaxHeight -
        REFERENCE_STRIP_ZONE_PX -
        (display.keyBandIn(KEY_LAYOUT_BAND_PX) - FIT_PADDING),
    ),
  )
  const grown = display.height
  display.resizeHeight(50)
  expect(display.heightMode).toBe('fit')
  expect(display.height).toBe(grown + 50)
  sized.mockRestore()
})

test('the drawing is the track height, 600 px unless set, and resizing the track resizes it', async () => {
  const { display } = await shownGraph()
  expect(display.height).toBe(600)
  expect(display.canvasHeight).toBe(600)
  display.resizeHeight(-100)
  expect(display.canvasHeight).toBe(500)
})

// KIV-2 and AMY2A lost the key's last row, the strip's edge tab, to the
// track's height
test('a key taller than the track grows the track to show its last row, and a shrink after stays', async () => {
  const { display } = await shownGraph()
  expect(display.height).toBe(600)
  display.setLegendSize({ width: 200, height: 650 })
  expect(display.height).toBe(650 + 2 * LEGEND_INSET_PX)
  expect(display.canvasHeight).toBe(display.height)
  // the labels wait for the floor to be answered, which it is at once
  expect(display.answeredKeyFloor).toBe(display.canvasFloor)
  display.setLegendSize({ width: 200, height: 100 })
  expect(display.answeredKeyFloor).toBe(display.canvasFloor)

  display.resizeHeight(-100)
  expect(display.height).toBe(562)
})

test('a hosted drawing placed by its window lays the window beside the key, not under it', async () => {
  const { pane } = await forceGraph({
    display: { legend: { placement: 'column' } },
  })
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
