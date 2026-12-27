import { inkUnderBox } from '@jbrowse/bandage-core/drawnInk'
import { NOT_EVERY_CHANGE } from '@jbrowse/bandage-core/graphKey'
import { labelledNodeLengths } from '@jbrowse/bandage-core/graphLabels'
import { LEGEND_INSET_PX } from '@jbrowse/bandage-core/keyColumn'
import { FIT_PADDING } from '@jbrowse/bandage-core/layout/fitAssumptions'
import { NO_FOLD } from '@jbrowse/bandage-core/levelOfDetail'
import {
  REFERENCE_STRIP_PX,
  REFERENCE_STRIP_ZONE_PX,
  stripPixels,
} from '@jbrowse/bandage-core/referenceStrip'
import { rangeText } from '@jbrowse/bandage-core/walkKey'
import { fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import GraphCanvas, { Legends } from '../GraphGenomeView/components/GraphCanvas'
import LayoutSwitch from '../GraphGenomeView/components/LayoutSwitch'
import { LegendPanel } from '../GraphGenomeView/components/Legend'
import { PaneSvgLayer } from '../GraphGenomeView/components/PaneLayer'
import { KeySwitch } from '../GraphGenomeView/components/keyControls'
import { hostWindow } from '../GraphGenomeView/host'
import {
  drawnLegendSections,
  legendSections,
} from '../GraphGenomeView/legendSections'
import { MIN_CANVAS_HEIGHT } from '../GraphGenomeView/pane/paneBase'
import { nodesOutsideWindow } from '../GraphGenomeView/viewWindow'
import {
  REF,
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  forceGraph,
  lgvX,
  screenXOf,
  shownGraph,
  wait,
  windowInk,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

test('a snapped cut panned back to is drawn again without a fetch or a layout, for the last four cuts', async () => {
  const { pane, cuts, layouts, panTo } = await forceGraph()
  const first = { graph: pane.graph, layout: pane.layoutResult }
  await panTo(1_100_000)
  expect(cuts).toHaveLength(2)
  await panTo(1_000_000)
  expect(cuts).toHaveLength(2)
  expect(layouts()).toBe(2)
  expect(pane.graph).toBe(first.graph)
  expect(pane.layoutResult).toBe(first.layout)

  for (const start of [1_100_000, 1_200_000, 1_300_000, 1_400_000]) {
    await panTo(start)
  }
  expect(cuts).toHaveLength(5)
  await panTo(1_000_000)
  expect(cuts).toHaveLength(6)
  expect(pane.graph).not.toBe(first.graph)
})

test('a pan inside the held cut keeps the reference strip whole and true to the linear view, running on past both edges with no mark or key line there, and the key names no shade for the part in view', async () => {
  const { view, pane, holdCuts } = await forceGraph()
  holdCuts()
  view.horizontalScroll(50)
  await wait(SETTLE_MS)
  const frame = pane.hostBpFrame!
  const blocks = pane.referenceStripBlocks
  expect(pane.referenceStripShown).toBe(true)
  for (const b of blocks) {
    expect(b.bp0 * frame.scale + frame.translateX).toBeCloseTo(
      lgvX(view, b.bp0),
      6,
    )
  }
  const pixels = stripPixels(blocks, frame, pane.paneWidth, 1)
  expect(pixels[0]!.x0).toBeLessThanOrEqual(0)
  expect(pixels.at(-1)!.x1).toBeGreaterThanOrEqual(pane.paneWidth)
  const xs = blocks
    .flatMap(b => [b.bp0, b.bp1])
    .map(bp => bp * frame.scale + frame.translateX)
  expect(xs.reduce((m, x) => Math.min(m, x), Infinity)).toBeLessThan(0)
  expect(xs.reduce((m, x) => Math.max(m, x), -Infinity)).toBeGreaterThan(
    pane.paneWidth,
  )
  const entries = pane.graphKey.flatMap(s => s.entries)
  expect(entries.map(e => e.text)).not.toContainEqual(
    expect.stringMatching(/pane edge|in view/),
  )
})

test('the graph outlines the selected node the strip outlines, unless the drawing folds it', async () => {
  const { pane } = await forceGraph()
  const node = pane.graph!.nodes.find(n => pane.nodeSpan(n.id))!.id
  pane.setSelectedNode(node)
  expect(pane.referenceStripLit).toEqual(pane.nodeSpan(node))
  expect(pane.referenceStripNode).toBe(node)
  const { batch, view } = pane.buildDrawing(undefined, false)!
  pane.setGeometryMetrics(
    0,
    { ...batch, collapsed: { ...NO_FOLD, nodes: new Set([node]) } },
    view,
  )
  expect(pane.referenceStripLit).toEqual(pane.nodeSpan(node))
  expect(pane.referenceStripNode).toBeNull()
})

test('with hover off, a hovered node is neither boxed on the strip nor lifted and outlined, and a selection still is', async () => {
  const { pane } = await forceGraph()
  const node = pane.graph!.nodes.find(
    n => pane.nodeSpan(n.id) && !pane.folded.has(n.id),
  )!.id
  pane.setHoveredNode(node)
  expect(pane.hoverLayerLit).toBe(node)
  expect(pane.referenceStripLit).toEqual(pane.nodeSpan(node))
  pane.setHover('off')
  expect(pane.hoverLayerLit).toBeNull()
  expect(pane.referenceStripNode).toBeNull()
  expect(pane.referenceStripLit).toBeUndefined()
  pane.setSelectedNode(node)
  expect(pane.hoverLayerLit).toBe(node)
  expect(pane.referenceStripLit).toEqual(pane.nodeSpan(node))
})

test("a drawing placed by its window is cut at the key's column on its canvas, hover layer and overlays, framed by the view or the whole cut, with a rule there between it and the key", async () => {
  for (const frame of ['view', 'cut']) {
    const { pane, panTo } = await forceGraph({
      display: { frame, legend: { placement: 'column' } },
    })
    await panTo(970_000)
    pane.setLegendSize({ width: 120, height: 40 })
    await wait(0)
    expect(pane.paneWidth - pane.drawingWidth).toBe(120 + 2 * LEGEND_INSET_PX)
    const xs = Object.values(pane.nodePositions ?? {}).flatMap(line =>
      line.map(p => p.x * pane.scale + pane.translateX),
    )
    expect(xs.some(x => x > pane.drawingWidth)).toBe(true)
    const key = pane.paneWidth - pane.drawingWidth
    expect(pane.referenceStripShown).toBe(true)
    expect(pane.drawingClip).toBe(`inset(0px ${key}px 0px 0px)`)
    expect(pane.drawingMask).toBe(
      `linear-gradient(to bottom, transparent ${REFERENCE_STRIP_PX}px, black ${REFERENCE_STRIP_PX}px)`,
    )
    const clip = `clip-path:${pane.drawingClip};mask-image:${pane.drawingMask}`
    const tagOf = (markup: string, testId: string) =>
      new RegExp(`<[a-z]+ [^>]*data-testid="${testId}"[^>]*>`).exec(markup)?.[0]
    const canvas = renderToStaticMarkup(
      createElement(GraphCanvas, {
        model: pane,
        handle: { canvasRef: () => {}, canvas: null },
      }),
    )
    const overlay = renderToStaticMarkup(
      createElement(PaneSvgLayer, { model: pane, zIndex: 2, testId: 'over' }),
    )
    for (const tag of [
      tagOf(canvas, 'graph-genome-canvas'),
      tagOf(canvas, 'graph-hover-layer'),
      tagOf(overlay, 'over'),
    ]) {
      expect(tag).toContain(clip)
    }
    expect(tagOf(canvas, 'graph-legend-stack')).toContain(
      `left:${pane.drawingWidth + LEGEND_INSET_PX}px`,
    )
    expect(tagOf(canvas, 'graph-key-rule')).toContain(
      `left:${pane.drawingWidth}px`,
    )
  }
  const { pane } = await forceGraph()
  await pane.switchLayout('anchored')
  await wait(SETTLE_MS)
  expect(pane.drawingClip).toBeUndefined()
})

test('a track narrower than the key gives it no column: the key lies over the drawing, with no rule, and both exports keep a width', async () => {
  const { pane } = await forceGraph()
  pane.setLegendSize({ width: pane.paneWidth, height: 40 })
  await wait(0)
  expect(pane.keyColumnPx).toBe(0)
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  expect(pane.showsKeyRule).toBe(false)
  expect(pane.drawingClip).toBeUndefined()
  expect(pane.figure()).toContain(`width="${pane.paneWidth}"`)
  const markup = renderToStaticMarkup(
    (await pane.renderSvg()) as React.ReactElement,
  )
  expect(markup).toContain(`<rect width="${pane.paneWidth}"`)
  expect(markup).not.toContain('graph-key-rule')
})

test('showing or hiding the links that skip reference curves the framed links from the new set before anything is laid out again', async () => {
  const { pane } = await forceGraph({ paths: true })
  const before = pane.frameInputs
  expect(before?.deletions).toBe(pane.deletionEdgeIndexes)
  pane.setShown(['deletions'], !pane.showDeletionEdges)
  expect(pane.frameInputs).not.toBe(before)
  expect(pane.frameInputs?.deletions).toBe(pane.deletionEdgeIndexes)
})

test('the key takes a column where the config asks for one, and over the drawing it leaves the window spanning the pane edge to edge, as the ruler does', async () => {
  const column = await forceGraph({
    display: { legend: { placement: 'column' } },
  })
  column.pane.setLegendSize({ width: 120, height: 40 })
  expect(column.pane.legendShown).toBe(true)
  expect(column.pane.legendPlacement).toBe('column')
  expect(column.pane.keyColumnPx).toBe(120 + 2 * LEGEND_INSET_PX)

  const { pane } = await forceGraph({
    display: { legend: { placement: 'overlay' } },
  })
  pane.setLegendSize({ width: 120, height: 40 })
  await wait(0)
  expect(pane.keyColumnPx).toBe(0)
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  const seen = hostWindow(pane.host!)!
  expect(screenXOf(pane, seen.start)).toBeCloseTo(0, 6)
  expect(screenXOf(pane, seen.end, true)).toBeCloseTo(pane.paneWidth, 6)
})

test('a key over the drawing sits in a band above what the pane shows where the track holds both, and over it where it does not', async () => {
  const { pane } = await forceGraph({
    display: { legend: { placement: 'overlay' }, heightMode: 'fixed' },
  })
  pane.setLegendSize({ width: 120, height: 40 })
  await wait(0)
  const band = 40 + 2 * LEGEND_INSET_PX + pane.referenceStripZonePx
  expect(pane.keyBandTop).toBe(band + FIT_PADDING)
  const ys = pane
    .graph!.nodes.filter(n => n.stable?.rank === 0)
    .flatMap(n => pane.nodePositions?.[n.id] ?? [])
    .filter(p => p.x * pane.scale + pane.translateX >= 0)
    .map(p => pane.toScreen(p).y)
  expect(ys.length).toBeGreaterThan(0)
  expect(ys.every(y => y >= band)).toBe(true)

  pane.setHeight(MIN_CANVAS_HEIGHT)
  pane.setLegendSize({ width: 120, height: 60 })
  await wait(0)
  expect(pane.keyBandTop).toBeUndefined()
})

// Dropped below its key, a tube map 40 px tall stood 200 px under the genes it
// lines up with at MHC, and beside it, it would have stood off them
test("a drawing on the linear view's own bp starts at the top of the track whatever the key's height, shown or hidden, and its key floats over the full width in a clear corner", async () => {
  const { pane } = await shownGraph()
  expect(pane.viewportOwner).toBe('host')
  pane.setHeight(600)
  pane.setKeyControlsSize({ width: 150, height: 20 })
  const measure = async (height: number) => {
    pane.resetKeyFrame()
    pane.setLegendSize({ width: 120, height })
    await wait(0)
  }
  const top = () => pane.toScreen({ x: 0, y: pane.layoutBounds!.minY }).y
  const { x } = pane.toScreen({ x: 0, y: 0 })

  for (const height of [40, 300, 560]) {
    await measure(height)
    expect(top()).toBeCloseTo(pane.fitPads.top, 6)
  }
  await measure(40)
  expect(pane.legendPlacement).toBe('corner')
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  expect(pane.keyCorner?.corner).toBe('bottom-right')

  pane.setShown(['legend'], false)
  await wait(0)
  expect(top()).toBeCloseTo(pane.fitPads.top, 6)
  expect(pane.toScreen({ x: 0, y: 0 }).x).toBe(x)
})

test('a tube map on the reference has its key at the bottom right, under its tubes', async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemapref')
  await wait(SETTLE_MS)
  pane.setHeight(600)
  pane.setKeyControlsSize({ width: 150, height: 20 })
  pane.setLegendSize({ width: 120, height: 60 })
  await wait(0)
  expect(pane.viewportOwner).toBe('host')
  expect(pane.keyCorner?.corner).toBe('bottom-right')
  expect(pane.keyCorner!.y0).toBeGreaterThan(
    pane.tubeMapFrame!.y(pane.tubeMapPicture!.bounds.maxY),
  )
})

// At C4 with 60 haplotypes the tubes fill the track, and the key hid a third
// of the top routes
test('a tube map with no room under it for its key squeezes to make some, by a third at most, and the key lies over the foot of what is left', async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemapref')
  await wait(SETTLE_MS)
  pane.setHeight(MIN_CANVAS_HEIGHT)
  pane.setKeyControlsSize({ width: 150, height: 20 })
  await wait(0)
  const reach = () => {
    const { minY, maxY } = pane.tubeMapPicture!.bounds
    const { y } = pane.tubeMapFrame!
    return { top: y(minY), foot: y(maxY), px: y(maxY) - y(minY) }
  }
  const full = reach()
  // the key whose top edge, with its inset, comes to y
  const keyFrom = async (y: number) => {
    pane.resetKeyFrame()
    pane.setLegendSize({
      width: 120,
      height: MIN_CANVAS_HEIGHT - 2 * LEGEND_INSET_PX - y,
    })
    await wait(0)
    expect(pane.canvasHeight).toBe(MIN_CANVAS_HEIGHT)
  }

  await keyFrom(full.top + 0.9 * full.px)
  const squeezed = reach()
  expect(squeezed.top).toBeCloseTo(full.top, 6)
  expect(squeezed.px).toBeLessThan(0.9 * full.px)
  expect(squeezed.px).toBeGreaterThan(0.66 * full.px)
  expect(pane.keyCorner?.corner).toBe('bottom-right')
  expect(pane.keyCorner!.y0).toBeGreaterThan(squeezed.foot)

  await keyFrom(full.top + 0.4 * full.px)
  const least = reach()
  expect(least.px).toBeCloseTo((2 / 3) * full.px, 6)
  expect(pane.keyCorner?.corner).toBe('bottom-right')
  expect(pane.keyCorner!.y0).toBeLessThan(least.foot)

  // the key reads its marks at the height the tubes have without it
  const { minY, maxY } = pane.tubeMapPicture!.bounds
  const { y } = pane.tubeMapKeyFrame!
  expect(y(maxY) - y(minY)).toBeCloseTo(full.px, 6)

  // a key that loses rows gives the height back, once its new rows let go of
  // the frame a pan holds
  pane.setKeyFrameHeld(false)
  pane.setLegendSize({ width: 120, height: 20 })
  await wait(0)
  expect(reach()).toEqual(full)

  pane.setShown(['legend'], false)
  expect(reach()).toEqual(full)
})

