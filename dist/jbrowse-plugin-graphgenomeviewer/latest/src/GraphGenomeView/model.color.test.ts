import { abridgedKeyText } from '@jbrowse/bandage-core/abridgedKey'
import { BUBBLE_HALO_COLOR } from '@jbrowse/bandage-core/bubbles/bubbleLabel'
import { LABEL_DEFAULTS } from '@jbrowse/bandage-core/graphLabels'
import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import {
  abgrToCssRgba,
  hexAbgr,
} from '@jbrowse/bandage-core/renderer/colorBits'
import { applySnapshot, getSnapshot } from '@jbrowse/mobx-state-tree'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { GraphSizeLabels } from './components/GraphCanvas'
import PaneSvg from './components/PaneSvg'
import { drawnLegendSections, legendSections } from './legendSections'
import { mockRpcCall, mockSession } from './modelTestMocks'
import {
  MOCK_LAYOUT,
  RGFA,
  SIMPLE_GFA,
  TEST_REGION,
  TEST_TRACK,
  createAnchoredModel,
  createModel,
  fakeRenderer,
  rpcRespond,
} from './modelTestSupport'
import { SELECT_BRIGHTEN } from './pane/paneBase'

import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

describe('graphRegion', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = []
  })

  test('is the region the graph on screen was cut for', async () => {
    rpcRespond()
    const model = createModel()
    await model.cutSubgraph({ type: 'GfaTabixAdapter' }, TEST_REGION)
    expect(model.graphRegion).toEqual(TEST_REGION)
  })

  test('a whole file states none, replacing the cut before it', async () => {
    rpcRespond()
    const model = createModel()
    await model.cutSubgraph({ type: 'GfaTabixAdapter' }, TEST_REGION)
    await model.loadGFA(SIMPLE_GFA, 'imported')
    expect(model.graphRegion).toBeUndefined()
  })
})

// What the reference-position ramp spans. A file-loaded graph has no
// region at all, so without a stated domain the ramp is whatever the file
// happens to contain — which is why a figure pairing a linear track with a
// file-loaded graph states the window instead of measuring it.
describe('rampDomain', () => {
  test('is the cut region when the graph came from a track', async () => {
    rpcRespond()
    mockSession.tracks = [TEST_TRACK]
    const model = createModel()
    await model.cutSubgraph({ type: 'GfaTabixAdapter' }, TEST_REGION)
    expect(model.rampDomain).toEqual(TEST_REGION)
  })

  test('is undefined for a file-loaded graph that states nothing', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(SIMPLE_GFA)
    expect(model.rampDomain).toBeUndefined()
  })

  test('a stated color domain survives loading a GFA file, and wins', async () => {
    rpcRespond()
    const model = createModel()
    applySnapshot(model, {
      ...getSnapshot(model),
      spec: {
        nodes: {
          encoding: {
            color: { scale: { domainMin: 1445000, domainMax: 1474500 } },
          },
        },
      },
      loadedRegion: TEST_REGION,
    })
    await model.loadGFA(SIMPLE_GFA)
    expect(model.rampDomain).toEqual({ start: 1445000, end: 1474500 })
  })
})

// hoveredEdge is an index into graph.edges, so it addresses the graph it was set
// against; carrying it across a load pointed the tooltip and the highlight at
// whatever ended up at that index in the new graph.
// Ribbons fill the space between nodes, so an edge under a pointer on its way
// to a node is a hover nobody meant
test('an edge hovers only when asked to', async () => {
  rpcRespond()
  const model = createModel()
  await model.loadGFA(RGFA, 'first')
  model.setHoveredEdge(0)
  expect(model.hoveredEdge).toBeNull()
  model.setHover('everything')
  model.setHoveredEdge(0)
  expect(model.hoveredEdge).toBe(0)
  model.setHover('nodes')
  expect(model.hoveredEdge).toBeNull()
})

