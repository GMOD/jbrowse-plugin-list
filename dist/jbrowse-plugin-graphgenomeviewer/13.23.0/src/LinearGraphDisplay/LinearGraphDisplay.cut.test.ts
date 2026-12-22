import { FOLD_PX } from '@jbrowse/bandage-core/foldedCut'
import { NOT_EVERY_CHANGE } from '@jbrowse/bandage-core/graphKey'
import { setConf } from '@jbrowse/core/configuration'

import { legendSections } from '../GraphGenomeView/legendSections'
import {
  ASM,
  REF,
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  graphX,
  lgvX,
  shownGraph,
  wait,
} from './displayTestSupport'
import { coarseHandover } from './model'

import type { LinearGraphDisplayModel } from './model'

test('showing the track cuts the window with a margin each side, and x is the view', async () => {
  const { view, pane, cuts } = await shownGraph()
  expect(cuts).toHaveLength(1)
  expect(cuts[0]!.tier).toBe('fine')
  expect(cuts[0]!.region.start).toBeLessThan(1_000_000)
  expect(cuts[0]!.region.end).toBeGreaterThan(1_060_000)
  expect(pane.host).toBe(view)
  expect(pane.hostPlacesX).toBe(true)
  expect(pane.viewportOwner).toBe('host')
  expect(pane.scale).toBeCloseTo(1 / view.bpPerPx)
  for (const bp of [1_000_000, 1_030_000, 1_060_000]) {
    expect(graphX(pane, bp)).toBeCloseTo(lgvX(view, bp), 6)
  }
})

test.each([
  [{ hops: 2 }, { hops: 2, context: undefined }],
  [{ context: 2 }, { hops: 1, context: 2 }],
])('a display config stating data %j cuts with %j', async (data, cut) => {
  const { view, cuts } = createEnvironment({ display: { data } })
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts[0]).toMatchObject(cut)
})