test("a drawing on the linear view's own bp is back at its place when its track, once too short for it, grows", async () => {
  const { pane } = await shownGraph()
  pane.setHeight(600)
  await wait(0)
  const placed = pane.translateY
  pane.setTransform(pane.scale, pane.translateX, placed - 20)
  expect(pane.translateY).not.toBe(placed)
  pane.setHeight(500)
  await wait(0)
  expect(pane.translateY).toBe(placed)
})

test("a force layout is sized for the track's whole width, over a band for its key that no measure of the key changes", async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('force')
  await wait(SETTLE_MS)
  const before = { ...pane.layoutFit }
  expect(pane.legendPlacement).toBe('corner')
  expect(pane.keyColumnPx).toBe(0)
  expect(before.width).toBe(pane.paneWidth)
  pane.setLegendSize({ width: 400, height: 60 })
  pane.setFullKeyHeight(75)
  await wait(0)
  expect(pane.layoutFit).toEqual(before)
  pane.setShown(['legend'], false)
  expect(pane.layoutFit.height).toBeGreaterThan(before.height)
})

test('a hidden key takes no column', async () => {
  const { pane } = await forceGraph({ display: { legend: { show: false } } })
  pane.setLegendSize({ width: 120, height: 40 })
  expect(pane.keyColumnPx).toBe(0)
})