describe('interaction state across a graph swap', () => {
  test('loading a graph clears hover and selection', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(RGFA, 'first')
    model.setHover('everything')
    model.setHoveredEdge(0)
    expect(model.hoveredEdge).toBe(0)
    model.setHoveredNode('1+')
    model.setSelectedNode('1+')

    await model.loadGFA(SIMPLE_GFA, 'second')

    expect(model.hoveredEdge).toBeNull()
    expect(model.hoveredNode).toBeNull()
    expect(model.selectedNode).toBeNull()
  })
})

// What a connected linear view draws a band over. The reverse direction (an LGV
// hover selecting a node) is the pure functions in hoverSync/lgvHover.
describe('hoverHighlight', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = []
  })

  async function loadedFromTrack() {
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(RGFA)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createModel()
    await model.cutSubgraph({ type: 'GfaTabixAdapter' }, TEST_REGION)
    return model
  }

  test('nothing hovered highlights nothing', async () => {
    const model = await loadedFromTrack()
    expect(model.hoverHighlight).toBeUndefined()
  })

  test('a hovered backbone node highlights its own span', async () => {
    const model = await loadedFromTrack()
    model.setHoveredNode('2+')
    expect(model.hoverHighlight).toEqual({
      refName: TEST_REGION.refName,
      assemblyName: TEST_REGION.assemblyName,
      start: 4,
      end: 8,
    })
  })

  // Node 3 is rank 1 on stable sequence `alt`, so its own offset means nothing on
  // chr, and it hangs off node 1 alone: where it rejoins chr is not given, so
  // no stretch of chr is its.
  test('a hovered allele with one flank in the cut highlights nothing', async () => {
    const model = await loadedFromTrack()
    model.setHoveredNode('3+')
    expect(model.hoverHighlight).toBeUndefined()
  })

  test('turning hover highlighting off lights nothing', async () => {
    const model = await loadedFromTrack()
    model.setHover('off')
    model.setHoveredNode('2+')
    expect(model.hoverHighlight).toBeUndefined()
    expect(model.litNode).toBeNull()
    expect(model.hoverLayerNode).toBeNull()
  })

  // the selection's own brightening already marks it, so hovering it adds
  // nothing over the top
  test('the hover layer lights a node the selection does not', async () => {
    const model = await loadedFromTrack()
    model.setHoveredNode('2+')
    expect(model.hoverLayerNode).toBe('2+')
    model.setSelectedNode('2+')
    expect(model.hoverLayerNode).toBeNull()
    const lit: ReadonlyMap<string, number>[] = []
    model.applySelection({
      ...fakeRenderer(),
      setNodeHighlights: (m: ReadonlyMap<string, number>) => lit.push(m),
    })
    expect(lit).toEqual([new Map([['2+', SELECT_BRIGHTEN]])])
  })

  // A whole-file import has no region, so its stable names need not name anything
  // in a loaded assembly and there is nothing to project onto.
  test('a whole-file import publishes no highlight', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(RGFA, 'imported')
    model.setHoveredNode('2+')
    expect(model.hoverHighlight).toBeUndefined()
  })
})

