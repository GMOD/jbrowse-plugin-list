import { UNIFORM_COLOR } from '@jbrowse/bandage-core/grammar/scale'
import { LAYOUT_ENGINE_VALUES } from '@jbrowse/bandage-core/layoutEngines'
import { LAYOUT_MODE_VALUES } from '@jbrowse/bandage-core/layoutModes'
import { PLAIN_SITE, STEPPED_SITE } from '@jbrowse/bandage-core/siteEncoding'
import {
  getConf,
  getSlotDefinition,
  setConf,
  slotChoices,
} from '@jbrowse/core/configuration'

import { HOVER_HIGHLIGHT_VALUES } from '../GraphGenomeView/hoverHighlight'
import { BANDS, SITE_OPENINGS } from '../sitesDrawn'
import { configSchemaFactory } from './configSchema'
import {
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  haplotypesMenu,
  linksAsked,
  linksMenu,
  sentPanSN,
  shownGraph,
  shownWalkIndexed,
  shownWalks,
  wait,
  walkIndexedDisplay,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

const STEPPED_FOLD = { ...STEPPED_SITE, lightness: PLAIN_SITE.lightness }

test.each([
  ['force', false],
  ['anchored', true],
])(
  'a %s drawing reports whether its x is genomic to the linear view',
  async (layoutMode, genomic) => {
    const { view } = createEnvironment()
    view.zoomTo(60_000 / WIDTH_PX)
    view.scrollTo(1_000_000 / view.bpPerPx)
    view.showTrack(
      'graph',
      {},
      { type: 'LinearGraphDisplay', layout: { mode: layoutMode } },
    )
    const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
    display.startRenderingBackend(fakeRenderer())
    await wait(SETTLE_MS)
    expect(display.drawsGenomicCoordinates).toBe(genomic)
  },
)

test('a launch that states one choice takes the rest from the config', async () => {
  const { view, cuts } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      nodes: { encoding: { color: { value: UNIFORM_COLOR } } },
    },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(display.chosenNodeColor).toBe('uniform')
  expect(display.chosenLayoutMode).toBe('anchored')
  expect(display.hostPlacesX).toBe(true)
})

test.each([
  [{ layout: { mode: 'sideways' } }, '/layout/mode', 'sideways'],
  [{ layout: { mode: 'auto' } }, '/layout/mode', 'auto'],
  [{ layout: { engine: 'neato' } }, '/layout/engine', 'neato'],
  [{ hover: 'glow' }, '/hover', 'glow'],
])(
  'a track config naming a value this build lacks, %j, is refused naming it',
  (stated, path, value) => {
    expect(() =>
      configSchemaFactory().create({
        type: 'LinearGraphDisplay',
        displayId: 'from-another-build',
        ...stated,
      }),
    ).toThrow(`at path "${path}" value \`"${value}"\``)
  },
)

test('the config editor still offers every layout mode, engine and hover this build has', () => {
  const config = configSchemaFactory().create({
    type: 'LinearGraphDisplay',
    displayId: 'offers',
  })
  expect([
    slotChoices(getSlotDefinition(config.layout, 'mode')),
    slotChoices(getSlotDefinition(config.layout, 'engine')),
    slotChoices(getSlotDefinition(config, 'hover')),
  ]).toEqual([LAYOUT_MODE_VALUES, LAYOUT_ENGINE_VALUES, HOVER_HIGHLIGHT_VALUES])
})