test('a drawing that follows the window draws, labels and ramps over its whole cut by default, so a pan only slides it', async () => {
  const { pane } = await forceGraph({
    loopAtStart: true,
    display: { nodes: { encoding: { color: { field: 'position' } } } },
  })
  const seen = hostWindow(pane.host!)!
  const graph = pane.graph!
  expect(pane.viewWindow).toBeUndefined()
  expect(pane.outsideView.size).toBe(0)

  const branchingOutside = [...nodesOutsideWindow(graph, seen)]
  expect(branchingOutside.length).toBeGreaterThan(0)
  const { batch } = pane.buildDrawing(undefined, false)!
  const drawn = new Set(batch.nodeStrokeRuns.keys())
  expect(branchingOutside.every(id => drawn.has(id))).toBe(true)

  expect(pane.nodeLengths).toEqual(
    labelledNodeLengths(graph, pane.fullSpec.labels),
  )

  const region = pane.graphRegion!
  expect(pane.rampDomain).toEqual(region)
  expect(pane.referenceRampDomain).toEqual({
    start: region.start,
    end: region.end,
  })
})

test("a gene in a drawing's cut but outside the view is pinned by default, and left unpinned where the drawing draws only the view", async () => {
  const pinned = async (display: Record<string, unknown>) => {
    const { pane } = await forceGraph({
      windowStart: 1_020_000,
      display,
      geneLaneFilter: ["jexl:feature.type=='gene'"],
    })
    await wait(0)
    const seen = hostWindow(pane.host!)!
    const gene = pane.backboneGenes?.find(g => g.name === 'insB5')
    expect(gene && gene.end < seen.start).toBe(true)
    return pane.genePins.map(pin => pin.gene.name)
  }
  expect(await pinned({})).toContain('insB5')
  expect(await pinned({ extent: 'view' })).not.toContain('insB5')
})