// The default used to be a colour, so a launched graph opened flat grey and both
// tutorials spent a step saying "now pick a colour" — one figure drives that
// click as part of the picture. 'auto' is a value the model resolves, the way
// a fold's threshold is.
describe('the auto color scheme', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = []
  })

  // no SN/SO/SR and no P/W records, so nothing gives a segment a coordinate
  const UNANCHORED = 'H\tVN:Z:1.0\nS\t1\tACGT\nS\t2\tGGCC\nL\t1\t+\t2\t+\t0M\n'

  test('a graph with reference coordinates opens on the ramp', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(RGFA, 'rgfa')

    expect(model.chosenNodeColor).toBe('auto')
    expect(model.drawnColorPreset?.value).toBe('position')
  })

  // ...and the layout is not what decides it. This is the force drawing of an
  // rGFA, which `pangenome/rgfa_segment_neighbourhood` is: the layout has no
  // reference axis and the hue still says where on the reference each node came
  // from, which is the only quantity the linear lane beside it can share.
  test('a force layout of the same graph opens on the ramp too', async () => {
    rpcRespond()
    const model = createModel()
    model.setLayoutMode('force')
    await model.loadGFA(RGFA, 'rgfa')

    expect(model.pixelRows).toBe(false)
    expect(model.drawnColorPreset?.value).toBe('position')
  })

  test('a graph with no coordinates at all stays uniform', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(UNANCHORED, 'plain')

    expect(model.drawnColorPreset?.value).toBe('uniform')
  })

  test('a stated scheme is left alone', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(RGFA, 'rgfa')
    model.setNodeColor('depth')

    expect(model.drawnColorPreset?.value).toBe('depth')
  })

  // The key beside the drawing, which is what retires the sentence two tutorials
  // carry in prose. It exists only while the ramp is what is painted.
  test('the ramp key spans the stated domain, which Auto carries and another field does not', async () => {
    rpcRespond()
    const model = createModel()
    applySnapshot(model, {
      ...getSnapshot(model),
      spec: {
        nodes: {
          encoding: {
            color: {
              field: 'position',
              scale: { domainMin: 1000, domainMax: 5000 },
            },
          },
        },
      },
    })
    await model.loadGFA(RGFA, 'rgfa')

    expect(model.referenceRampDomain).toEqual({ start: 1000, end: 5000 })

    model.setNodeColor('auto')
    expect(model.nodeColor).toEqual({
      scale: { domainMin: 1000, domainMax: 5000 },
    })
    expect(model.referenceRampDomain).toEqual({ start: 1000, end: 5000 })
    model.setNodeColor('position')
    expect(model.referenceRampDomain).toEqual({ start: 1000, end: 5000 })

    model.setNodeColor('depth')
    expect(model.referenceRampDomain).toBeUndefined()
    model.setNodeColor('position')
    expect(model.referenceRampDomain).not.toEqual({ start: 1000, end: 5000 })
  })

  // With no region stated it falls back to what was drawn, so a file-loaded
  // graph gets a key too rather than a strip with nothing on its ends.
  test('with no stated region the key spans what was drawn', async () => {
    rpcRespond()
    const model = createModel()
    await model.loadGFA(RGFA, 'rgfa')

    const domain = model.referenceRampDomain!
    expect(domain.end).toBeGreaterThan(domain.start)
  })
})