test('each grammar setter writes the track config, highlighted walks too, and the pane reads it back', async () => {
  const { display } = await shownGraph()
  display.setLayoutMode('ordered')
  display.setLayoutEngine('fmmm')
  display.setNodeColor('depth')
  display.setNodeWidth('uniform')
  display.setLinkWidth('walks')
  display.setShown(['bubbles'], true)
  display.setFacet('walk')
  display.setWalkRowSamples(['HG1'])
  display.setWalkRowOrder('shared')
  display.setHover('off')
  display.setLinks('between')
  display.liftWalks(['HG1#1', 'HG2#1'])
  display.setWalkColor('HG2#1', { scheme: 'red' })
  display.toggleWalk('HG1#1')
  expect([
    getConf(display, ['layout', 'mode']),
    getConf(display, ['layout', 'engine']),
    getConf(display, ['nodes', 'encoding', 'color', 'field']),
    getConf(display, ['nodes', 'encoding', 'strokeWidth', 'value']),
    getConf(display, ['links', 'encoding', 'strokeWidth', 'field']),
    getConf(display, ['bubbles', 'show']),
    getConf(display, ['rows', 'kept']),
    getConf(display, ['rows', 'sort']),
    getConf(display, 'hover'),
    getConf(display, ['data', 'links']),
    getConf(display, 'walks'),
  ]).toEqual([
    'ordered',
    'fmmm',
    'depth',
    6,
    'depth',
    true,
    ['HG1'],
    'shared',
    'off',
    'between',
    [{ name: 'HG2#1', encoding: { color: { scale: { scheme: 'red' } } } }],
  ])
  expect(getConf(display, ['facet', 'field'])).toBe('walk')
  expect([
    display.chosenLayoutMode,
    display.chosenLayoutEngine,
    display.chosenNodeColor,
    display.chosenNodeWidth,
    display.chosenLinkWidth,
    display.showBubbles,
    display.facetSetting.field,
    display.walkRowSamples,
    display.chosenHover,
    display.chosenLinks,
    display.walkLayers,
  ]).toEqual([
    'ordered',
    'fmmm',
    'depth',
    'uniform',
    'walks',
    true,
    'walk',
    ['HG1'],
    'off',
    'between',
    [{ walk: 'HG2#1', color: { scheme: 'red' } }],
  ])
})

// Reset track settings, undo and the config editor write the slot without
// the menu, and the drawing still follows; the menu itself recuts once
test('a layout written to the config is drawn, and the menu recuts once', async () => {
  const { display, cuts } = await shownGraph()
  const before = cuts.length
  await display.switchLayout('walkrows')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(before + 1)
  setConf(display, ['layout', 'mode'], 'anchored')
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(before + 2)
  expect(display.hostPlacesX).toBe(true)
})

// A session spec's track entry writes keys besides the config's slots into the
// display's snapshot, as jb2hubs' gene page writes the gene asked for
test('genes a launch keeps named land on the display, and the graph view it opens keeps them', async () => {
  const { view, errors } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph',
    {},
    { type: 'LinearGraphDisplay', keptGeneNames: ['ACTB'] },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.keptGeneNames).toEqual(['ACTB'])
  expect(display.highlighted.genes).toEqual(['ACTB'])
  expect(errors.filter(e => e.includes('keptGeneNames'))).toEqual([])
  expect(display.graphViewSpec?.keptGeneNames).toEqual(['ACTB'])
})

test('leaders a launch pins land on the display, and the graph view it opens keeps them', async () => {
  const { view, errors } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  const pins = [
    { refName: 'chr1', start: 1_000_100, end: 1_000_153, label: 'DEL 53 bp' },
  ]
  view.showTrack(
    'graph',
    {},
    { type: 'LinearGraphDisplay', pinnedLeaders: pins },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.pinnedLeaders).toEqual(pins)
  expect(errors.filter(e => e.includes('pinnedLeaders'))).toEqual([])
  expect(display.graphViewSpec?.pinnedLeaders).toEqual(pins)
})

test('the graph view a track opens takes its hover too', async () => {
  const { display } = await shownGraph()
  display.setHover('everything')
  expect(display.graphViewSpec?.spec.hover).toBe('everything')
})

test('the graph view a track opens highlights the walks the track does', async () => {
  const { display } = await shownGraph()
  display.liftWalks(['HG1#1'])
  expect(display.graphViewSpec?.spec.walks).toEqual([{ name: 'HG1#1' }])
})

test('closing a drawn track reads nothing of the dead display', async () => {
  const { view } = await shownGraph()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  view.hideTrack('graph')
  await wait(SETTLE_MS)
  expect(warn.mock.calls.map(c => String(c[0])).join('\n')).not.toMatch(
    /findParentThat|no longer part of a state tree/,
  )
})

test('a track whose config names no layout opens force-directed, drawn by stress', async () => {
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph-bare', {}, { type: 'LinearGraphDisplay' })
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.chosenLayoutMode).toBe('force')
  expect(display.chosenLayoutEngine).toBe('stress')
  expect(display.usesLayoutEngine).toBe(true)
})

test('the graph view a track whose config names no engine launches keeps FMMM, where the track draws stress (ADR-048)', async () => {
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph-bare', {}, { type: 'LinearGraphDisplay' })
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.chosenLayoutEngine).toBe('stress')
  expect(display.graphViewSpec?.spec.layout?.mode).toBe('force')
  expect(display.graphViewSpec?.spec.layout?.engine).toBeUndefined()
})