test('a key over the drawing names the range its colours ramp over: the cut by default, the view under extent view', async () => {
  const rampRange = async (display: Record<string, unknown>) => {
    const { pane } = await forceGraph({
      display: {
        nodes: { encoding: { color: { field: 'position' } } },
        legend: { placement: 'overlay' },
        ...display,
      },
    })
    const entry = pane.graphKey
      .flatMap(section => section.entries)
      .find(e => e.key === 'ramp')
    return { pane, under: entry?.under }
  }
  const fetched = await rampRange({})
  const cut = fetched.pane.graphRegion!
  expect(fetched.under).toBe(rangeText(undefined, cut.start, cut.end))
  const shown = hostWindow(fetched.pane.host!)!
  expect(cut.end - cut.start).toBeGreaterThan(shown.end - shown.start)

  const view = await rampRange({ extent: 'view' })
  const seen = hostWindow(view.pane.host!)!
  expect(view.under).toBe(rangeText(undefined, seen.start, seen.end))
})

test('a drawing that follows the window draws and labels only what the view shows, though its cut runs wider, under extent view', async () => {
  const { pane, view } = await forceGraph({
    loopAtStart: true,
    display: {
      nodes: { encoding: { color: { field: 'position' } } },
      extent: 'view',
    },
  })
  const seen = hostWindow(pane.host!)!
  const cut = pane.cutRegion!
  expect(cut.end - cut.start).toBeGreaterThan(seen.end - seen.start)
  expect(pane.viewWindow).toEqual({ start: seen.start, end: seen.end })

  const outside = pane.graph!.nodes.filter(n => pane.outsideView.has(n.id))
  expect(outside.length).toBeGreaterThan(0)
  expect(outside.every(n => n.stable?.rank !== 0)).toBe(true)
  const { batch } = pane.buildDrawing(undefined, false)!
  const drawn = new Set(batch.nodeStrokeRuns.keys())
  expect(outside.some(n => drawn.has(n.id))).toBe(false)

  const lengths = [...pane.nodeLengths.keys()].map(id =>
    pane.nodeById!.get(id)!,
  )
  expect(
    lengths
      .filter(n => n.stable?.rank === 0)
      .every(
        n =>
          n.stable!.start >= seen.start &&
          n.stable!.start + n.length <= seen.end,
      ),
  ).toBe(true)

  expect(pane.referenceRampDomain).toEqual({
    start: seen.start,
    end: seen.end,
  })
  view.scrollTo(1_010_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(pane.referenceRampDomain?.start).toBeCloseTo(
    hostWindow(pane.host!)!.start,
    6,
  )
})

test('a drawing that draws only the view follows the window with the reference walk lifted and coloured by reference position', async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: {
      extent: 'view',
      walks: [
        {
          name: REF,
          encoding: {
            color: { field: 'position', scale: { scheme: 'rainbow' } },
          },
        },
        { name: 'HG1', encoding: { color: { value: '#d95f02' } } },
      ],
    },
  })
  const seen = hostWindow(pane.host!)!
  expect(pane.followsWindow).toBe(true)
  expect(pane.viewWindow).toEqual({ start: seen.start, end: seen.end })
  expect(pane.walkLift?.walks.map(w => w.name).sort()).toEqual(['HG1', REF])
  expect(pane.walkLift?.referenceDomain).toEqual({
    start: seen.start,
    end: seen.end,
  })
})

