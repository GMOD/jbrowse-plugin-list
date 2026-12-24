import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { observable, runInAction } from 'mobx'

import { ggvSpec } from '../graphSpec/hostSpec'
import { mockRpcCall, mockSession } from './modelTestMocks'
import { attachedModel, fakeRenderer } from './modelTestSupport'

import type { LayoutModeValue } from '@jbrowse/bandage-core/layoutModes'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

const REGION = { refName: 'chr6', assemblyName: 'hg38', start: 1000, end: 3000 }

// s1 and s2 lie on every walk, so a tube map draws them as one box; REV runs
// against the reference and FWD holds a 50 bp insertion before s3
const GFA = [
  'H\tVN:Z:1.1',
  'S\ts1\t*\tLN:i:1000',
  'S\ts2\t*\tLN:i:500',
  'S\th\t*\tLN:i:50',
  'S\ts3\t*\tLN:i:500',
  'L\ts1\t+\ts2\t+\t0M',
  'L\ts2\t+\ts3\t+\t0M',
  'L\ts2\t+\th\t+\t0M',
  'L\th\t+\ts3\t+\t0M',
  'W\tGRCh38\t0\tchr6\t1000\t3000\t>s1>s2>s3',
  'W\tFWD\t1\tctgF\t900000\t902050\t>s1>s2>h>s3',
  'W\tREV\t1\tctgR\t0\t2000\t<s3<s2<s1',
  '',
].join('\n')

// what the linear views write on the session, which the mock has none of
const session = observable.object<{ hovered?: unknown; selection?: unknown }>(
  { hovered: undefined, selection: undefined },
  {},
  { deep: false },
)
Object.defineProperties(mockSession, {
  hovered: { get: () => session.hovered },
  selection: { get: () => session.selection },
})

let features: unknown[] = []
let gfa = GFA

beforeEach(() => {
  features = []
  gfa = GFA
  mockSession.tracks = [
    {
      trackId: 'graph',
      assemblyNames: ['hg38'],
      adapter: {
        type: 'GfaTabixAdapter',
        assemblyNameToPanSN: { hg38: 'GRCh38' },
      },
    },
  ]
  mockSession.assemblyNames = ['hg38', 'FWD', 'REV']
  mockSession.views = []
  runInAction(() => {
    session.hovered = undefined
    session.selection = undefined
  })
  mockRpcCall.mockImplementation((_s: unknown, method: string, args: never) =>
    method === 'GetSubgraph'
      ? Promise.resolve(gfa)
      : method === 'GraphComputeLayout'
        ? Promise.resolve(layoutEngine(args))
        : method === 'CoreGetFeatures'
          ? Promise.resolve(features)
          : Promise.reject(new Error(method)),
  )
})

async function shown(
  mode: LayoutModeValue,
  extra: Record<string, unknown> = {},
  hover?: 'everything',
) {
  const model = attachedModel({
    spec: ggvSpec({ layout: { mode }, ...(hover ? { hover } : {}) }),
    loadedTrackId: 'graph',
    loadedRegion: REGION,
    ...extra,
  } as never)
  await vi.waitFor(() => {
    expect(model.layoutResult).toBeDefined()
  })
  model.setWidth(800)
  model.startRenderingBackend(fakeRenderer())
  return model
}

test('a merged tube map box is placed on a haplotype running against the reference as its nodes are', async () => {
  const model = await shown('tubemap')
  model.setHoveredNode('s1+')
  expect(
    model.assemblyHoverHighlights
      .map(h => [h.assemblyName, h.start, h.end])
      .sort(),
  ).toEqual([
    ['FWD', 900_000, 901_500],
    ['REV', 500, 2000],
  ])
  expect(
    model
      .nodeLaunchTargets('s1+')
      .own.map(({ assembly, location }) => [
        assembly,
        location.start,
        location.end,
      ]),
  ).toEqual([
    ['FWD', 900_000, 901_500],
    ['hg38', 1000, 2500],
    ['REV', 500, 2000],
  ])
})

const hoverAt = (coord0: number) => {
  runInAction(() => {
    session.hovered = {
      hoverPosition: {
        refName: 'chr6',
        assemblyName: 'hg38',
        coord0,
        coord: coord0 + 1,
      },
    }
  })
}