test('a config that picks FMMM opens with it, and the graph view it launches keeps it', async () => {
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack(
    'graph-bare',
    {},
    { type: 'LinearGraphDisplay', layout: { engine: 'fmmm' } },
  )
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.chosenLayoutEngine).toBe('fmmm')
  expect(display.graphViewSpec?.spec.layout?.engine).toBe('fmmm')
})

test("a track naming its reference by an alias of the view's assembly cuts the window", async () => {
  const { view, cuts } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph-on-alias')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(display.error).toBeUndefined()
  expect(cuts).toHaveLength(1)
})

test('a GBZ track cuts for the lanes it names', async () => {
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walks')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  expect(display.type).toBe('LinearGraphDisplay')
  expect(display.cutHaplotypes).toEqual(['HG1.1', 'HG2.1'])
})

test("a GBZ track's Haplotypes menu cuts for every haplotype, the track's lanes, or a list", () => {
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walks')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  const menu = () => haplotypesMenu(display)
  const checked = () => menu().find(item => item.checked)?.label
  expect(menu().map(item => item.label)).toEqual([
    'Load',
    'Every haplotype in the graph',
    "The track's 2 assemblies",
    'Chosen in Graph settings...',
  ])
  expect(checked()).toBe("The track's 2 assemblies")
  menu()[1]!.onClick()
  expect(display.cutHaplotypes).toEqual([])
  expect(checked()).toBe('Every haplotype in the graph')
  display.setSubgraphHaplotypes(['HG1.1'])
  expect(checked()).toBe('Chosen in Graph settings...')
  menu()[2]!.onClick()
  expect(display.cutHaplotypes).toEqual(['HG1.1', 'HG2.1'])
})

test("a walk-indexed track's cut maps a lane assembly to its PanSN alias", () => {
  const { display } = walkIndexedDisplay()
  expect(display.sourceAdapter?.assemblyNameToPanSN).toEqual({
    'HG1.1': 'HG1#1',
    'HG2.1': 'HG2#1',
  })
})

test("a walk-indexed track cuts for its config's default haplotypes", async () => {
  const { display, menu } = walkIndexedDisplay()
  expect(display.cutHaplotypes).toEqual(['HG1', 'HG2#1'])
  await wait(0)
  expect(display.haplotypeNames).toEqual(['HG1#1', 'HG1#2', 'HG2#1'])
  expect(menu().map(item => item.label)).toEqual([
    'Load',
    'Every haplotype in the graph (3)',
    "The track's default haplotypes",
    'Chosen in Graph settings...',
  ])
  expect(menu().find(item => item.checked)?.label).toBe(
    "The track's default haplotypes",
  )
  menu()[1]!.onClick()
  expect(display.cutHaplotypes).toEqual([])
  menu()[2]!.onClick()
  expect(display.cutHaplotypes).toEqual(['HG1', 'HG2#1'])
})

test("a walk-indexed track's cut and the graph view it opens carry the default set", async () => {
  const { display, rpcCall } = walkIndexedDisplay()
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  const cut = rpcCall.mock.calls.find(([, method]) => method === 'GetSubgraph')
  expect(
    (cut?.[2] as { opts?: { haplotypes?: string[] } } | undefined)?.opts
      ?.haplotypes,
  ).toEqual(['HG1', 'HG2#1'])
  expect(display.graphViewSpec?.spec.data?.haplotypes).toEqual(['HG1', 'HG2#1'])
})

test('a walk-indexed track told nothing cuts for the links its haplotypes walk, and Links drawn offers both', async () => {
  const { display, rpcCall } = await shownWalkIndexed()
  expect(linksAsked(rpcCall)).toEqual(['walked'])
  expect(
    linksMenu(display)?.rows.map(({ label, checked }) => [label, checked]),
  ).toEqual([
    ['walked by the haplotypes shown', true],
    ['taken by any haplotype between the nodes shown', false],
  ])
})

test('picking the links any haplotype takes cuts the window again for them, and the graph view the track opens keeps the choice', async () => {
  const { display, rpcCall } = await shownWalkIndexed()
  const drawn = display.graph
  linksMenu(display)?.rows[1]?.pick()
  await wait(SETTLE_MS)
  expect(linksAsked(rpcCall)).toEqual(['walked', 'between'])
  expect(display.graph).not.toBe(drawn)
  expect(getConf(display, ['data', 'links'])).toBe('between')
  expect(linksMenu(display)?.rows.map(item => item.checked)).toEqual([
    false,
    true,
  ])
  expect(display.graphViewSpec?.spec.data?.links).toBe('between')
})

