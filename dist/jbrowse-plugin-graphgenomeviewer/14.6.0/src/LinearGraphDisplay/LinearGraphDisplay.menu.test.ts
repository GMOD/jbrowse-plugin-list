import {
  FOLD_PX,
  THREAD_FOLD_MIN_BP,
  foldedCut,
} from '@jbrowse/bandage-core/foldedCut'
import { REFERENCE_STRIP_PX } from '@jbrowse/bandage-core/referenceStrip'
import { nodeInk } from '@jbrowse/bandage-core/renderer/graphPaint'
import { LAUNCH_LABEL } from '@jbrowse/core/ui'
import { getType, onAction } from '@jbrowse/mobx-state-tree'
import RocketLaunchIcon from '@mui/icons-material/RocketLaunch'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import GraphCanvas from '../GraphGenomeView/components/GraphCanvas'
import LayoutSwitch from '../GraphGenomeView/components/LayoutSwitch'
import { legendSections } from '../GraphGenomeView/legendSections'
import { paneBase } from '../GraphGenomeView/pane/paneBase'
import graphGenomeViewModel from '../GraphGenomeView/viewModel'
import { pushLaunchItem } from '../launchFromGraph/pushLaunchItem'
import {
  ASM,
  CONTIG,
  REF,
  SETTLE_MS,
  WIDTH_PX,
  drawnEngines,
  forceGraph,
  graphViewItem,
  menuLayout,
  offReference,
  shownGraph,
  shownWalks,
  switchEngines,
  switchLayout,
  told,
  wait,
} from './displayTestSupport'

import type { SubgraphRegion } from '../GetSubgraph'
import type { MenuItem } from '@jbrowse/core/ui'

test("the track's layout switch names its buttons as the menu names the force engines and the tube map, the one drawn pressed, a button the graph cannot draw disabled with the menu's words, and lists the menu's Layout list", async () => {
  const { pane } = await forceGraph()
  const menu = menuLayout(pane)
  render(createElement(LayoutSwitch, { model: pane }))
  expect(menu.label).toBe('Layout: Force-directed (stress)')
  expect(
    switchEngines().map(({ name }) =>
      name === 'Tube map' ? name : `Force-directed (${name})`,
    ),
  ).toEqual([
    ...menu.rows
      .map(row => row.label)
      .filter(label => label.startsWith('Force-directed')),
    'Tube map',
  ])
  expect(menu.rows.map(row => row.label)).toContain('Tube map')
  expect(drawnEngines()).toEqual(['stress'])
  const tubeMapButton = screen.getByRole('button', { name: 'Tube map' })
  expect(tubeMapButton).toHaveProperty('disabled', true)
  expect(tubeMapButton.title).toContain('Needs P or W lines')
  expect(screen.getByTitle('Every layout').textContent).toBe('more▾')
  const listed = switchLayout().map(told)
  expect(listed).toEqual(menu.rows.map(told))
  expect(listed.filter(row => row.checked).map(row => row.label)).toEqual([
    'Force-directed (stress)',
  ])
  expect(listed.find(row => row.label === 'Tube map')).toMatchObject({
    disabled: true,
    why: expect.stringContaining('Needs P or W lines'),
  })
})

test("a button or a row of the track's layout switch runs the action the menu's row runs, and the menu follows", async () => {
  const { pane } = await forceGraph()
  const ran: { name: string; args?: unknown[] }[] = []
  onAction(pane, ({ name, args }) => {
    ran.push({ name, args })
  })
  const pickInMenu = (label: string) => {
    menuLayout(pane)
      .rows.find(row => row.label === label)!
      .pick()
    return ran.splice(0)[0]
  }
  render(createElement(LayoutSwitch, { model: pane }))
  const pickEngine = (name: string) => {
    switchEngines()
      .find(engine => engine.name === name)!
      .pick()
    return ran.splice(0)[0]
  }
  const pickInList = (label: string) => {
    switchLayout()
      .find(row => row.label === label)!
      .pick()
    fireEvent.keyDown(screen.getByRole('menu'), { key: 'Escape' })
    return ran.splice(0)[0]
  }

  const stressByMenu = pickInMenu('Force-directed (stress)')
  const fmmmByMenu = pickInMenu('Force-directed (FMMM)')
  expect(pickEngine('stress')).toEqual(stressByMenu)
  expect(stressByMenu).toEqual({ name: 'switchForceEngine', args: ['stress'] })
  expect(pane.chosenLayoutEngine).toBe('stress')
  expect(menuLayout(pane).label).toBe('Layout: Force-directed (stress)')
  await waitFor(() => {
    expect(drawnEngines()).toEqual(['stress'])
  })
  expect(pickInList('Force-directed (FMMM)')).toEqual(fmmmByMenu)
  await waitFor(() => {
    expect(drawnEngines()).toEqual(['FMMM'])
  })

  expect(pickInList('Anchored')).toEqual({
    name: 'switchLayout',
    args: ['anchored'],
  })
  expect(menuLayout(pane).label).toBe('Layout: Anchored')
  await waitFor(() => {
    expect(drawnEngines()).toEqual([])
  })
  expect(screen.getByTitle('Every layout').textContent).toBe('Anchored▾')
})