test("under threads.mark 'line' the reference strip keeps its one band and draws each lifted walk as a line under it, and the node scheme stays pickable", async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: {
      nodes: { encoding: { color: { field: 'position' } } },
      threads: { mark: 'line' },
      walks: [
        { name: REF, encoding: { color: { value: '#7b3294' } } },
        {
          name: 'HG1',
          label: 'Strain one',
          encoding: { color: { value: '#e66101' } },
        },
      ],
    },
  })
  expect(pane.walkLift?.walks).toHaveLength(2)
  expect(pane.referenceStripShown).toBe(true)
  const blocks = pane.referenceStripBlocks
  expect(
    blocks.every(b => b.colors.length === 1 && b.lines?.length === 2),
  ).toBe(true)
  // the 12 px band, a 15 px row per walk's line and its 11 px label's box, and the 8 px
  // gap under it
  expect(pane.referenceStripPx).toBe(42)
  expect(pane.referenceStripZonePx).toBe(50)
  // each line labelled by the walk's label, or else its sample
  const hg1 = pane.walkLift!.walks.findIndex(w => w.name.startsWith('HG1'))
  expect(pane.referenceStripLabels[hg1]).toBe('Strain one')
  expect(pane.walkLabel(pane.walkLift!.walks[hg1]!.name)).toBe('Strain one')
  expect(pane.colorSchemeLock).toBeUndefined()
})

test('faceted by walk, with the reference walk coloured by reference position, a drawing under extent view does not follow the window', async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: {
      extent: 'view',
      facet: { field: 'walk' },
      walks: [
        {
          name: REF,
          encoding: {
            color: { field: 'position', scale: { scheme: 'rainbow' } },
          },
        },
        { name: 'HG1', encoding: { color: { value: '#d95f02' } } },
      ],
    },
  })
  expect(pane.facetsWalks).toBe(true)
  expect(pane.facetPanels).toHaveLength(2)
  expect(pane.followsWindow).toBe(false)
  expect(pane.viewWindow).toBeUndefined()
})

test("a track's Figure export of facet panels draws no strip of walk rows, which a track's pane shows none of, though rows.show asks for them", async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: {
      rows: { show: true },
      facet: { field: 'walk' },
      walks: [{ name: REF }, { name: 'HG1' }],
    },
  })
  expect(pane.facetPanels).toHaveLength(2)
  expect(pane.walkStripRows).toBeUndefined()
  const svg = pane.figure()
  expect(svg).toContain('<svg')
  expect(svg).not.toContain('graph-walk-reference')
})

test("a track's Figure export is the scene its pane shows: the drawing to the key's column at the track's height, framed as the screen frames it by the view or the whole cut", async () => {
  for (const frame of ['view', 'cut']) {
    // shorter than a view of its own is at most, which it is not drawn at
    const { pane, panTo } = await forceGraph({
      display: { frame, height: 500 },
    })
    await panTo(970_000)
    pane.setLegendSize({ width: 120, height: 40 })
    await wait(0)
    expect(pane.framesView).toBe(frame === 'view')
    const svg = pane.figure()!
    expect(svg).toContain(
      `width="${pane.drawingWidth}" height="${pane.canvasHeight - REFERENCE_STRIP_PX}">`,
    )
    expect(pane.canvasHeight).toBeLessThan(pane.paneCeiling)
    const px = (v: number) => +v.toFixed(1)
    const drawnAt = (pane.graph?.nodes ?? [])
      .filter(n => n.stable?.rank === 0)
      .map(n => pane.nodePositions?.[n.id]?.[0])
      .filter(p => p !== undefined)
      .map(
        p =>
          `M${px(p.x * pane.scaleX + pane.translateX)} ${px(p.y * pane.scaleY + pane.translateY - REFERENCE_STRIP_PX)}L`,
      )
    expect(drawnAt.length).toBeGreaterThan(0)
    expect(drawnAt.some(d => svg.includes(d))).toBe(true)
  }
})

test("framed by the view, the key reads the marks drawn from the strip's lower edge to the rule, where the drawing is cut", async () => {
  const { pane } = await forceGraph()
  pane.setLegendSize({ width: 120, height: 40 })
  await wait(SETTLE_MS)
  expect(pane.framesView).toBe(true)
  const view = pane.liveKeyView
  expect(view.minY * pane.scaleY + pane.translateY).toBeCloseTo(
    REFERENCE_STRIP_PX,
    6,
  )
  expect(view.maxX * pane.scaleX + pane.translateX).toBeCloseTo(
    pane.drawingWidth,
    6,
  )
})