test('a linear view hovered over any node of a merged box lights the box', async () => {
  const model = await shown('tubemap', {}, 'everything')
  const drawn = () =>
    model.tubeMapPicture!.nodes.some(node => node.name === model.hoveredNode)
  for (const coord of [1200, 2200, 2700]) {
    hoverAt(coord)
    expect(model.hoveredNode).not.toBeNull()
    expect(drawn()).toBe(true)
  }
  hoverAt(2200)
  expect(model.hoveredSpan).toEqual({ start: 1000, end: 2500 })
})

const feature = (fields: Record<string, unknown>) => ({
  get: (key: string) => fields[key],
})

test('a bubble clicked in a linear view opens though it starts left of the cut', async () => {
  const bubble = (start: number, end: number, segments: string) =>
    feature({
      refName: 'chr6',
      start,
      end,
      segments,
      name: segments,
      segmentCount: segments.split(',').length,
      pathCount: 2,
      inversion: false,
      shortestAlleleLength: 0,
      longestAlleleLength: 50,
    })
  const left = bubble(500, 2000, 's0,s1,x,s2')
  const inside = bubble(2500, 2600, 's2,h,s3')
  features = [left, inside]
  // the track's own bubble index, beside its segments file
  mockSession.tracks = [
    {
      trackId: 'graph',
      assemblyNames: ['hg38'],
      adapter: { type: 'GfaTabixAdapter', uri: 'graph' },
    },
  ]
  const model = await shown('anchored')
  await vi.waitFor(() => {
    expect(model.indexBubbles).toHaveLength(2)
  })
  for (const picked of [inside, left]) {
    model.closeBubbles()
    runInAction(() => {
      session.selection = picked
    })
    expect(model.openBubbles.map(open => open.segments)).toEqual([
      picked.get('segments'),
    ])
  }
})

test("a highlight is drawn on the graph whether its linear view is the session's own or a row of a synteny view", async () => {
  const row = {
    id: 'row',
    type: 'LinearGenomeView',
    highlight: [
      { refName: 'chr6', start: 1100, end: 1300, assemblyName: 'hg38' },
    ],
  }
  for (const views of [
    [row],
    [{ id: 'synteny', type: 'LinearSyntenyView', views: [row] }],
  ]) {
    mockSession.views = views
    const model = await shown('force', { connectedViewId: 'row' })
    expect(model.highlighted.regions).toHaveLength(1)
    expect(model.highlightMarks).toHaveLength(1)
  }
})

// FWD's own bp, 900,000 on, says nothing of hg38's chr6:1000-3000
test.each<LayoutModeValue>(['anchored', 'tubemapref', 'walkrows'])(
  'x put along another walk in %s keeps the drawing in the pane, and bands no linear view of the cut',
  async mode => {
    const model = await shown(mode)
    const onPane = () => {
      model.zoomToFit()
      const xs = Object.values(model.nodePositions!).flatMap(line =>
        line.map(p => model.toScreen(p).x),
      )
      return xs.length > 0 && xs.every(x => x >= 0 && x <= model.paneWidth)
    }
    const id = model.drawnGraph!.nodes[0]!.id
    model.setHoveredNode(id)
    expect(onPane()).toBe(true)
    expect(model.hoverHighlight).toMatchObject({ refName: 'chr6', start: 1000 })
    expect(model.nodeLaunchTargets(id).reference).toBeDefined()

    model.setReferencePath('FWD#1#ctgF')
    await model.recomputeLayout()
    model.setHoveredNode(id)
    expect(model.activeReferencePath).toBe('FWD#1#ctgF')
    expect(onPane()).toBe(true)
    expect(model.hoverHighlight).toBeUndefined()
    expect(model.nodeLaunchTargets(id).reference).toBeUndefined()
    expect(model.referenceRampDomain?.start ?? 900_000).toBe(900_000)
  },
)

const HUB_TRACK = {
  trackId: 'hub-graph',
  assemblyNames: ['hg38'],
  adapter: { type: 'GfaTabixAdapter' },
}