describe('opening a bubble', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = []
  })

  const bubble = {
    refName: 'chr',
    start: 4,
    end: 4,
    segmentCount: 3,
    pathCount: 2,
    inversion: false,
    shortestAlleleLength: 0,
    longestAlleleLength: 4,
    segments: '1,3,2',
    shortestAllele: undefined,
    longestAllele: undefined,
  }

  test('opens in place: the graph and its drawing stay, the rest greys', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    model.setLayoutMode('force')
    await model.loadGFA(RGFA, 'rgfa')
    const window = model.graph!
    const layouts = () =>
      mockRpcCall.mock.calls.filter(c => c[1] === 'GraphComputeLayout').length
    const laidOut = layouts()

    model.toggleBubble(bubble)
    expect(model.graph).toBe(window)
    expect(layouts()).toBe(laidOut)
    expect(model.openBubble).toBe(bubble)
    expect([...model.openBubbleFocus!.nodeIds].sort()).toEqual([
      '1+',
      '2+',
      '3+',
    ])
    expect(model.openBubbleFocus!.walks).toEqual([])

    model.toggleBubble(bubble)
    expect(model.openBubble).toBeUndefined()
    expect(model.openBubbleFocus).toBeUndefined()
  })

  test('an open bubble on the reference spans the ramp', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    await model.loadGFA(RGFA, 'rgfa')
    const whole = model.rampDomain
    model.toggleBubble({ ...bubble, end: 8 })
    expect(model.rampDomain).toEqual({ start: 4, end: 8 })
    model.closeBubbles()
    expect(model.rampDomain).toEqual(whole)
  })

  test('a re-cut keeps the bubbles still in it open', async () => {
    let respond = (_gfa: string) => {}
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? new Promise<string>(resolve => {
            respond = resolve
          })
        : Promise.resolve({ result: MOCK_LAYOUT, duration: 5 }),
    )
    const model = createAnchoredModel()
    await model.loadGFA(RGFA, 'rgfa')
    const cut = model.cutSubgraph({ type: 'GfaTabixAdapter' }, TEST_REGION)
    model.toggleBubble(bubble)

    respond(SIMPLE_GFA)
    await cut
    expect(model.graph!.nodes.map(n => n.name).sort()).toEqual(['1', '2'])
    expect(model.openBubbles).toEqual([bubble])
  })

  // Without an index beside the source the bubbles come from the graph
  // itself, and an open one derives those inside it, so a superbubble opens
  // in steps. 4 flanks the bubble, which would otherwise be the whole graph.
  const RGFA_BUBBLE =
    RGFA +
    'S\t4\tAAAA\tSN:Z:chr\tSO:i:8\tSR:i:0\n' +
    'L\t3\t+\t2\t+\t0M\nL\t2\t+\t4\t+\t0M\n'

  // chr 0 1 2 5, and an alt arm from 1 to 2 with a SNP between a and d:
  // opening 1..2 derives the SNP inside it
  const RGFA_NESTED = [
    'H\tVN:Z:1.0',
    'S\t0\tAAAA\tSN:Z:chr\tSO:i:0\tSR:i:0',
    'S\t1\tACGT\tSN:Z:chr\tSO:i:4\tSR:i:0',
    'S\t2\tGGCC\tSN:Z:chr\tSO:i:8\tSR:i:0',
    'S\t5\tTTAA\tSN:Z:chr\tSO:i:12\tSR:i:0',
    'S\ta\tTT\tSN:Z:alt\tSO:i:0\tSR:i:1',
    'S\tb\tG\tSN:Z:alt\tSO:i:2\tSR:i:1',
    'S\tc\tC\tSN:Z:alt2\tSO:i:0\tSR:i:2',
    'S\td\tAA\tSN:Z:alt\tSO:i:3\tSR:i:1',
    ...['0 1', '1 2', '2 5', '1 a', 'a b', 'a c', 'b d', 'c d', 'd 2'].map(
      l => `L\t${l.replace(' ', '\t+\t')}\t+\t0M`,
    ),
    '',
  ].join('\n')

  test('a graph with no index derives its own bubbles', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    await model.loadGFA(RGFA_BUBBLE, 'rgfa')
    expect(model.indexBubbles).toBeUndefined()
    expect(model.bubbles.map(b => b.segments)).toEqual(['1,3,2'])
  })

  test('a node layout marks each bubble along its own nodes', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    model.setLayoutMode('ordered')
    await model.loadGFA(RGFA_BUBBLE, 'rgfa')
    // off by default
    expect(model.bubbleHalos).toEqual([])
    model.setShown(['bubbles'], true)
    expect(
      model.bubbleHalos.map(h => [
        h.label,
        h.members,
        h.path.startsWith('M'),
        h.tick,
      ]),
    ).toEqual([['0–4 bp, 2 routes', 1, true, true]])
    expect(
      legendSections(model).find(s => s.testid === 'graph-halo-legend')?.rows,
    ).toEqual([
      {
        key: 'halo',
        label: 'bubble',
        swatch: {
          kind: 'halo',
          color: abgrToCssRgba(hexAbgr(BUBBLE_HALO_COLOR)),
        },
      },
    ])
    model.setShown(['bubbles'], false)
    expect(model.bubbleHalos).toEqual([])
  })

  test('opening nests, and each open bubble lists what it holds', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    model.setLayoutMode('ordered')
    await model.loadGFA(RGFA_NESTED, 'rgfa')
    const window = model.graph!
    const [outer] = model.bubbles
    expect(model.bubbles.map(b => b.segments)).toEqual(['1,a,b,c,d,2'])

    model.toggleBubble(outer!)
    const snp = model.bubbles.find(b => b.key === 'a>d')
    expect(snp).toMatchObject({ offReference: true, start: 8 })
    expect(model.bubbles.filter(b => b.covering)).toEqual([])
    expect(model.bubbleFaded({ bubble: snp!, nodeIds: ['a+', 'd+'] })).toBe(
      false,
    )
    expect(model.bubbleFaded({ bubble: snp!, nodeIds: ['0+'] })).toBe(true)

    model.toggleBubble(snp!)
    expect(model.openBubbles).toEqual([outer, snp])
    expect(model.graph).toBe(window)

    // closing the outer one closes what is open inside it
    model.toggleBubble(outer!)
    expect(model.openBubbles).toEqual([])
    expect(model.bubbles.map(b => b.segments)).toEqual(['1,a,b,c,d,2'])
  })

  test('a bubble off the reference lights no reference span', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    await model.loadGFA(RGFA_NESTED, 'rgfa')
    const [outer] = model.bubbles
    model.toggleBubble(outer!)
    const snp = model.bubbles.find(b => b.key === 'a>d')
    model.setHoveredBubble(snp!)
    expect(model.hoveredSpan).toBeUndefined()
    model.setHoveredBubble(outer!)
    expect(model.hoveredSpan).toEqual({ start: 8, end: 8 })
  })

  test('a bubble naming no segment of the graph says so and opens nothing', async () => {
    rpcRespond()
    const model = createAnchoredModel()
    await model.loadGFA(RGFA, 'rgfa')
    mockSession.notify.mockClear()
    model.toggleBubble({ ...bubble, segments: 'x,y' })
    expect(model.openBubble).toBeUndefined()
    expect(mockSession.notify).toHaveBeenCalledWith(
      expect.stringContaining('widen the graph context'),
      'info',
    )
  })
})