test("links written by the config editor cuts again, and going back shows the cut kept for the walked links, never the other's", async () => {
  const { display, rpcCall } = await shownWalkIndexed()
  const walked = display.graph
  setConf(display, ['data', 'links'], 'between')
  await wait(SETTLE_MS)
  expect(linksAsked(rpcCall)).toEqual(['walked', 'between'])
  expect(display.graph).not.toBe(walked)
  setConf(display, ['data', 'links'], 'walked')
  await wait(SETTLE_MS)
  expect(display.graph).toBe(walked)
  expect(linksAsked(rpcCall)).toEqual(['walked', 'between'])
})

test('walk rows cut with no links setting, and Links drawn is greyed out under them', async () => {
  const { display, rpcCall } = await shownWalkIndexed()
  display.setLinks('between')
  await wait(SETTLE_MS)
  await display.switchLayout('walkrows')
  await wait(SETTLE_MS)
  const last = rpcCall.mock.calls.findLast(([, m]) => m === 'GetSubgraph')
  expect(last?.[2].opts).toMatchObject({ walkRows: true })
  expect(last?.[2].opts).not.toHaveProperty('links')
  expect(linksMenu(display)?.disabled).toBe(true)
  const cuts = linksAsked(rpcCall).length
  display.setLinks('walked')
  await wait(SETTLE_MS)
  expect(linksAsked(rpcCall)).toHaveLength(cuts)
})

test.each([
  ['force', 'between'],
  ['ordered', 'between'],
  ['anchored', 'between'],
  ['samplerows', 'between'],
  ['walkrows', undefined],
  ['tubemap', undefined],
  ['tubemapref', undefined],
] as const)(
  'told between, a cut under %s carries links %s: only a layout that draws links asks for them',
  (layoutMode, links) => {
    const { display } = walkIndexedDisplay()
    display.setLinks('between')
    display.setLayoutMode(layoutMode)
    expect(display.cutOptions.links).toBe(links)
    expect(linksMenu(display)?.disabled).toBe(links === undefined)
  },
)

test('a track stating no band draws the plain one, first in the menu; it states its band in sites.encoding and carries it in the cut key, a stepped band with the lightness it states none of, so a change of band folds the cut again, and not its length ticks, which fold nothing; the menu names a collapsed site one band', async () => {
  const { display } = await shownWalks(60_000, undefined, { paths: true })
  display.setNodeWidth('walks')
  expect(display.hostSpec.sites?.encoding).toBeUndefined()
  expect(display.cutOptions.site).toEqual(PLAIN_SITE)
  expect(display.chosenSiteWidth).toBe('haplotypes')
  expect(BANDS[0]?.value).toBe('haplotypes')
  display.setSiteWidth('reaching')
  expect(display.cutOptions.site).toEqual(STEPPED_FOLD)
  expect(display.chosenSiteWidth).toBe('reaching')
  display.setSiteWidth('haplotypes')
  expect(display.cutOptions.site).toEqual(PLAIN_SITE)
  expect(display.chosenSiteWidth).toBe('haplotypes')
  expect(display.hostSpec.sites?.encoding).toEqual(PLAIN_SITE)
  expect(SITE_OPENINGS.find(option => !option.value)?.label).toBe(
    'collapsed: one band per site',
  )
  const cut = display.cutOptions
  expect(display.siteTicks).toBe(false)
  display.setLengthTicks(true)
  expect(display.siteTicks).toBe(true)
  expect(display.hostSpec.sites).toEqual({
    encoding: PLAIN_SITE,
    ticks: { show: true },
  })
  expect(display.cutOptions).toEqual(cut)
  display.setSiteWidth('reaching')
  expect(display.chosenSite).toEqual(STEPPED_FOLD)
  expect(display.siteTicks).toBe(true)
})

test('the band menu shows the band drawn: plain where node width does not count haplotypes, though stepped is stated', async () => {
  const { display } = await shownWalks(60_000, undefined, { paths: true })
  display.setNodeWidth('walks')
  display.setSiteWidth('reaching')
  expect(display.chosenSiteWidth).toBe('reaching')
  display.setNodeWidth('uniform')
  expect(display.cutOptions.site).toEqual(STEPPED_FOLD)
  expect(display.chosenSiteWidth).toBe('haplotypes')
  display.setNodeWidth('walks')
  expect(display.chosenSiteWidth).toBe('reaching')
})