test("the key's column is sized by every row the key could show, so the drawing's area is the same whether a line-end row is shown or not", async () => {
  const { pane } = await forceGraph({
    display: { legend: { placement: 'column' } },
  })
  await wait(SETTLE_MS)
  const canvas = renderToStaticMarkup(
    createElement(GraphCanvas, {
      model: pane,
      handle: { canvasRef: () => {}, canvas: null },
    }),
  )
  expect(canvas).toContain('data-testid="graph-key-column-sizer"')
  const sizer = () =>
    renderToStaticMarkup(
      createElement(LegendPanel, {
        model: pane,
        sections: legendSections(pane, pane.possibleGraphKey),
        bare: true,
      }),
    )
  const shown = () => legendSections(pane).map(section => section.testid)
  const tip = sizer()
  expect(tip).toContain('continues outside the region')
  pane.setShown(['ends'], false)
  await wait(SETTLE_MS)
  expect(shown()).not.toContain('graph-line-end-legend')
  expect(sizer()).toBe(tip)
})

// The key took a fifth of a 1400 px track and nothing on the track took it
// away: only Edit plot's legend.show did. The layout switch heads the key and
// goes with it, so a hidden key leaves the drawing only the controls
test("the key's switch, at the top right with the haplotypes, takes the key, its column and the layout switch heading it away, leaving the controls, and brings them back measured again", async () => {
  const { pane } = await forceGraph({
    display: { legend: { placement: 'column' } },
  })
  await wait(SETTLE_MS)
  const { unmount } = render(
    createElement(
      Legends,
      { model: pane, heading: createElement(LayoutSwitch, { model: pane }) },
      createElement(KeySwitch, { model: pane }),
    ),
  )
  const sized = () => {
    pane.setLegendSize({ width: 120, height: 40 })
  }
  sized()
  const shown = pane.keyShape
  expect(pane.keyColumnPx).toBe(120 + 2 * LEGEND_INSET_PX)
  expect(screen.queryByTestId('graph-key-column-sizer')).not.toBeNull()
  expect(screen.queryByTestId('graph-layout-switch')).not.toBeNull()
  const button = screen.getByTestId('graph-key-switch')
  expect(button.getAttribute('aria-pressed')).toBe('true')
  expect(button.title).toBe('Hide the key')

  fireEvent.click(button)
  expect(pane.legendShown).toBe(false)
  expect(pane.keyShape).not.toBe(shown)
  expect(pane.keyColumnPx).toBe(0)
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  expect(screen.queryByTestId('graph-key-column-sizer')).toBeNull()
  expect(document.querySelector('[data-testid$="-legend"]')).toBeNull()
  expect(screen.queryByTestId('graph-layout-switch')).toBeNull()
  expect(screen.getByTestId('graph-key-switch')).toBe(button)
  expect(button.getAttribute('aria-pressed')).toBe('false')
  expect(button.title).toBe('Show the key')

  fireEvent.click(button)
  sized()
  expect(pane.legendShown).toBe(true)
  expect(pane.keyShape).toBe(shown)
  expect(pane.keyColumnPx).toBe(120 + 2 * LEGEND_INSET_PX)
  expect(document.querySelector('[data-testid$="-legend"]')).not.toBeNull()
  expect(screen.queryByTestId('graph-layout-switch')).not.toBeNull()
  unmount()
})

test("on a track the layout switch closes the key, in the corner it keeps from one layout to the next, and a track with its key hidden draws no layout switch; the graph genome view's pane draws none", async () => {
  const { pane } = await forceGraph()
  const onTrack = () =>
    renderToStaticMarkup(
      createElement(GraphCanvas, {
        model: pane,
        handle: { canvasRef: () => {}, canvas: null },
      }),
    )
  const shown = onTrack()
  const at = shown.indexOf('graph-layout-switch')
  expect(shown.indexOf('graph-key-switch')).toBeGreaterThan(-1)
  expect(at).toBeGreaterThan(shown.indexOf('graph-key-switch'))
  expect(shown.indexOf('-legend"')).toBeGreaterThan(-1)
  expect(at).toBeGreaterThan(shown.lastIndexOf('-legend"'))
  pane.setShown(['legend'], false)
  const hidden = onTrack()
  expect(hidden).toContain('data-testid="graph-key-switch"')
  expect(hidden).not.toContain('graph-layout-switch')
  const standalone = renderToStaticMarkup(
    createElement(GraphCanvas, { model: pane }),
  )
  expect(standalone).toContain('data-testid="graph-key-switch"')
  expect(standalone).not.toContain('graph-layout-switch')
})

// where the pane lays a key in a corner, in a corner or under its controls
const keyPlaced = (pane: LinearGraphDisplayModel) =>
  pane.keyCorner ?? pane.keyUnderControls