// amylase's hollow loops lost their 75 kb and 116 kb with node
// lengths turned off, the only cue to how much sequence each one holds
test("the graph writes a placeholder's length with node lengths off, and every node's with them on", async () => {
  rpcRespond()
  const model = createModel()
  await model.loadGFA(
    `${SIMPLE_GFA}S\t3\t*\tLN:i:75000\tnl:i:1\nL\t2\t+\t3\t+\t0M\n`,
    'g',
  )
  expect(model.showLengths).toBe(LABEL_DEFAULTS.nodeLengths)
  model.setShown(['labels', 'lengths'], false)
  expect([...model.nodeLengths]).toEqual([['3+', 75000]])
  model.setShown(['labels', 'lengths'], true)
  expect([...model.nodeLengths]).toEqual([
    ['1+', 4],
    ['2+', 4],
    ['3+', 75000],
  ])
})

test("the key's length-only entry counts the placeholders the labels left without a length", async () => {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const placeholders = Array.from({ length: 100 }, (_, i) => [
    `S\tp${i}\t*\tLN:i:${i + 1}\tnl:i:1`,
    `L\t1\t+\tp${i}\t+\t0M`,
    `L\tp${i}\t+\t2\t+\t0M`,
  ])
  const model = createModel()
  model.setWidth(800)
  await model.loadGFA(`${SIMPLE_GFA}${placeholders.flat().join('\n')}\n`, 'g')
  model.startRenderingBackend(fakeRenderer())
  const exported = () =>
    renderToStaticMarkup(
      createElement(
        'svg',
        null,
        createElement(PaneSvg, { model, idPrefix: 'k' }),
      ),
    )
  const keyWidth = (svg: string) =>
    /data-testid="graph-svg-keys"><rect [^>]*width="([\d.]+)"/.exec(svg)?.[1]
  // a key not yet measured holds the labels back, so the count is blank
  model.setKeyShapeOf(() => 'unmeasured')
  expect(model.overlayLabels.unlabelled).toBeUndefined()
  const blank = exported()
  model.setLegendSize(model.legendSize, 'unmeasured')
  const { unlabelled } = model.overlayLabels
  const keyed = model.graphKey
    .flatMap(section => section.entries)
    .find(entry => entry.key === 'not-shown')
  const drawn = drawnLegendSections(model)
    .flatMap(section => section.rows)
    .find(row => row.key === 'not-shown')
  expect(unlabelled).toEqual({ count: 84, smallest: 1, largest: 96 })
  expect(keyed?.under).toBe('')
  expect(drawn?.under).toBeUndefined()
  expect(drawn?.count).toBe('84 unlabelled')
  expect(drawn?.sizer).toBe('100 unlabelled')
  expect(drawn?.title).toBe('84 unlabelled, 96 bp or less each')
  const filled = exported()
  expect(filled).toMatch(
    new RegExp(`${abridgedKeyText()}<tspan> · 84 unlabelled</tspan></text>`),
  )
  expect(filled).toContain('<title>84 unlabelled, 96 bp or less each</title>')
  expect(blank).not.toContain('unlabelled')
  expect(keyWidth(filled)).toBeDefined()
  expect(keyWidth(filled)).toBe(keyWidth(blank))
})