test("the layout switch's Tube map button, on a graph with walks, runs the menu's Tube map row and shows pressed once drawn", async () => {
  const { pane } = await forceGraph({ paths: true })
  const ran: { name: string; args?: unknown[] }[] = []
  onAction(pane, ({ name, args }) => {
    ran.push({ name, args })
  })
  render(createElement(LayoutSwitch, { model: pane }))
  const tubeMap = switchEngines().find(button => button.name === 'Tube map')!
  expect(screen.getByRole('button', { name: 'Tube map' })).toHaveProperty(
    'disabled',
    false,
  )
  tubeMap.pick()
  expect(ran.splice(0)[0]).toEqual({ name: 'switchLayout', args: ['tubemap'] })
  expect(menuLayout(pane).label).toBe('Layout: Tube map')
  await waitFor(() => {
    expect(drawnEngines()).toEqual(['Tube map'])
  })
  expect(screen.getByTitle('Every layout').textContent).toBe('more▾')
})

test("the layout switch closes the track's key, and neither the graph genome view's pane nor the track's SVG export draws it", async () => {
  const { pane } = await forceGraph()
  const onTrack = renderToStaticMarkup(
    createElement(GraphCanvas, {
      model: pane,
      handle: { canvasRef: () => {}, canvas: null },
    }),
  )
  const at = onTrack.indexOf('data-testid="graph-layout-switch"')
  expect(onTrack.indexOf('-legend"')).toBeGreaterThan(-1)
  expect(at).toBeGreaterThan(onTrack.lastIndexOf('-legend"'))
  expect(
    renderToStaticMarkup(createElement(GraphCanvas, { model: pane })),
  ).not.toContain('graph-layout-switch')
  const exported = renderToStaticMarkup(await pane.renderSvg())
  expect(exported).toContain('data-testid="graph-svg-keys"')
  expect(exported).not.toContain('graph-layout-switch')
  expect(exported).not.toContain('aria-pressed')
})

test("the track menu's launch submenu carries an icon", async () => {
  const { display } = await shownGraph()
  const launch = display
    .trackMenuItems()
    .find(item => 'label' in item && item.label === LAUNCH_LABEL)
  expect(launch && 'icon' in launch && launch.icon).toBeTruthy()
})

test('a launch submenu a host made with no icon takes a rocket', () => {
  const items: MenuItem[] = [
    { label: LAUNCH_LABEL, type: 'subMenu', subMenu: [] },
  ]
  pushLaunchItem(items, { label: 'Open', onClick: () => {} })
  const [launch] = items
  expect(launch && 'icon' in launch && launch.icon).toBe(RocketLaunchIcon)
})

test("the track's launches leave out a linear view of the view it sits in", async () => {
  const { display } = await shownGraph()
  expect(display.launchableAssemblies.map(c => c.sample)).toContain(ASM)
  const launch = display
    .trackMenuItems()
    .find(item => 'label' in item && item.label === LAUNCH_LABEL) as
    | { subMenu: MenuItem[] }
    | undefined
  const labels = launch?.subMenu.map(item =>
    'label' in item ? String(item.label) : '',
  )
  expect(labels).toBeDefined()
  expect(labels!.some(label => label.startsWith('Linear genome view'))).toBe(
    false,
  )
})