// Myo5a's key took a column a third of the track wide, and the drawing beside
// it shrank to fit; empty paper lay under the backbone at the bottom right
test('a key in a corner lies over the drawing where its ink leaves room, with the drawing fitted as with no key, the controls alone at the top right, the layout switch heading the key, and the labels kept out of both', async () => {
  const hidden = await forceGraph({ display: { legend: { show: false } } })
  const { pane } = await forceGraph({
    display: { legend: { placement: 'corner' } },
  })
  pane.setKeyControlsSize({ width: 150, height: 20 })
  pane.setLegendSize({ width: 120, height: 40 })
  await wait(0)
  expect(pane.keyInCorner).toBe(true)
  expect(pane.keyColumnPx).toBe(0)
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  // the drawing as with no key, but for a band along the foot (below)
  expect(pane.screenTransform).toMatchObject({
    scaleX: hidden.pane.screenTransform.scaleX,
    scaleY: hidden.pane.screenTransform.scaleY,
    translateX: hidden.pane.screenTransform.translateX,
  })
  const corner = pane.keyCorner
  if (!corner) {
    throw new Error('no corner is clear')
  }
  expect(corner.x1 - corner.x0).toBe(120)
  expect(corner.y1 - corner.y0).toBe(40)
  const ink = inkUnderBox(pane.drawnInk, {
    ...pane.screenTransform,
    width: pane.paneWidth,
    height: pane.canvasHeight,
  })
  expect(ink(corner, () => false)).toBe(false)
  expect(pane.keyBoxes).toEqual([pane.keyControlsBox, corner])

  // jsdom measures every box as empty, so the key's place is the model's
  render(
    createElement(
      Legends,
      { model: pane, heading: createElement(LayoutSwitch, { model: pane }) },
      createElement(KeySwitch, { model: pane }),
    ),
  )
  const box = screen.getByTestId('graph-key-corner')
  const placed = keyPlaced(pane)
  // from the right edge, so a key once narrow can be measured wider
  expect(box.style.right).toBe(`${LEGEND_INSET_PX}px`)
  expect(box.style.left).toBe('')
  expect(box.style.top).toBe(`${placed.y0}px`)
  expect(box.querySelector('[data-testid$="-legend"]')).not.toBeNull()
  expect(
    box.querySelector('[data-testid="graph-layout-switch"]'),
  ).not.toBeNull()
  const stack = screen.getByTestId('graph-legend-stack')
  expect(stack.querySelector('[data-testid="graph-key-switch"]')).not.toBeNull()
  expect(stack.querySelector('[data-testid="graph-layout-switch"]')).toBeNull()
  expect(stack.querySelector('[data-testid$="-legend"]')).toBeNull()
})

test("a force drawing is framed over a band along the track's foot as tall as every row its key could show, and the key keeps to its bottom right", async () => {
  const { pane } = await forceGraph()
  pane.setKeyControlsSize({ width: 150, height: 20 })
  pane.setLegendSize({ width: 120, height: 60 })
  pane.setFullKeyHeight(75)
  await wait(SETTLE_MS)
  expect(pane.legendPlacement).toBe('corner')
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  const band = pane.keyBandPx
  expect(band).toBeGreaterThan(75 + 2 * LEGEND_INSET_PX)
  const ink = windowInk(pane)
  expect(ink.y1).toBeLessThanOrEqual(pane.canvasHeight - band + 1e-6)
  expect(pane.keyCorner?.corner).toBe('bottom-right')
  expect(pane.keyCorner!.y0).toBeGreaterThan(pane.canvasHeight - band)

  // a row that comes and goes as the view pans moves nothing
  const placed = { ...pane.screenTransform }
  pane.setLegendSize({ width: 120, height: 75 })
  await wait(SETTLE_MS)
  expect(pane.screenTransform).toEqual(placed)
})

test('a tooltip and a highlight name keep out of the key alone, not of the height over it', async () => {
  const { pane } = await forceGraph()
  pane.setLegendSize({ width: 700, height: 75 })
  pane.setKeyControlsSize({ width: 150, height: 20 })
  await wait(0)
  const { y0 } = pane.keyCorner!
  expect(pane.canvasHeight - pane.tooltipBottomPx).toBeLessThan(y0)
  expect(pane.tooltipRightPx).toBe(8)
  expect(pane.keyBoxes).toHaveLength(2)
  expect(pane.keyBoxes!.every(box => box.y1 - box.y0 <= 75)).toBe(true)
  pane.setShown(['legend'], false)
  expect(pane.tooltipBottomPx).toBe(8)
})

test('a low track asks its layout for one height before its reference strip shows and after', async () => {
  const { pane } = await forceGraph({ display: { height: 260 } })
  expect(pane.referenceStripShown).toBe(true)
  const { height } = pane.layoutFit
  expect(pane.scaleRoom - REFERENCE_STRIP_ZONE_PX - height).toBe(
    pane.layoutBandPx,
  )
  const band = pane.layoutBandPx
  pane.setShown(['strip'], false)
  expect(pane.layoutBandPx).toBeGreaterThanOrEqual(band)
})

test("a track asked for less height than its key's band and a drawing over it is that tall, and one at its default height never grows for its key", async () => {
  const { pane } = await forceGraph()
  const height = pane.height
  pane.setFullKeyHeight(150)
  await wait(SETTLE_MS)
  expect(pane.height).toBe(height)
  pane.setHeight(MIN_CANVAS_HEIGHT)
  pane.setFullKeyHeight(160)
  await wait(SETTLE_MS)
  expect(pane.canvasFloor).toBeGreaterThan(160 + pane.fitPadTop)
  expect(pane.height).toBeGreaterThanOrEqual(pane.canvasFloor)
})