test('an open bubble fades the lengths on the nodes it greys, on screen and in the SVG export', async () => {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createModel()
  model.setWidth(800)
  await model.loadGFA(
    [
      'H\tVN:Z:1.0',
      'S\t0\t*\tLN:i:1000\tSN:Z:chr\tSO:i:0\tSR:i:0',
      'S\t1\t*\tLN:i:400\tSN:Z:chr\tSO:i:1000\tSR:i:0',
      'S\t2\t*\tLN:i:500\tSN:Z:chr\tSO:i:1400\tSR:i:0',
      'S\t3\t*\tLN:i:600\tSN:Z:alt\tSO:i:0\tSR:i:1',
      'S\t4\t*\tLN:i:2000\tSN:Z:chr\tSO:i:1900\tSR:i:0',
      ...['0 1', '1 2', '2 4', '1 3', '3 2'].map(
        l => `L\t${l.replace(' ', '\t+\t')}\t+\t0M`,
      ),
      '',
    ].join('\n'),
    'rgfa',
  )
  model.startRenderingBackend(fakeRenderer())
  const onScreen = () =>
    Object.fromEntries(
      [
        ...renderToStaticMarkup(
          createElement(GraphSizeLabels, { model }),
        ).matchAll(
          /<div data-testid="graph-size-label" style="([^"]*)">([^<]*)<\/div>/g,
        ),
      ].map(([, style, text]) => [text, !!style?.includes('opacity:0.35')]),
    )
  const exported = () =>
    Object.fromEntries(
      [
        ...renderToStaticMarkup(
          createElement(
            'svg',
            null,
            createElement(PaneSvg, { model, idPrefix: 'k' }),
          ),
        ).matchAll(
          /<g( opacity="0.35")?><rect [^>]*><\/rect><text [^>]*>([^<]*)<\/text><\/g>/g,
        ),
      ].map(([, faded, text]) => [text, faded !== undefined]),
    )
  const allFull = {
    '1 kb': false,
    '400 bp': false,
    '500 bp': false,
    '600 bp': false,
    '2 kb': false,
  }
  expect(onScreen()).toEqual(allFull)
  expect(exported()).toEqual(allFull)

  const bubble = model.bubbles.find(b => b.segments === '1,3,2')!
  model.toggleBubble(bubble)
  const outsideFaded = { ...allFull, '1 kb': true, '2 kb': true }
  expect(onScreen()).toEqual(outsideFaded)
  expect(exported()).toEqual(outsideFaded)

  model.toggleBubble(bubble)
  expect(onScreen()).toEqual(allFull)
})