test('the track menu opens the window on screen in a graph genome view that keeps the track settings, its pick of FMMM among them', async () => {
  const { view, display, addedViews } = await shownGraph()
  display.setLayoutMode('tubemapref')
  display.setLayoutEngine('fmmm')
  display.setSubgraphHops(2)
  display.setLayoutQuality(3)
  display.setBubbleSpread('compress')
  display.setLinearLayout(true)
  display.setMaxGraphNodes(50_000)
  const item = graphViewItem(display)!
  expect(item.disabled).toBe(false)

  item.onClick()
  expect(addedViews).toHaveLength(1)
  const [type, spec] = addedViews[0]!
  expect(type).toBe('GraphGenomeView')
  expect(spec).toMatchObject({
    loadedTrackId: 'graph',
    loadedRegion: { refName: REF, assemblyName: ASM },
    spec: {
      layout: {
        mode: 'tubemapref',
        engine: 'fmmm',
        quality: 3,
        spread: 'compress',
        linear: true,
      },
      data: {
        hops: 2,
        limits: { nodes: 50_000 },
      },
    },
    connectedViewId: view.id,
  })
  const { loadedRegion } = spec as { loadedRegion: SubgraphRegion }
  expect(loadedRegion.start).toBeCloseTo(1_000_000, -1)
  expect(loadedRegion.end).toBeCloseTo(1_060_000, -1)
  expect(display.cutRegion!.start).toBeLessThan(loadedRegion.start)
  expect(display.cutRegion!.end).toBeGreaterThan(loadedRegion.end)
  expect(() =>
    graphGenomeViewModel().create({
      type: 'GraphGenomeView',
      ...(spec as object),
    }),
  ).not.toThrow()
})

test("a track's tube map arrows switch off in its config and its menu says so", async () => {
  const { display } = await shownGraph()
  expect(display.tubeArrows).toBe(true)
  display.setTubeArrows(false)
  expect(display.tubeArrows).toBe(false)
  expect(display.hostSpec.tubes?.arrows).toEqual({ show: false })
  display.setTubeArrows(true)
  expect(display.tubeArrows).toBe(true)
  expect(display.hostSpec.tubes?.arrows?.show).not.toBe(false)
})

test('the graph genome view a track opens takes every pane setting but its id and where its viewport sits', async () => {
  const { display } = await shownGraph()
  display.setTubeMapFold(50)
  display.setTubeRoutes({ stat: 'route' })
  display.setTubeMapColorBy('sample')
  display.setRepeatTrackId('repeats')
  display.setRepeatKey('chr1:1-10')
  const spec = display.graphViewSpec!
  expect(spec.spec).toMatchObject({
    transform: [{ type: 'fold', threshold: 50 }],
    tubes: { stat: 'route', encoding: { color: { field: 'sample' } } },
    repeats: { data: { track: 'repeats' }, key: 'chr1:1-10' },
  })
  const own = ['id', 'scale', 'translateX', 'translateY']
  expect(Object.keys(spec)).toEqual(
    expect.arrayContaining(
      Object.keys(paneBase.properties).filter(key => !own.includes(key)),
    ),
  )
  for (const key of own) {
    expect(spec).not.toHaveProperty(key)
  }
})

test('after a cut refused over its node limit, the graph genome view launch is disabled', async () => {
  const env = await shownWalks(60_000)
  const { view, display } = env
  expect(graphViewItem(display)!.disabled).toBe(false)
  env.setDenseAbove(500_000)
  view.zoomTo(1_000_000 / WIDTH_PX)
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  expect(display.hasGraph).toBe(true)
  expect(graphViewItem(display)).toMatchObject({
    disabled: true,
    disabledHelpText: 'Zoom in until the track cuts a graph',
  })
})

test('with two linear views on its assembly, a node shows and highlights in the one hosting the track', async () => {
  const { session, view, display, addedViews } = await shownGraph()
  const other = session.setOther(
    getType(view).create({
      type: 'LinearGenomeView',
      tracks: [],
    }) as typeof view,
  )
  other.setWidth(WIDTH_PX)
  other.setDisplayedRegions([
    { refName: REF, start: 0, end: CONTIG, assemblyName: ASM },
  ])
  expect(session.views).toHaveLength(2)
  expect(display.pairedViewId).toBe(view.id)
  expect(display.canHighlightInLinearView).toBe(true)
  display.showInLinearView({
    location: {
      sample: ASM,
      haplotype: undefined,
      refName: REF,
      start: 1_010_000,
      end: 1_011_000,
    },
    assembly: ASM,
  })
  expect(addedViews).toHaveLength(0)
})