test('a key too tall for its corner lies under the controls at the top right', async () => {
  const { pane } = await shownGraph()
  pane.setKeyControlsSize({ width: 150, height: 20 })
  pane.setLegendSize({
    width: 120,
    height: pane.canvasHeight - 2 * LEGEND_INSET_PX,
  })
  await wait(0)
  expect(pane.keyCorner).toBeUndefined()
  const under = pane.keyUnderControls
  expect(under.y0).toBe(pane.keyControlsBox!.y1 + LEGEND_INSET_PX)
  expect(pane.keyBoxes).toEqual([pane.keyControlsBox, under])
})

// The key's line saying what is hidden counts what the view holds, so a pan
// brings sites in and out of it. The column the key takes is the width of
// the sizer, which keys every site the graph hid; jsdom lays nothing out, so
// the sizer's markup, which alone sets that width, is what is measured
const sizerOf = (pane: LinearGraphDisplayModel) =>
  renderToStaticMarkup(
    createElement(LegendPanel, {
      model: pane,
      sections: legendSections(pane, pane.possibleGraphKey),
      bare: true,
    }),
  )
const hiddenLineOf = (pane: LinearGraphDisplayModel) =>
  pane.graphKey
    .flatMap(section => section.entries.map(e => e.text))
    .find(text => text.includes('hidden') || text === NOT_EVERY_CHANGE)

test("the key's column holds still while a pan within the cut changes how many variants the hidden line counts", async () => {
  // a site every 20 kb, two or three of them in a 50 kb view
  const { view, pane, cuts } = await shownGraph({ windowBp: 50_000 })
  const lines = new Set<string | undefined>()
  const sizers = new Set<string>()
  for (let step = 0; step < 4; step++) {
    lines.add(hiddenLineOf(pane))
    sizers.add(sizerOf(pane))
    view.horizontalScroll(5000 / view.bpPerPx)
    await wait(SETTLE_MS)
  }
  expect(cuts).toHaveLength(1)
  expect(lines.size).toBeGreaterThan(1)
  expect(sizers.size).toBe(1)
  expect([...sizers][0]).toContain('hidden')
})

test("panned across chr1:1-50 Mb at a 30 Mb view, on the coarse tier's one cut, the key's column holds still", async () => {
  const { view, cuts } = createEnvironment({ contig: 60_000_000 })
  view.zoomTo(30_000_000 / WIDTH_PX)
  view.scrollTo(0)
  view.showTrack('graph')
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('coarse')
  const sizers = new Set<string>()
  const lines = new Set<string | undefined>()
  for (const start of [0, 5_000_000, 10_000_000, 15_000_000, 20_000_000]) {
    view.scrollTo(start / view.bpPerPx)
    await wait(SETTLE_MS)
    lines.add(hiddenLineOf(pane))
    sizers.add(sizerOf(pane))
  }
  expect(cuts).toHaveLength(1)
  expect([...lines]).toEqual([NOT_EVERY_CHANGE])
  expect(sizers.size).toBe(1)
})

// A stated fold folds the cut whatever the zoom, so zooming in draws none of
// what it hid
test("the hidden line's hover says a zoom in draws what is hidden only where the fold follows the zoom", async () => {
  const { pane } = await shownGraph()
  const legend = () =>
    renderToStaticMarkup(
      createElement(LegendPanel, {
        model: pane,
        sections: drawnLegendSections(pane),
      }),
    )
  expect(pane.foldFollowsZoom).toBe(true)
  expect(legend()).toMatch(
    /variants? under 600 bp are hidden at this zoom\. Zoom in to draw them/,
  )
  pane.setTubeMapFold(5000)
  await wait(SETTLE_MS)
  expect(pane.foldFollowsZoom).toBe(false)
  expect(legend()).toMatch(/variants? under [^"]+ are hidden"/)
  expect(legend()).not.toContain('Zoom in to draw them')
  expect(legend()).not.toContain('at this zoom')
})

test('over a whole sequence drawn from the coarse tier a key asked for in a column goes in the corner, so the drawing spans the pane as the ruler does; zoomed in it is a column again, and a stated overlay stays one', async () => {
  const shown = async (display = {}) => {
    const { view } = createEnvironment({
      contig: 60_000_000,
      coarseTips: 'whole',
      display,
    })
    view.zoomTo(60_000_000 / WIDTH_PX)
    view.scrollTo(0)
    view.showTrack('graph')
    const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
    pane.startRenderingBackend(fakeRenderer())
    await wait(SETTLE_MS)
    pane.setLegendSize({ width: 120, height: 40 })
    await wait(0)
    return { view, pane }
  }
  const { view, pane } = await shown({ legend: { placement: 'column' } })
  expect(pane.cutTier).toBe('coarse')
  expect(pane.legendPlacement).toBe('corner')
  expect(pane.drawingWidth).toBe(pane.paneWidth)
  view.zoomTo(30_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('coarse')
  expect(pane.legendPlacement).toBe('column')
  expect(pane.drawingWidth).toBe(pane.paneWidth - 120 - 2 * LEGEND_INSET_PX)
  const overlay = await shown({ legend: { placement: 'overlay' } })
  expect(overlay.pane.legendPlacement).toBe('overlay')
})