test('a pan inside the cut moves x and fetches nothing; one past it re-cuts once', async () => {
  const { view, pane, cuts } = await shownGraph()
  view.horizontalScroll(100)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(graphX(pane, 1_010_000)).toBeCloseTo(lgvX(view, 1_010_000), 6)
  view.scrollTo(2_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  expect(pane.recuts).toBe(2)
  expect(graphX(pane, 2_030_000)).toBeCloseTo(lgvX(view, 2_030_000), 6)
})

test('under a twentieth of a bp per pixel, where the fold rounds to 0 bp, a pan inside the cut fetches nothing', async () => {
  const { view, cuts } = await shownGraph({ windowBp: 30 })
  expect(view.bpPerPx).toBeLessThan(0.05)
  view.horizontalScroll(100)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
})

test('zooming out past the handover cuts the coarse tier, and back in the fine one', async () => {
  const { view, pane, cuts } = await shownGraph()
  view.zoomTo(3_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts.at(-1)!.tier).toBe('coarse')
  // a tier is the same graph folded, so it is cut the same way
  expect(cuts.at(-1)!.hops).toBe(cuts[0]!.hops)
  expect(pane.cutTier).toBe('coarse')
  expect(pane.hostPlacesX).toBe(true)
  view.zoomTo(60_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts.at(-1)!.tier).toBe('fine')
  expect(pane.cutTier).toBe('fine')
})

// A coarse tier was folded under its own threshold when it was built and keeps
// no record of what it folded, so no count of what is hidden there is whole
test("the key counts the variants hidden on the fine tier's cut, and states no number on the coarse tier's", async () => {
  const { view, pane } = await shownGraph()
  const hidden = () =>
    pane.graphKey
      .flatMap(s => s.entries.map(e => e.text))
      .filter(text => text.includes('hidden') || text === NOT_EVERY_CHANGE)
  expect(pane.coarseTierCut).toBe(false)
  expect(hidden()).toEqual([
    expect.stringMatching(/^\d[\d,]* variants? under .+ hidden$/),
  ])
  view.zoomTo(3_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('coarse')
  expect(pane.coarseTierCut).toBe(true)
  expect(hidden()).toEqual([NOT_EVERY_CHANGE])
  view.zoomTo(60_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('fine')
  expect(pane.coarseTierCut).toBe(false)
})

// The coarse tier's nodes with a link-less end, at a coarse zoom
async function coarseTips(tips: 'whole' | 'hopped') {
  const { view, cuts } = createEnvironment({ coarseTips: tips })
  view.zoomTo(3_000_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts.at(-1)!.tier).toBe('coarse')
  const names = display.graph!.nodes.map(n => n.name)
  return {
    long: names.filter(n => n.endsWith('long')),
    short: names.filter(n => n.endsWith('short')),
  }
}

// The hosted HPRC fold10000 tier refolded at 1.35 Mb over chr1 kept 463
// alleles left with a link-less end. An anchored cut says in its header that
// it holds its bubbles whole, so such an allele folds by its length: the
// short one goes, the long one stays.
test('a coarse cut that says its bubbles are whole folds a short allele with a link-less end and keeps a long one', async () => {
  const { long, short } = await coarseTips('whole')
  expect(long).toHaveLength(1)
  expect(short).toEqual([])
})

// A contig layout's cut hops along links and can stop partway through an
// allele, so an end no link meets may run on out of the window
test('a coarse cut that does not say its bubbles are whole keeps a short allele with a link-less end', async () => {
  const { long, short } = await coarseTips('hopped')
  expect(long).toHaveLength(1)
  expect(short).toHaveLength(1)
})

test('the coarse tier of a track cut by haplotype says how far in its walks come back, and the fine tier says nothing', async () => {
  const { view, pane } = await shownGraph()
  const track = view.tracks[0]!.configuration
  view.zoomTo(3_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('coarse')
  // a track with no walk file has no haplotypes to come back
  expect(pane.tierNote).toBeUndefined()
  setConf(track, ['adapter', 'walksLocation'], {
    uri: 'chr22.walks.gz',
    locationType: 'UriLocation',
  })
  expect(pane.tierNote).toMatch(/^Zoom in about [\d.]+× for haplotypes$/)
  expect(legendSections(pane).some(s => s.testid === 'graph-tier-legend')).toBe(
    true,
  )
  view.zoomTo(60_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('fine')
  expect(pane.tierNote).toBeUndefined()
})

test('a tier stating only foldBelowBp hands over at foldBelowBp / FOLD_PX', async () => {
  const { view, pane, cuts } = await shownGraph({
    coarse: { uri: 'graph.tier10000', foldBelowBp: 10_000 },
  })
  expect(pane.coarseAboveBpPerPx).toBe(10_000 / FOLD_PX)
  view.zoomTo(3_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts.at(-1)!.tier).toBe('coarse')
})

test('aboveBpPerPx wins over foldBelowBp', async () => {
  const { pane } = await shownGraph({
    coarse: { uri: 'graph.tier10000', aboveBpPerPx: 700, foldBelowBp: 50_000 },
  })
  expect(pane.coarseAboveBpPerPx).toBe(700)
})

test('coarseHandover', () => {
  expect(coarseHandover(undefined)).toBeUndefined()
  expect(coarseHandover({})).toBeUndefined()
  expect(coarseHandover({ foldBelowBp: 50 })).toBe(5)
  expect(coarseHandover({ foldBelowBp: 0 })).toBeUndefined()
  expect(coarseHandover({ aboveBpPerPx: 1000, foldBelowBp: 50 })).toBe(1000)
  expect(coarseHandover({ aboveBpPerPx: 1000 })).toBe(1000)
})

test('with no coarse tier the margins narrow to the cap, past it the track is too large, and force load cuts it', async () => {
  const { view, pane, cuts } = await shownGraph({ tiered: false })
  view.zoomTo(pane.maxRegionBp / 2 / WIDTH_PX)
  await wait(SETTLE_MS)
  const wide = cuts.at(-1)!.region
  expect(wide.end - wide.start).toBeLessThanOrEqual(pane.maxRegionBp)
  view.zoomTo((pane.maxRegionBp * 2) / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts.at(-1)!.region).toEqual(wide)
  expect(pane.displayPhase).toBe('tooLarge')
  expect(pane.regionTooLargeReason).toMatch(/max 5 Mb/)
  const seen = pane.settledWindow!
  pane.forceLoad()
  await wait(0)
  expect(pane.displayPhase).not.toBe('tooLarge')
  expect(cuts.at(-1)!.region).toMatchObject({
    start: seen.start,
    end: seen.end,
  })
})

test('the ramp spans the graph on screen until the next cut lands', async () => {
  const { view, pane, holdCuts } = await shownGraph()
  const first = pane.graphRegion
  expect(pane.rampDomain).toEqual(first)
  const answers = holdCuts()
  view.scrollTo(2_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(pane.cutRegion).not.toEqual(first)
  expect(pane.rampDomain).toEqual(first)
  answers[0]!()
  await wait(0)
  expect(pane.rampDomain).toEqual(pane.cutRegion)
})

test('a canceled re-cut keeps the graph under it, and the next move cuts again', async () => {
  const { view, pane, cuts, holdCuts } = await shownGraph()
  const answers = holdCuts()
  view.scrollTo(2_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  pane.cancelFetchByUser()
  expect(pane.displayPhase).toBe('canceled')
  expect(pane.hasGraph).toBe(true)
  view.horizontalScroll(10)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(3)
  answers[1]!()
  await vi.waitFor(() => {
    expect(pane.displayPhase).toBe('ready')
  })
})

test('a cut stopped over a drawing that left a haplotype hollow for its size starts no narrower one', async () => {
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
  pane.setUnabridged(['HG1#2'])
  await wait(SETTLE_MS)
  expect(pane.missedForSize).toBe(true)
  // a cut it leaves hollow is answered at once, never held
  env.setMissedAbove(Infinity)
  const answers = env.holdCuts()
  view.scrollTo(2_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(pane.cutSnapped).toBe(true)
  const asked = cuts.length
  pane.cancelFetchByUser()
  for (const answer of answers.splice(0)) {
    answer()
  }
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(asked)
  expect(pane.displayPhase).toBe('canceled')
})

test('removing the track aborts its cut', async () => {
  const { view, holdCuts, signals } = createEnvironment()
  holdCuts()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph')
  await wait(SETTLE_MS)
  expect(signals).toHaveLength(1)
  view.hideTrack('graph')
  expect(signals[0]!.aborted).toBe(true)
})

test('the phase is loading until the graph is drawn, and a failed cut is an error the track shows', async () => {
  const { view, holdCuts, rpcCall } = createEnvironment()
  const answers = holdCuts()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.displayPhase).toBe('loading')
  answers[0]!()
  await vi.waitFor(() => {
    expect(display.displayPhase).toBe('ready')
  })
  // the chrome shows a ready track's status as background progress
  expect(display.statusMessage).toBe('')
  rpcCall.mockRejectedValueOnce(new Error('index gone'))
  display.reload()
  await vi.waitFor(() => {
    expect(display.displayPhase).toBe('error')
  })
  expect(String(display.error)).toMatch(/index gone/)
})

test('a canvas marked drawn before its geometry is painted is not painted', () => {
  const { view } = createEnvironment()
  view.showTrack('graph')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.markCanvasDrawn()
  expect(display.canvasDrawn).toBe(true)
  expect(display.geometryPainted).toBe(false)
  expect(display.painted).toBe(false)
})

test('a failed backend is the renderError phase, not the error a cut reports', async () => {
  const { pane } = await shownGraph()
  expect(pane.displayPhase).toBe('ready')
  pane.setRenderError(new Error('context lost'))
  expect(pane.displayPhase).toBe('renderError')
  expect(pane.error).toBeUndefined()
})

test('a restored session cuts the region it saved', async () => {
  const { view, cuts } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  const saved = {
    refName: REF,
    assemblyName: ASM,
    start: 990_000,
    end: 1_070_000,
  }
  view.showTrack('graph', {}, { type: 'LinearGraphDisplay', cutRegion: saved })
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(cuts[0]!.region).toEqual(saved)
})

test('a track restored before its view measures its width waits for the width, then cuts', async () => {
  const { session, newView, cuts } = createEnvironment()
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  const bpPerPx = 60_000 / WIDTH_PX
  const restored = session.setOther(
    newView({ bpPerPx, offsetPx: 1_000_000 / bpPerPx }),
  )
  restored.showTrack('graph')
  const display = restored.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.paneWidth).toBe(0)
  expect(cuts).toHaveLength(0)
  restored.setWidth(WIDTH_PX)
  await wait(SETTLE_MS)
  expect(errors).not.toHaveBeenCalled()
  expect(cuts).toHaveLength(1)
  expect(cuts[0]!.region.start).toBeLessThan(1_000_000)
  expect(cuts[0]!.region.end).toBeGreaterThan(1_060_000)
  expect(display.keyView.maxX - display.keyView.minX).toBeGreaterThan(0)
  errors.mockRestore()
})