test('zoomed out to the coarse tier, the graph genome view launch is disabled', async () => {
  const { view, display, addedViews } = await shownGraph()
  view.zoomTo(3_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(display.cutTier).toBe('coarse')

  const item = graphViewItem(display)!
  expect(item.disabled).toBe(true)
  item.onClick()
  expect(addedViews).toHaveLength(0)
})

// `pangenome_cactus/graph_bubble` filters its gene lane to `type == 'gene'`
// and still drew the IS1 element's chip over the graph, beside ANONYMOUS
test("the gene chips name what the gene lane draws, and never the molecule's source record", async () => {
  const { view, pane } = await shownGraph({
    geneLaneFilter: ["jexl:feature.type=='gene'"],
  })
  const names = () => pane.geneFeatures?.map(g => g.name)
  await wait(0)
  expect(names()).toEqual(['IS1', 'insB5'])
  view.showTrack('K12_genes')
  expect(names()).toEqual(['insB5'])
  view.hideTrack('K12_genes')
  expect(names()).toEqual(['IS1', 'insB5'])
})

// what the lane's own "Only genes" writes, a field no file has, which the
// lane works out of each feature's type, beside each way a jexl filter reads
// a feature
const NOT_IS1 = "jexl:get(feature,'name')!='IS1'"
test.each<[(string | { field: string; equal: boolean })[], string[]]>([
  [[{ field: 'geneLike', equal: true }], ['insB5']],
  [[{ field: 'geneLike', equal: false }], ['IS1']],
  [["jexl:get(feature,'type')=='gene'"], ['insB5']],
  [["jexl:feature.type=='gene'"], ['insB5']],
  [[NOT_IS1, { field: 'geneLike', equal: true }], ['insB5']],
  [[NOT_IS1, { field: 'geneLike', equal: false }], []],
])(
  'a gene lane filtered by %j leaves %j on the graph',
  async (geneLaneFilter, left) => {
    const { view, pane } = await shownGraph({ geneLaneFilter })
    await wait(0)
    view.showTrack('K12_genes')
    expect(pane.geneFeatures?.map(g => g.name)).toEqual(left)
    expect(pane.notices).toEqual([])
  },
)

test.each(['jexl:nofunc(feature)', 'jexl:((('])(
  'a gene lane whose filter %s does not run leaves every gene on the graph and says so',
  async filter => {
    const { view, pane } = await shownGraph({ geneLaneFilter: [filter] })
    await wait(0)
    expect(pane.notices).toEqual([])
    view.showTrack('K12_genes')
    expect(pane.geneFeatures?.map(g => g.name)).toEqual(['IS1', 'insB5'])
    expect(pane.notices).toEqual([
      expect.stringMatching(
        /^The filter of .+ does not run, so it leaves out no gene/,
      ),
    ])
    expect(
      renderToStaticMarkup((await pane.renderSvg()) as React.ReactElement),
    ).toContain('data-testid="graph-pane-svg"')
  },
)

test("the linear view's SVG export draws the graph through the screen's transform", async () => {
  const { pane } = await shownGraph()
  pane.setShown(['genes'], false)
  const markup = renderToStaticMarkup(
    (await pane.renderSvg()) as React.ReactElement,
  )
  expect(markup).toContain('data-testid="graph-pane-svg"')
  expect(markup).toMatch(/<path d="M/)
  pane.setShown(['strip'], false)
  await pane.switchLayout('tubemapref')
  await wait(SETTLE_MS)
  expect(
    renderToStaticMarkup((await pane.renderSvg()) as React.ReactElement),
  ).toContain('data-testid="graph-pane-svg"')
})

test("the linear view's SVG export cuts a drawing placed by its window at the key's column and draws the rule there, as the screen does", async () => {
  for (const frame of ['view', 'cut']) {
    const { pane } = await forceGraph({
      display: { frame, legend: { placement: 'column' } },
    })
    pane.setLegendSize({ width: 120, height: 40 })
    const markup = renderToStaticMarkup(
      (await pane.renderSvg()) as React.ReactElement,
    )
    const id = `graph-${pane.id}-drawing-clip`
    expect(markup).toContain(
      `<clipPath id="${id}"><rect width="${pane.drawingWidth}" height="${pane.canvasHeight - REFERENCE_STRIP_PX}" y="${REFERENCE_STRIP_PX}"`,
    )
    expect(markup).toContain(`clip-path="url(#${id})"`)
    expect(markup).toContain(
      `data-testid="graph-key-rule" x1="${pane.drawingWidth + 0.5}"`,
    )
  }
})

test('the SVG export greys what lies outside an open bubble, as the screen does', async () => {
  const { pane } = await shownGraph({ windowStart: 1_015_000, windowBp: 9000 })
  const exported = async () =>
    renderToStaticMarkup((await pane.renderSvg()) as React.ReactElement)
  const grey = 'stroke="rgb(160,160,160)"'
  expect(await exported()).not.toContain(grey)
  pane.toggleBubble(pane.bubbles[0]!)
  expect(await exported()).toContain(grey)
})

test('variants under ten pixels of the zoom fold into the reference with no key line, and zooming in shows them', async () => {
  const { view, pane, cuts } = await shownGraph()
  // 60 bp per pixel folds the synthetic graph's 100 bp alleles
  expect(offReference(pane)).toEqual([])
  expect(pane.foldedBelowBp).toBe(600)
  expect(pane.foldNote).toBeUndefined()
  // inside the cut's margins, but the fold it asks for is a hundredth
  view.zoomTo(600 / WIDTH_PX)
  view.scrollTo(1_030_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  expect(offReference(pane).length).toBeGreaterThan(0)
  expect(pane.foldedBelowBp).toBe(6)
})

test('a folded drawing is clipped to the region it was cut for', async () => {
  const { pane, cuts } = await shownGraph({ windowStart: 1_003_000 })
  const { start, end } = cuts.at(-1)!.region
  const backbone = pane.graph!.nodes.filter(n => n.stable?.rank === 0)
  expect(backbone.length).toBeGreaterThan(0)
  for (const node of backbone) {
    expect(node.stable!.start).toBeGreaterThanOrEqual(start)
    expect(node.stable!.start + node.length).toBeLessThanOrEqual(end)
  }
})

test('a graph with walks folds to threads at a zoom that folds one, and no key line says what it folded', async () => {
  const { pane } = await shownGraph({ paths: true })
  expect(offReference(pane)).toHaveLength(0)
  expect(pane.graph!.threadFold).toMatchObject({ haplotypes: 2, walks: 2 })
  expect(pane.graph!.paths!.map(p => p.count)).toEqual([1, 1])
  expect(pane.foldNote).toBeUndefined()
  expect(
    pane.graphKey.flatMap(s => s.entries.map(e => e.text)),
  ).not.toContainEqual(expect.stringMatching(/not drawn/))
  expect(pane.foldRefusal).toBeUndefined()
})

test("a fold to threads keeps the cut's walks in the pickers, and a layout that draws each walk cuts again unfolded until one that draws nodes cuts again folded, a pick made between lighting its thread", async () => {
  const { pane, cuts } = await shownGraph({ paths: 'twins' })
  expect(pane.graph!.paths!.map(p => [p.name, p.count])).toEqual([
    [REF, 1],
    ['HG1', 2],
  ])
  expect(pane.walkChoices.map(c => c.name)).toEqual([REF, 'HG1', 'HG2'])
  expect(pane.anchorPaths.map(p => p.name)).toEqual([REF, 'HG1', 'HG2'])
  expect(pane.pathCount).toBe(3)
  await pane.switchLayout('tubemap')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  expect(pane.graph!.threadFold).toBeUndefined()
  expect(pane.graph!.paths).toHaveLength(3)
  expect(pane.unfoldedGraph).toBeUndefined()
  pane.liftWalks(['HG2'])
  await pane.switchLayout('anchored')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(3)
  expect(pane.graph!.threadFold).toMatchObject({ haplotypes: 3, walks: 3 })
  expect(pane.pathCount).toBe(3)
  expect(pane.walkLayers.map(l => l.walk)).toEqual(['HG2'])
  expect(pane.walkLift!.walks.map(w => [w.name, w.count])).toEqual([['HG1', 2]])
})

test('split by walk, two picks on one thread of a fold each have a panel that lights that thread', async () => {
  const { display } = await shownGraph({ paths: 'twins' })
  display.liftWalks(['HG1', 'HG2'])
  display.setFacet('walk')
  expect(display.graph!.threadFold).toBeDefined()
  expect(
    display.facetPanels!.map(panel =>
      panel.walks.map(w => [w.name, w.count, w.picked]),
    ),
  ).toEqual([[['HG1', 2, ['HG1']]], [['HG1', 2, ['HG2']]]])
})

test('a reference picked on a folded graph folds the cut again on it, its walks still in the pickers, and one that revisits a node unfolds it with the reason', async () => {
  const { pane } = await shownGraph({ paths: 'repathable' })
  expect(pane.referenceChoosable).toBe(true)
  pane.setReferencePath('HG1')
  await wait(SETTLE_MS)
  expect(pane.graph!.referencePath).toBe('HG1')
  expect(pane.graph!.threadFold).toMatchObject({ haplotypes: 2, walks: 2 })
  expect(pane.unfoldedGraph!.referencePath).toBe('HG1')
  expect(pane.walkChoices.map(c => c.name)).toEqual([REF, 'HG1'])
  pane.setReferencePath(REF)
  await wait(SETTLE_MS)
  expect(pane.graph!.threadFold).toBeUndefined()
  expect(pane.foldRefusal).toMatch(/passes 1 nodes of the graph/)
})

test('a reference that passes no node twice folds a graph whose first reference did, and its refusal goes with it', async () => {
  const { pane } = await shownGraph({ paths: 'repathable' })
  expect(pane.graph!.threadFold).toBeUndefined()
  expect(pane.foldRefusal).toBeDefined()
  expect(pane.walksStayWhole(pane.cutFoldBp!)).toBe(true)
  pane.setReferencePath('HG1')
  await wait(SETTLE_MS)
  expect(pane.graph!.threadFold).toBeDefined()
  expect(pane.foldRefusal).toBeUndefined()
  expect(pane.walksStayWhole(pane.cutFoldBp!)).toBe(false)
})

test('a walk with no steps here is left out of the picker of a folded graph, and the fold note counts it', async () => {
  const { pane } = await shownGraph({ paths: 'twins' })
  const cut = pane.unfoldedGraph!
  pane.showFold(
    foldedCut(
      { ...cut, paths: [...cut.paths!, { name: 'HG3', nodeIds: [] }] },
      pane.cutFoldBelowBp,
    ),
  )
  expect(pane.foldNote).toBe('1 walk with no steps here not drawn')
  expect(pane.walkChoices.map(c => c.name)).toEqual([REF, 'HG1', 'HG2'])
})

test("hovering a lane row for a walk a thread holds, not the thread's first, lights that thread", async () => {
  const { session, pane } = await shownGraph({ paths: 'twins' })
  session.setHovered({
    hoverPosition: { refName: REF, coord: 1_030_000, assemblyName: ASM },
    hoverFeature: { name: 'HG2' },
  })
  expect(pane.hoveredRowWalks).toEqual(['HG2'])
  expect(pane.walkLift!.walks.map(w => w.name)).toEqual(['HG1'])
})

test("a never-folded graph's nodes are hit as wide as the lanes of the walks picked are drawn", async () => {
  const { pane } = await forceGraph({
    paths: 'twins',
    windowBp: (WIDTH_PX * (THREAD_FOLD_MIN_BP - 10)) / FOLD_PX,
    display: { nodes: { encoding: { strokeWidth: { value: 6 } } } },
  })
  pane.liftWalks([REF, 'HG1', 'HG2'])
  const id = pane.graph!.nodes[0]!.id
  const inkWith = (lanes: number) =>
    nodeInk(
      pane.drawnGraph!,
      pane.nodeById,
      pane.resolvedSpec!,
      lanes,
      pane.drawnFold?.through,
    ).halfWidthPx(id)
  expect(pane.graph!.threadFold).toBeUndefined()
  expect(pane.walkLift!.walks).toHaveLength(3)
  expect(inkWith(3)).toBeGreaterThan(inkWith(0))
  expect(pane.nodeInk!.halfWidthPx(id)).toBeCloseTo(inkWith(3))
  pane.liftWalks([])
  expect(pane.nodeInk!.halfWidthPx(id)).toBe(inkWith(0))
})

test('a graph with walks that graph-fold refuses is drawn whole, with no key line for the refusal', async () => {
  const { pane } = await shownGraph({ paths: 'unfoldable' })
  expect(offReference(pane).length).toBeGreaterThan(0)
  expect(pane.graph!.threadFold).toBeUndefined()
  expect(pane.foldNote).toBeUndefined()
  expect(pane.foldRefusal).toBeDefined()
  expect(
    legendSections(pane).flatMap(s => s.rows.map(r => r.label)),
  ).not.toContainEqual(expect.stringMatching(/not folded/))
})

test('a graph with walks is drawn whole under the size walks fold from', async () => {
  const { pane } = await forceGraph({
    paths: true,
    windowBp: (WIDTH_PX * (THREAD_FOLD_MIN_BP - 10)) / FOLD_PX,
  })
  expect(pane.cutFoldBp).toBeGreaterThan(0)
  expect(pane.cutFoldBp).toBeLessThan(THREAD_FOLD_MIN_BP)
  expect(pane.graph!.paths).toHaveLength(2)
  expect(pane.graph!.threadFold).toBeUndefined()
  expect(pane.foldNote).toBeUndefined()
  expect(pane.foldRefusal).toBeUndefined()
})