test('a track with no walk file offers no Links drawn', async () => {
  const { display } = await shownGraph()
  expect(linksMenu(display)).toBeUndefined()
})

test('a change of links forgets a refused cut, since the next cut reads other links', async () => {
  const { display } = await shownWalks(1_000_000, env => {
    env.setDenseAbove(1_500_000)
  })
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  display.setLinks('between')
  expect(display.dense).toBeUndefined()
})

test('haplotype names from a read since aborted are dropped', async () => {
  const { display } = walkIndexedDisplay()
  await wait(0)
  display.setHaplotypeNames(undefined)
  const stale = new AbortController()
  const read = display.fetchHaplotypeNames(display.sourceAdapter!, stale.signal)
  stale.abort()
  await read
  expect(display.haplotypeNames).toBeUndefined()
  await display.fetchHaplotypeNames(display.sourceAdapter!)
  expect(display.haplotypeNames).toEqual(['HG1#1', 'HG1#2', 'HG2#1'])
})

test('removing a walk-indexed track aborts its read of the haplotype names', () => {
  const { view, rpcCall } = walkIndexedDisplay()
  const read = rpcCall.mock.calls.find(
    ([, method]) => method === 'GetGraphHaplotypes',
  )
  const signal = read?.[2].signal
  expect(signal?.aborted).toBe(false)
  view.hideTrack('walk-indexed')
  expect(signal?.aborted).toBe(true)
})

test('a walk-indexed graph whose header names no haplotype counts none', async () => {
  const { display, menu } = walkIndexedDisplay(null)
  await wait(0)
  expect(display.haplotypeNames).toBeUndefined()
  expect(menu()[1]!.label).toBe('Every haplotype in the graph')
})

test("a GBZ track's cuts carry the PanSN names its lanes' assemblies alias, and an rGFA track's do not", async () => {
  const aliased = { 'HG1.1': 'HG1#1', 'HG2.1': 'HG2#1' }
  const cut = sentPanSN((await shownWalks(60_000)).rpcCall, 'GetSubgraph')
  expect(cut.length).toBeGreaterThan(0)
  expect(cut).toEqual(cut.map(() => aliased))
  const rgfa = sentPanSN((await shownGraph()).rpcCall, 'GetSubgraph')
  expect(rgfa).toEqual([undefined])
})