test("a lifted walk's drawing labels no node length, so its key keeps no room for the count", async () => {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const placeholders = Array.from({ length: 3 }, (_, i) => [
    `S\tp${i}\t*\tLN:i:${i + 1}\tnl:i:1`,
    `L\t1\t+\tp${i}\t+\t0M`,
    `L\tp${i}\t+\t2\t+\t0M`,
  ])
  const model = createModel()
  model.setWidth(800)
  await model.loadGFA(
    [
      `${SIMPLE_GFA}${placeholders.flat().join('\n')}`,
      'W\tGRCh38\t0\tchr1\t0\t8\t>1>2',
      'W\tA\t1\tctg\t0\t9\t>1>p0>2',
      '',
    ].join('\n'),
    'g',
  )
  model.startRenderingBackend(fakeRenderer())
  const notShown = () =>
    drawnLegendSections(model)
      .flatMap(section => section.rows)
      .find(row => row.key === 'not-shown')
  expect(notShown()?.sizer).toBeDefined()
  model.liftWalks(['A#1#ctg'])
  expect(model.labelsNodeSizes).toBe(false)
  expect(notShown()).toBeDefined()
  expect(notShown()?.sizer).toBeUndefined()
  expect(notShown()?.count).toBeUndefined()
  expect(notShown()?.under).toBeUndefined()
})

// mean depth 2.2, which a middle bar keyed as "2 walks" though no node has it
test('the node thickness key draws its wedge from as wide as the thinnest node draws to as wide as the thickest', async () => {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createModel()
  model.setLayoutEngine('stress')
  model.setNodeWidth('depth')
  await model.loadGFA(
    [
      'H\tVN:Z:1.0',
      'S\t1\tACGTACGTAC',
      'S\t2\tGGGGGGGGGGGGGGGGGGGGGGGGGGGGGG',
      'S\t3\tTTTTTTTTTT',
      'L\t1\t+\t2\t+\t0M',
      'L\t2\t+\t3\t+\t0M',
      'L\t1\t+\t3\t+\t0M',
      'W\tGRCh38\t0\tchr1\t0\t50\t>1>2>3',
      'W\tA\t1\tchr1\t0\t20\t>1>3',
      'W\tB\t1\tchr1\t0\t20\t>1>3',
      'W\tC\t1\tchr1\t0\t20\t>1>3',
      '',
    ].join('\n'),
    'g',
  )
  model.startRenderingBackend(fakeRenderer())
  const { batch } = model.buildDrawing(undefined, false)!
  const drawnPx = (id: string) =>
    batch.nodeStrokes[batch.nodeStrokeRuns.get(id)!.start]!.thickness * 2
  const rows = legendSections(model).find(
    s => s.testid === 'graph-width-legend',
  )?.rows
  expect(
    rows?.map(r => [
      r.label,
      r.swatch?.kind === 'wedge' && [r.swatch.fromPx, r.swatch.toPx],
    ]),
  ).toEqual([['depth 1 to 4', [drawnPx('2+'), drawnPx('1+')]]])
})

test('nodes coloured by depth key a bar of their colours under Color, named by the field and its range', async () => {
  mockRpcCall.mockImplementation(
    (_session: unknown, method: string, request: EngineRequest) =>
      method === 'GraphComputeLayout'
        ? layoutEngine(request)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createModel()
  model.setLayoutEngine('stress')
  model.setNodeColor('depth')
  await model.loadGFA(
    [
      'H\tVN:Z:1.0',
      'S\t1\tACGTACGTAC',
      'S\t2\tGGGGGGGGGG',
      'S\t3\tTTTTTTTTTT',
      'L\t1\t+\t2\t+\t0M',
      'L\t2\t+\t3\t+\t0M',
      'L\t1\t+\t3\t+\t0M',
      'W\tGRCh38\t0\tchr1\t0\t30\t>1>2>3',
      'W\tA\t1\tchr1\t0\t20\t>1>3',
      '',
    ].join('\n'),
    'g',
  )
  model.startRenderingBackend(fakeRenderer())
  model.buildDrawing(undefined, false)
  const section = legendSections(model).find(
    s => s.testid === 'graph-node-color-legend',
  )
  expect(section?.heading).toBe('Color')
  expect(section?.rows.map(r => [r.label, r.under, r.swatch?.kind])).toEqual([
    ['nodes by depth', '1 to 2', 'fill'],
  ])
})