test("a graph is cut from a connected hub's track, which the session's own list leaves out", async () => {
  const getTrackById = (id: string) =>
    [HUB_TRACK].find(track => track.trackId === id)
  Object.assign(mockSession, { getTrackById })
  try {
    const model = await shown('anchored', { loadedTrackId: 'hub-graph' })
    expect(model.error).toBeUndefined()
    expect(model.sourceTrackId).toBe('hub-graph')
  } finally {
    Object.assign(mockSession, { getTrackById: undefined })
  }
})

test("a gene file's own names for the contigs place its genes on the backbone", async () => {
  const canonical = (refName: string) =>
    ['6', 'NC_000006.12', 'Chr6'].includes(refName) ? 'chr6' : refName
  const { assemblyManager } = mockSession
  const { get } = assemblyManager
  assemblyManager.get = (name: string) => {
    const assembly = get(name)
    return assembly && { ...assembly, getCanonicalRefName2: canonical }
  }
  mockSession.tracks.push({
    trackId: 'genes',
    name: 'RefSeq genes',
    assemblyNames: ['hg38'],
    adapter: { type: 'Gff3TabixAdapter' },
  })
  try {
    for (const refName of ['chr6', '6', 'NC_000006.12', 'Chr6']) {
      features = [
        { type: 'gene', name: 'LPA', refName, start: 1100, end: 1200 },
      ]
      const model = await shown('anchored')
      await vi.waitFor(() => {
        expect(model.geneFeatures).toHaveLength(1)
      })
      expect(model.backboneGenes?.map(gene => gene.name)).toEqual(['LPA'])
    }
    features = [
      { type: 'gene', name: 'LPA', refName: 'chr7', start: 1100, end: 1200 },
    ]
    const model = await shown('anchored')
    await vi.waitFor(() => {
      expect(model.geneFeatures).toHaveLength(1)
    })
    expect(model.backboneGenes).toEqual([])
  } finally {
    assemblyManager.get = get
  }
})

test('genes.data.names draws only the genes it lists', async () => {
  mockSession.tracks.push({
    trackId: 'genes',
    name: 'RefSeq genes',
    assemblyNames: ['hg38'],
    adapter: { type: 'Gff3TabixAdapter' },
  })
  features = ['LPA', 'PLG'].map((name, i) => ({
    type: 'gene',
    name,
    refName: 'chr6',
    start: 1100 + 200 * i,
    end: 1200 + 200 * i,
  }))
  const model = await shown('anchored')
  await vi.waitFor(() => {
    expect(model.geneFeatures?.map(gene => gene.name)).toEqual(['LPA', 'PLG'])
  })
  model.writeSpec(['genes', 'data', 'names'], ['PLG'])
  expect(model.geneFeatures?.map(gene => gene.name)).toEqual(['PLG'])
})

test('with x along another walk, a hovered node is still banded on every assembly that walks it', async () => {
  const model = await shown('force')
  const bands = () => {
    model.setHoveredNode('s1+')
    const { hoverHighlight, assemblyHoverHighlights } = model
    return [
      ...(hoverHighlight ? [hoverHighlight] : []),
      ...assemblyHoverHighlights,
    ]
      .map(h => `${h.assemblyName} ${h.refName}:${h.start}-${h.end}`)
      .sort()
  }
  const along = bands()
  expect(along).toEqual([
    'FWD ctgF:900000-901000',
    'REV ctgR:1000-2000',
    'hg38 chr6:1000-2000',
  ])
  model.setReferencePath('FWD#1#ctgF')
  await model.recomputeLayout()
  expect(model.activeReferencePath).toBe('FWD#1#ctgF')
  expect(bands()).toEqual(along)
})

// as sequence chr6 shares with chr14 brings chr14's walk into its cut
test("a cut's reference is the assembly's walk of the window's own contig, whichever the file lists first", async () => {
  gfa = GFA.replace(
    'W\tGRCh38\t0\tchr6',
    'W\tGRCh38\t0\tchr14\t70000\t71500\t>s1>s2\nW\tGRCh38\t0\tchr6',
  )
  const model = await shown('anchored')
  model.setHoveredNode('s3+')
  expect(model.activeReferencePath).toBe('GRCh38#0#chr6')
  expect(model.hoverHighlight).toMatchObject({
    refName: 'chr6',
    start: 2500,
    end: 3000,
  })
})