test('past the bp cap a GBZ track is too large to cut, as any graph track is, and zooming in cuts', async () => {
  const { view, display, cuts } = await shownWalks(6_000_000)
  expect(cuts).toHaveLength(0)
  expect(display.displayPhase).toBe('tooLarge')
  view.zoomTo(60_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
})

test('a cut over its node limit shows its zoom-in notice at that span and wider without cutting again, and zooming in cuts', async () => {
  const { view, display, cuts } = await shownWalks(1_000_000, env => {
    env.setDenseAbove(1_500_000)
  })
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  expect(cuts).toHaveLength(1)
  expect(display.dense!.end - display.dense!.start).toBe(1_000_000)
  expect(display.error).toMatchObject({ regionTooLarge: true })
  view.zoomTo(2_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(1)
  expect(display.error).toMatchObject({ regionTooLarge: true })
  view.zoomTo(400_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
  expect(display.error).toBeUndefined()
})

test('a cut no zoom fits is too large to show, and loading it anyway raises the byte budget to what it fetches, cutting once', async () => {
  const { view, display, cuts, rpcCall } = await shownWalks(60_000, env => {
    env.setUnzoomableBytes(45_600_000)
  })
  await vi.waitFor(() => {
    expect(display.displayPhase).toBe('tooLarge')
  })
  expect(display.regionTooLargeReason).toMatch(/even zoomed in/)
  expect(display.zoomCanReleaseGate).toBe(false)
  view.zoomTo(20_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(display.displayPhase).toBe('tooLarge')
  const refused = cuts.length
  display.forceLoad()
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(refused + 1)
  expect(display.forcedByteBudget).toBe(45_600_000)
  expect(display.displayPhase).not.toBe('tooLarge')
  const last = rpcCall.mock.calls.findLast(([, m]) => m === 'GetSubgraph')
  expect(last?.[2].opts?.forcedByteBudget).toBe(45_600_000)
})

test('a refused cut stands only near where it was refused: far along the contig the same zoom cuts again', async () => {
  const env = await shownWalks(1_000_000, e => {
    e.setDenseAbove(1_500_000)
  })
  const { view, display, cuts } = env
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  env.setDenseAbove(Infinity)
  view.scrollTo(7_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
})

test('a cut refused while the window moved stands for the moved window too, and is not tried again', async () => {
  const env = createEnvironment()
  env.setDenseAbove(500_000)
  const answers = env.holdCuts()
  const { view } = env
  view.zoomTo(1_000_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walks')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  view.horizontalScroll(20)
  await wait(SETTLE_MS)
  expect(env.cuts).toHaveLength(1)
  answers.shift()!()
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  await wait(SETTLE_MS)
  expect(env.cuts).toHaveLength(1)
  expect(display.error).toMatchObject({ regionTooLarge: true })
})

test('an outrun cut that lands after the newer one was refused leaves the refused window as it was', async () => {
  const env = createEnvironment()
  env.setDenseAbove(1_000_000)
  const answers = env.holdCuts()
  const { view } = env
  view.zoomTo(100_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walks')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  view.zoomTo(1_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(env.cuts).toHaveLength(2)
  answers[1]!()
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  answers[0]!()
  await wait(0)
  expect(display.dense!.end - display.dense!.start).toBe(1_000_000)
})

test('editing the haplotypes forgets a refused cut, since the next cut is for other walks', async () => {
  const { display } = await shownWalks(1_000_000, env => {
    env.setDenseAbove(1_500_000)
  })
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  display.setSubgraphHaplotypes(['HG1.1'])
  expect(display.dense).toBeUndefined()
})

test('after a refused cut, a haplotype choice from the menu cuts the window again', async () => {
  const env = await shownWalks(1_000_000, e => {
    e.setDenseAbove(1_500_000)
  })
  const { display, cuts } = env
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  env.setDenseAbove(Infinity)
  haplotypesMenu(display)
    .find(item => item.label === 'Every haplotype in the graph')!
    .onClick()
  expect(cuts).toHaveLength(2)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
  expect(display.error).toBeUndefined()
})

test('after a refused cut, a context change cuts the window again', async () => {
  const env = await shownWalks(1_000_000, e => {
    e.setDenseAbove(1_500_000)
  })
  const { display, cuts } = env
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  env.setDenseAbove(Infinity)
  display.setSubgraphHops(0)
  expect(cuts).toHaveLength(2)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
})

test('on a graph with walks, a context change whose cut is refused leaves the window to cut again, and zooming in cuts', async () => {
  const env = await shownWalks(400_000, undefined, { paths: true })
  const { view, display, cuts } = env
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
  env.setDenseAbove(500_000)
  display.setSubgraphHops(0)
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  expect(display.cutRegion).toBeUndefined()
  expect(display.error).toMatchObject({ regionTooLarge: true })
  const refused = cuts.length
  view.zoomTo(50_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(cuts.length).toBeGreaterThan(refused)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
    expect(display.error).toBeUndefined()
  })
})

test('an rGFA track past the cap is too large, with no notice of a refused cut', async () => {
  const { pane, view } = await shownGraph({ tiered: false })
  view.zoomTo((pane.maxRegionBp * 2) / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(pane.displayPhase).toBe('tooLarge')
  expect(pane.dense).toBeUndefined()
})

test('the track menu offers the layouts, colours and the settings dialog', async () => {
  const { display } = await shownGraph()
  const labels = display
    .trackMenuItems()
    .map(item => ('label' in item ? item.label : ''))
  expect(labels).toEqual(
    expect.arrayContaining([
      'Layout: Anchored',
      'Color: Auto (Reference position)',
      'Show',
      'Graph settings...',
    ]),
  )
})

test.each(['anchored', 'force'])(
  'a %s drawing zoomed in from a refused window and back out shows the refusal again, over the narrower cut it drew',
  async mode => {
    const env = createEnvironment()
    env.setDenseAbove(500_000)
    const { view, cuts } = env
    view.zoomTo(1_000_000 / WIDTH_PX)
    view.scrollTo(1_000_000 / view.bpPerPx)
    view.showTrack(
      'walks',
      {},
      { type: 'LinearGraphDisplay', layout: { mode } },
    )
    const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
    display.startRenderingBackend(fakeRenderer())
    await wait(SETTLE_MS)
    await vi.waitFor(() => {
      expect(display.error).toMatchObject({ regionTooLarge: true })
    })
    view.zoomTo(60_000 / WIDTH_PX)
    await wait(SETTLE_MS)
    await vi.waitFor(() => {
      expect(display.layoutResult).toBeDefined()
    })
    expect(display.error).toBeUndefined()
    const asked = cuts.length

    view.zoomTo(1_000_000 / WIDTH_PX)
    await wait(SETTLE_MS)
    expect(cuts).toHaveLength(asked)
    expect(display.error).toMatchObject({ regionTooLarge: true })
    expect(display.displayPhase).toMatch(/error/i)

    view.zoomTo(60_000 / WIDTH_PX)
    await wait(SETTLE_MS)
    await vi.waitFor(() => {
      expect(display.error).toBeUndefined()
      expect(display.isLoading).toBe(false)
    })
  },
)

test('zooming back out to a refused window drops the narrower cut still loading, which does not clear the notice when it lands', async () => {
  const env = await shownWalks(1_000_000, e => {
    e.setDenseAbove(500_000)
  })
  const { view, display } = env
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  const refusal = display.error
  const answers = env.holdCuts()
  view.zoomTo(60_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(display.isLoading).toBe(true)
  view.zoomTo(1_000_000 / WIDTH_PX)
  await wait(SETTLE_MS)
  expect(display.isLoading).toBe(false)
  expect(display.error).toBe(refusal)
  for (const answer of answers.splice(0)) {
    answer()
  }
  await wait(SETTLE_MS)
  expect(display.error).toBe(refusal)
  expect(display.dense!.end - display.dense!.start).toBe(1_000_000)
})

test('a layout switched to after a refusal, which draws the window, is not covered by the old refusal on a zoom out', async () => {
  const env = await shownWalks(1_000_000, e => {
    e.setDenseAbove(500_000)
  })
  const { view, display, cuts } = env
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  env.setDenseAbove(Infinity)
  await display.switchLayout('walkrows')
  await wait(SETTLE_MS)
  expect(display.error).toBeUndefined()
  expect(display.dense).toBeUndefined()
  const drawn = cuts.length
  view.zoomTo(1_600_000 / WIDTH_PX)
  view.scrollTo(4_000_000 / view.bpPerPx)
  await wait(SETTLE_MS)
  expect(display.error).toBeUndefined()
  expect(cuts.length).toBeGreaterThan(drawn)
})

test('a coarse cut stopped before it draws leaves the fine refusal it covers standing', async () => {
  const { view, pane, cuts, holdCuts } = await shownGraph()
  pane.setError(new Error('refused'))
  pane.refuseDenseCut(pane.settledWindow!)
  const refused = pane.dense
  const asked = cuts.length
  const answers = holdCuts()
  view.zoomTo((pane.coarseAboveBpPerPx ?? 0) * 2)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('coarse')
  expect(cuts.length).toBeGreaterThan(asked)
  pane.cancelFetchByUser()
  for (const answer of answers.splice(0)) {
    answer()
  }
  await wait(SETTLE_MS)
  expect(pane.dense).toBe(refused)
})

test('a cut refused on the fine tier does not stand for a window the coarse tier cuts', async () => {
  const { view, pane, cuts } = await shownGraph()
  pane.setError(new Error('refused'))
  pane.refuseDenseCut(pane.settledWindow!)
  expect(pane.refusedAt(pane.settledWindow!)).toBe(true)
  const asked = cuts.length
  view.zoomTo((pane.coarseAboveBpPerPx ?? 0) * 2)
  await wait(SETTLE_MS)
  expect(pane.cutTier).toBe('coarse')
  expect(cuts.length).toBeGreaterThan(asked)
  await vi.waitFor(() => {
    expect(pane.error).toBeUndefined()
  })
})

test('after a refused cut, haplotypes changed in the config cut the window again', async () => {
  const env = await shownWalks(1_000_000, e => {
    e.setDenseAbove(1_500_000)
  })
  const { display, cuts } = env
  await vi.waitFor(() => {
    expect(display.dense).toBeDefined()
  })
  env.setDenseAbove(Infinity)
  setConf(display, ['data', 'haplotypes'], ['HG1#1'])
  expect(cuts).toHaveLength(2)
  await vi.waitFor(() => {
    expect(display.hasGraph).toBe(true)
  })
  expect(display.error).toBeUndefined()
})
