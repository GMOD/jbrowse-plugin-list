import { departureTable } from '@jbrowse/bandage-core/gfa/departures'
import { walkRows } from '@jbrowse/bandage-core/layout/walkRows'
import { loadGraph } from '@jbrowse/bandage-core/pipeline'
import { walkHighlight } from '@jbrowse/bandage-core/walkHighlight'
import { readConfObject } from '@jbrowse/core/configuration'
import { applySnapshot, getSnapshot, types } from '@jbrowse/mobx-state-tree'

import { walkCutFor } from '../GfaTabixAdapter/walkCut.ts'
import { ggvSpec } from '../graphSpec/hostSpec'
import { MAX_GRAPH_REGION_BP, formatSpanBp } from './model'
import { mockReadFile, mockRpcCall, mockSession } from './modelTestMocks'
import {
  MOCK_LAYOUT,
  SIMPLE_GFA,
  TEST_REGION,
  TEST_TRACK,
  WALKED_GFA,
  attachedModel,
  createModel,
  fakeRenderer,
  layoutsSettled,
  restoredView,
  rpcRespond,
} from './modelTestSupport'
import stateModelFactory from './viewModel'

import type { SubgraphCutOptions } from '../GetSubgraph'
import type { GraphTables } from '@jbrowse/bandage-core/gfa/graphTables'

function attachedAt(
  snapshot: Parameters<ReturnType<typeof stateModelFactory>['create']>[0],
) {
  return types.model({ view: stateModelFactory() }).create({ view: snapshot })
    .view
}

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

// A 4.0 session or a docs spec states a view cut from a track; the view cuts
// it once.
describe('restoring a stated cut', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = [TEST_TRACK]
  })

  test('does nothing when no track is stated', async () => {
    const model = createModel()
    await model.load()
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  test('does nothing when no region is stated', async () => {
    const model = restoredView({ loadedRegion: undefined })
    await model.load()
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  test('fetches from the stated track and region', async () => {
    rpcRespond()
    const model = restoredView()
    await model.load()
    expect(mockRpcCall).toHaveBeenCalledWith(
      expect.any(String),
      'GetSubgraph',
      expect.objectContaining({
        adapterConfig: { type: 'GfaTabixAdapter' },
        region: TEST_REGION,
      }),
    )
    expect(model.graph).toBeDefined()
    expect(model.graphRegion).toEqual(TEST_REGION)
  })

  test.each([
    [{ hops: 2 }, { hops: 2 }],
    [{ context: 2 }, { hops: 1, context: 2 }],
    [
      { hops: 0, context: 5000 },
      { hops: 0, context: 5000 },
    ],
  ])(
    'a spec stating %j cuts with %j, the stated haplotypes, the walked links and as many walks in full as fit within the node limit',
    async (stated, cut) => {
      rpcRespond()
      const model = restoredView({
        spec: { data: { ...stated, haplotypes: ['HG002#1', 'HG005#2'] } },
      })
      await model.load()
      expect(mockRpcCall).toHaveBeenCalledWith(
        expect.any(String),
        'GetSubgraph',
        expect.objectContaining({
          opts: {
            ...cut,
            haplotypes: ['HG002#1', 'HG005#2'],
            links: 'walked',
            unabridged: 'auto',
            nodeLimit: 20_000,
          },
        }),
      )
    },
  )

  test('the graph context select writes data.hops, which the next cut follows, and leaves data.context alone', async () => {
    rpcRespond()
    const model = restoredView({ spec: { data: { context: 300 } } })
    model.setSubgraphHops(2)
    expect(model.statedSpec.data).toEqual({ hops: 2, context: 300 })
    await model.load()
    expect(mockRpcCall).toHaveBeenCalledWith(
      expect.any(String),
      'GetSubgraph',
      expect.objectContaining({
        opts: expect.objectContaining({ hops: 2, context: 300 }),
      }),
    )
  })

  test("a view stating links 'between' cuts for them, and a switch back cuts again", async () => {
    rpcRespond()
    const model = restoredView({ spec: { data: { links: 'between' } } })
    const cutFor = (links: string) => [
      expect.any(String),
      'GetSubgraph',
      expect.objectContaining({ opts: expect.objectContaining({ links }) }),
    ]
    const cuts = () =>
      mockRpcCall.mock.calls.filter(c => c[1] === 'GetSubgraph')
    await model.load()
    expect(cuts()).toEqual([cutFor('between')])
    expect(model.cutStale).toBe(false)
    model.setLinks('walked')
    expect(model.cutStale).toBe(true)
    await model.load()
    expect(cuts()).toEqual([cutFor('between'), cutFor('walked')])
  })

  // Only a GBZ cut follows snarls past the window; a walk file cuts the same
  // graph either way, so the strip's toggle has nothing to fetch.
  test.each([
    ['GfaTabixAdapter', 0],
    ['GbzBaseSyntenyAdapter', 1],
  ])('the walk strip on a %s track cuts again %i times', async (type, n) => {
    rpcRespond()
    mockSession.tracks = [{ trackId: 'rgfa-track', adapter: { type } }]
    const model = attachedAt({
      type: 'GraphGenomeView',
      spec: { layout: { mode: 'force' } },
      loadedTrackId: 'rgfa-track',
      loadedRegion: TEST_REGION,
    })
    await vi.waitFor(() => {
      expect(model.graph).toBeDefined()
    })
    const cuts = () =>
      mockRpcCall.mock.calls.filter(c => c[1] === 'GetSubgraph').length
    const before = cuts()
    model.setWalkStrip(!model.walkStrip)
    await layoutsSettled(model)
    expect(cuts()).toBe(before + n)
  })

  test('a stated track the session lacks is reported without a fetch', async () => {
    mockSession.tracks = []
    const model = restoredView()
    await model.load()
    expect(String(model.error)).toMatch(/not in this session/)
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  test('keeps a restored pan and zoom', async () => {
    rpcRespond()
    const model = restoredView({ scale: 3.5, translateX: 120, translateY: 80 })
    await model.load()
    expect(model.graph!.nodes.length).toBeGreaterThan(0)
    expect(model.scale).toBe(3.5)
    expect(model.translateX).toBe(120)
    expect(model.translateY).toBe(80)
  })

  // saved in a wider window than the pane's width before it is measured
  test('keeps a restored view placed past the unmeasured width', async () => {
    rpcRespond()
    const model = restoredView()
    // a root model never attaches, so the restored view is placed by hand
    model.setTransform(2, 1200, 80)
    await model.load()
    expect(model.viewportOwner).toBe('user')
    expect(model.translateX).toBe(1200)
  })

  test('a restored view off a narrower pane is pulled back in, not refitted', async () => {
    rpcRespond()
    const model = restoredView()
    model.setTransform(2, 1200, 80)
    await model.load()
    model.startRenderingBackend(fakeRenderer())
    model.setWidth(600)
    expect(model.viewportOwner).toBe('user')
    expect(model.scale).toBe(2)
    // a drawing narrower than the margin comes back whole, against the edge
    const b = model.layoutBounds!
    const left = b.minX * model.scaleX + model.translateX
    expect(left + b.w * model.scaleX).toBeCloseTo(600, 6)
  })
})

describe('formatSpanBp', () => {
  test('reports Mb at and above a megabase, kb below it', () => {
    expect(formatSpanBp(MAX_GRAPH_REGION_BP)).toBe('5 Mb')
    expect(formatSpanBp(4_900_000)).toBe('4.9 Mb')
    expect(formatSpanBp(1_000_000)).toBe('1 Mb')
    expect(formatSpanBp(999_999)).toBe('1000 kb')
    expect(formatSpanBp(60_000)).toBe('60 kb')
  })
})

describe('region size cap on a stated cut', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = [TEST_TRACK]
  })

  test('declines regions over the cap without an RPC call', async () => {
    rpcRespond()
    const model = restoredView({
      loadedRegion: { ...TEST_REGION, start: 0, end: MAX_GRAPH_REGION_BP + 1 },
    })
    await model.load()
    expect(model.graph).toBeUndefined()
    expect(String(model.error)).toMatch(/zoom in/i)
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  // A level-of-detail tier breaks the bp proxy: a whole 249 Mb chromosome is
  // 474 nodes off the hosted HPRC tier. data.limits.nodes still counts what came
  // back.
  test('a session can raise the bp cap for a coarse tier', async () => {
    rpcRespond()
    const model = restoredView({
      spec: { data: { limits: { bp: 250_000_000 } } },
      loadedRegion: { ...TEST_REGION, start: 0, end: 248_956_422 },
    })
    await model.load()
    expect(model.error).toBeUndefined()
    expect(mockRpcCall).toHaveBeenCalled()
  })

  test('accepts a region exactly at the cap', async () => {
    rpcRespond()
    const model = restoredView({
      loadedRegion: { ...TEST_REGION, start: 0, end: MAX_GRAPH_REGION_BP },
    })
    await model.load()
    expect(model.graph).toBeDefined()
    expect(model.error).toBeUndefined()
  })
})

describe('empty subgraph handling', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = []
  })

  test('sets an error when the adapter returns no GFA', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve('')
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createModel()
    await model.cutSubgraph({ type: 'GfaTabixAdapter' }, TEST_REGION)
    expect(model.graph).toBeUndefined()
    expect(model.error).toBeInstanceOf(Error)
    expect(String(model.error)).toMatch(/no GFA/i)
    expect(model.isLoading).toBe(false)
    consoleSpy.mockRestore()
  })
})

describe('loadGFAFromLocation', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockReadFile.mockReset()
  })

  const location = {
    uri: 'https://example.com/graphs/small.gfa',
    locationType: 'UriLocation' as const,
  }

  test('is loading while the file is still being fetched', async () => {
    rpcRespond()
    let respond = (_text: string) => {}
    mockReadFile.mockReturnValue(
      new Promise<string>(resolve => {
        respond = resolve
      }),
    )
    const model = createModel()
    const load = model.loadGFAFromLocation(location)

    expect(model.isLoading).toBe(true)
    expect(model.statusMessage).toBe('Fetching GFA')

    respond(SIMPLE_GFA)
    await load
    expect(model.isLoading).toBe(false)
    expect(model.nodeCount).toBe(2)
  })

  test('a failed fetch ends the load with its error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockReadFile.mockRejectedValue(new Error('404'))
    const model = createModel()
    await model.loadGFAFromLocation(location)

    expect(model.isLoading).toBe(false)
    expect(String(model.error)).toMatch(/404/)
  })

  test('a picked file loads with the view loading while it is read', async () => {
    rpcRespond()
    const model = createModel()
    const load = model.loadGFAFile(new Blob([SIMPLE_GFA]), 'picked.gfa')
    expect(model.isLoading).toBe(true)
    expect(model.statusMessage).toBe('Reading file')
    await load
    expect(model.nodeCount).toBe(2)
  })

  test('a url opened from the import form is the source a saved session reopens', async () => {
    rpcRespond()
    mockReadFile.mockResolvedValue(SIMPLE_GFA)
    const model = stateModelFactory().create({ type: 'GraphGenomeView' })
    await model.openGfaLocation(location)
    expect(model.nodeCount).toBe(2)
    expect(getSnapshot(model).gfaLocation).toEqual(location)
    expect(model.displayName).toBe('small.gfa')
  })

  test('a url opened after clearing names the view by its own file', async () => {
    rpcRespond()
    mockReadFile.mockResolvedValue(SIMPLE_GFA)
    const model = stateModelFactory().create({ type: 'GraphGenomeView' })
    await model.openGfaLocation(location)
    model.clearGraph()
    await model.openGfaLocation({
      ...location,
      uri: 'https://example.com/b.gfa',
    })
    expect(model.displayName).toBe('b.gfa')

    model.setDisplayName('my graph')
    model.clearGraph()
    expect(model.displayName).toBe('my graph')
  })

  test('a url that fails to open stays out of the saved session', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockReadFile.mockRejectedValue(new Error('404'))
    const model = stateModelFactory().create({ type: 'GraphGenomeView' })
    await model.openGfaLocation(location)
    expect(String(model.error)).toMatch(/404/)
    expect(model.gfaLocation).toBeUndefined()
    expect(model.canRetryLoad).toBe(false)
  })

  test('the region a file was stated beside outlives a failed fetch, so a retry has it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcRespond()
    mockReadFile.mockRejectedValueOnce(new Error('404'))
    mockReadFile.mockResolvedValue(SIMPLE_GFA)
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      gfaLocation: location,
      loadedRegion: TEST_REGION,
    })
    await model.load()
    expect(String(model.error)).toMatch(/404/)

    model.retryLoad()
    await vi.waitFor(() => {
      expect(model.nodeCount).toBe(2)
    })
    expect(model.error).toBeUndefined()
    expect(model.graphRegion).toEqual(TEST_REGION)
  })

  // segments named as a minigraph rGFA names them, and a GAF whose steps
  // name them so, one read off the graph
  const reads = {
    uri: 'https://example.com/graphs/small.gaf',
    locationType: 'UriLocation' as const,
  }

  // segments named as a minigraph rGFA names them, and a GAF whose steps
  // name them so, one read off the graph
  function serveGfaAndReads() {
    const gaf = [
      'r1\t6\t0\t6\t+\t>s1>s2\t8\t1\t7\t6\t6\t60',
      'r2\t3\t0\t3\t-\t>s2\t4\t0\t3\t3\t3\t60',
      'r3\t4\t0\t4\t+\t>s9\t4\t0\t4\t4\t4\t60',
    ].join('\n')
    mockReadFile.mockImplementation(
      async (_opts: unknown, { uri }: { uri: string }) =>
        uri === reads.uri
          ? gaf
          : 'S\ts1\tACGT\nS\ts2\tGGCC\nL\ts1\t+\ts2\t+\t0M\n',
    )
  }

  const readsFetches = () =>
    mockReadFile.mock.calls.filter(([, loc]) => loc === reads).length
  const readsFetched = () => readsFetches() > 0

  test('a url opened with reads in a tube map names them in the saved session and reads the ones over its segments', async () => {
    rpcRespond()
    serveGfaAndReads()
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      spec: { layout: { mode: 'tubemap' } },
    })
    await model.openGfaLocation(location, reads)
    expect(model.nodeCount).toBe(2)
    expect(model.graph?.reads?.map(r => r.name)).toEqual(['r1', 'r2'])
    expect(model.readsShown).toEqual({ shown: 2, total: 2 })
    expect(getSnapshot(model).readsLocation).toEqual(reads)

    const reopened = stateModelFactory().create(getSnapshot(model))
    await reopened.load()
    expect(reopened.graph?.reads?.map(r => r.name)).toEqual(['r1', 'r2'])

    model.clearGraph()
    expect(model.readsLocation).toBeUndefined()
  })

  test('a url opened with reads outside a tube map reads none until a switch into one', async () => {
    rpcRespond()
    serveGfaAndReads()
    const model = stateModelFactory().create({ type: 'GraphGenomeView' })
    await model.openGfaLocation(location, reads)
    expect(model.nodeCount).toBe(2)
    expect(model.graph?.reads).toBeUndefined()
    expect(readsFetched()).toBe(false)

    await model.switchLayout('tubemap')
    expect(readsFetched()).toBe(true)
    expect(model.graph?.reads?.map(r => r.name)).toEqual(['r1', 'r2'])
    expect(model.readsShown).toEqual({ shown: 2, total: 2 })
  })

  test('a GFA that fails stops fetching its GAF', async () => {
    rpcRespond()
    let gafSignal: AbortSignal | undefined
    mockReadFile.mockImplementation(
      (opts: { signal?: AbortSignal }, { uri }: { uri: string }) => {
        if (uri === reads.uri) {
          gafSignal = opts.signal
          return new Promise(() => {})
        }
        return Promise.reject(new Error('HTTP 404 fetching small.gfa'))
      },
    )
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      spec: { layout: { mode: 'tubemap' } },
    })
    await model.openGfaLocation(location, reads)
    expect(model.error).toBeDefined()
    await vi.waitFor(() => {
      expect(gafSignal?.aborted).toBe(true)
    })
  })

  test('a switch into a tube map while the GFA downloads draws its reads', async () => {
    rpcRespond()
    let respond = (_text: string) => {}
    mockReadFile.mockImplementation(
      (_opts: unknown, { uri }: { uri: string }) =>
        uri === reads.uri
          ? Promise.resolve('r1\t3\t0\t3\t+\t>s1\t4\t0\t3\t3\t3\t60')
          : new Promise<string>(resolve => {
              respond = resolve
            }),
    )
    const model = stateModelFactory().create({ type: 'GraphGenomeView' })
    const opened = model.openGfaLocation(location, reads)
    await model.switchLayout('tubemap')
    respond('S\ts1\tACGT\n')
    await opened
    expect(model.graph?.reads?.map(r => r.name)).toEqual(['r1'])
  })

  test('reads landing after the graph was redrawn leave the redrawn graph in place', async () => {
    rpcRespond()
    let respond = (_text: string) => {}
    mockReadFile.mockImplementation(
      (_opts: unknown, { uri }: { uri: string }) =>
        uri === reads.uri
          ? new Promise<string>(resolve => {
              respond = resolve
            })
          : Promise.resolve(
              'S\ts1\tACGT\nS\ts2\tGGCC\nL\ts1\t+\ts2\t+\t0M\nP\tA\ts1+,s2+\t*\nP\tB\ts1+,s2+\t*\n',
            ),
    )
    const model = stateModelFactory().create({ type: 'GraphGenomeView' })
    await model.openGfaLocation(location, reads)
    const switched = model.switchLayout('tubemap')
    await vi.waitFor(() => {
      expect(readsFetched()).toBe(true)
    })
    const anchored = model.graph?.referencePath
    model.setReferencePath(anchored === 'A' ? 'B' : 'A')
    const redrawn = model.graph
    expect(redrawn?.referencePath).not.toBe(anchored)
    respond('r1\t6\t0\t6\t+\t>s1>s2\t8\t1\t7\t6\t6\t60')
    await switched
    expect(model.graph).toBe(redrawn)
  })

  test.each([
    [
      'cleared',
      (model: ReturnType<typeof createModel>) => {
        model.clearGraph()
        return Promise.resolve()
      },
    ],
    [
      'replaced',
      async (model: ReturnType<typeof createModel>) => {
        await model.loadGFA(SIMPLE_GFA, 'another graph')
      },
    ],
  ])(
    'a graph %s while its reads load says nothing of them',
    async (_how, act) => {
      rpcRespond()
      mockSession.notify.mockReset()
      mockReadFile.mockImplementation(
        (_opts: unknown, { uri }: { uri: string }) =>
          uri === reads.uri
            ? new Promise<string>(() => {})
            : Promise.resolve(
                'S\ts1\tACGT\nS\ts2\tGGCC\nL\ts1\t+\ts2\t+\t0M\n',
              ),
      )
      const model = stateModelFactory().create({ type: 'GraphGenomeView' })
      await model.openGfaLocation(location, reads)
      const switched = model.switchLayout('tubemap')
      await vi.waitFor(() => {
        expect(readsFetched()).toBe(true)
      })
      await act(model)
      await switched
      expect(mockSession.notify).not.toHaveBeenCalled()
    },
  )

  test('the GAF is fetched beside the GFA, not after it', async () => {
    rpcRespond()
    let respond = (_text: string) => {}
    mockReadFile.mockImplementation(
      (_opts: unknown, { uri }: { uri: string }) =>
        uri === reads.uri
          ? Promise.resolve('r1\t3\t0\t3\t+\t>s1\t4\t0\t3\t3\t3\t60')
          : new Promise<string>(resolve => {
              respond = resolve
            }),
    )
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      spec: { layout: { mode: 'tubemap' } },
    })
    const opened = model.openGfaLocation(location, reads)
    await vi.waitFor(() => {
      expect(readsFetched()).toBe(true)
    })
    respond('S\ts1\tACGT\n')
    await opened
    expect(model.graph?.reads?.map(r => r.name)).toEqual(['r1'])
  })

  test('reads that fail to load say so once and leave the graph drawn', async () => {
    rpcRespond()
    mockSession.notify.mockReset()
    mockReadFile.mockImplementation(
      async (_opts: unknown, { uri }: { uri: string }) => {
        if (uri === reads.uri) {
          throw new Error('HTTP 404 fetching small.gaf')
        }
        return 'S\ts1\tACGT\nS\ts2\tGGCC\nL\ts1\t+\ts2\t+\t0M\n'
      },
    )
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      spec: { layout: { mode: 'tubemap' } },
    })
    await model.openGfaLocation(location, reads)
    expect(model.nodeCount).toBe(2)
    expect(model.error).toBeUndefined()
    expect(readsFetches()).toBe(1)
    expect(mockSession.notify).toHaveBeenCalledWith(
      expect.stringMatching(/Reads are not drawn.*404/),
      'warning',
    )
    await model.load()
    expect(mockSession.notify).toHaveBeenCalledTimes(1)
  })

  test('a gene track in tabix shorthand turns genes on', async () => {
    rpcRespond()
    mockReadFile.mockResolvedValue(SIMPLE_GFA)
    mockSession.tracks = [
      {
        trackId: 'ncbiRefSeq',
        name: 'NCBI RefSeq',
        assemblyNames: ['hg38'],
        adapter: {
          type: 'Gff3TabixAdapter',
          uri: 'https://jbrowse.org/ucsc/hg38/ncbiRefSeq.gff.gz',
          csi: true,
        },
      },
    ]
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      gfaLocation: location,
      loadedRegion: TEST_REGION,
    })
    await model.load()
    expect(model.showGenes).toBe(true)
    expect(model.geneTrack?.trackId).toBe('ncbiRefSeq')
    mockSession.tracks = []
  })

  test('canceling aborts the fetch without reporting an error', async () => {
    mockReadFile.mockImplementation(
      ({ signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        }),
    )
    const model = createModel()
    const load = model.loadGFAFromLocation(location)
    model.cancelLoad()
    await load

    expect(model.loadCanceled).toBe(true)
    expect(model.isLoading).toBe(false)
    expect(model.error).toBeUndefined()
  })
})

// The bp cap bounds the fetch, but cost tracks node count and bp-per-node varies
// by orders of magnitude between graph types, so a dense graph clears the bp cap
// and still swamps the renderer. The import path had no cap of any kind.
describe('node budget', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = []
  })

  function withLimit(limit: number) {
    const model = createModel()
    applySnapshot(model, {
      ...getSnapshot(model),
      spec: ggvSpec({ data: { limits: { nodes: limit } } }),
    })
    return model
  }

  test('declines a graph over the budget without laying it out', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcRespond()
    const model = withLimit(1)

    await model.loadGFA(SIMPLE_GFA, 'two nodes')

    expect(model.layoutResult).toBeUndefined()
    expect(String(model.error)).toMatch(/too large to draw/i)
    expect(String(model.error)).toMatch(/2 nodes/)
    // the layout is downstream of the check, so it must not have run
    expect(
      mockRpcCall.mock.calls.filter(c => c[1] === 'GraphComputeLayout'),
    ).toHaveLength(0)
    expect(model.isLoading).toBe(false)
    consoleSpy.mockRestore()
  })

  test('the refusal offers walk rows only to a graph with walks', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcRespond()
    const bare = withLimit(1)
    await bare.loadGFA(SIMPLE_GFA, 'two nodes')
    const walked = withLimit(1)
    await walked.loadGFA(WALKED_GFA, 'two nodes')

    expect(String(bare.error)).not.toMatch(/walk rows/i)
    expect(String(walked.error)).toMatch(/walk rows/i)
    consoleSpy.mockRestore()
  })

  test('a layout that lands clears the error the last one raised', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcRespond()
    const model = withLimit(1)
    await model.loadGFA(WALKED_GFA, 'two nodes')
    expect(String(model.error)).toMatch(/too large to draw/i)

    await model.switchLayout('walkrows')

    expect(model.error).toBeUndefined()
    consoleSpy.mockRestore()
  })

  // walk rows hand a graph with no walks to the force engine, which draws
  // every node
  test('walk rows of a graph with no walks keep the budget', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcRespond()
    const model = withLimit(1)
    model.setLayoutMode('walkrows')
    await model.loadGFA(SIMPLE_GFA, 'two nodes')
    expect(String(model.error)).toMatch(/too large to draw/i)
    expect(
      mockRpcCall.mock.calls.filter(c => c[1] === 'GraphComputeLayout'),
    ).toHaveLength(0)
    consoleSpy.mockRestore()
  })

  test('a declined graph does not keep the last graph drawn under it', async () => {
    const consoleSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    rpcRespond()
    const model = withLimit(2)
    await model.loadGFA(SIMPLE_GFA, 'two nodes')
    expect(model.layoutResult).toBeDefined()

    await model.loadGFA(
      'H\tVN:Z:1.0\nS\t1\tACGT\nS\t2\tGGCC\nS\t3\tTT\nL\t1\t+\t2\t+\t0M\nL\t2\t+\t3\t+\t0M\n',
      'three nodes',
    )

    expect(String(model.error)).toMatch(/too large to draw/i)
    expect(model.graph!.nodes).toHaveLength(3)
    expect(model.layoutResult).toBeUndefined()
    expect(model.drawnLayoutMode).toBeUndefined()
    consoleSpy.mockRestore()
  })

  test('walk rows draw a graph over the budget, since they draw no nodes', async () => {
    rpcRespond()
    const model = withLimit(1)
    model.setLayoutMode('walkrows')
    await model.loadGFA(WALKED_GFA, 'two nodes')
    expect(model.error).toBeUndefined()
    expect(model.layoutResult).toBeDefined()
  })

  test('draws the same graph once the budget is raised', async () => {
    rpcRespond()
    const model = withLimit(10)

    await model.loadGFA(SIMPLE_GFA, 'two nodes')

    expect(model.graph).toBeDefined()
    expect(model.error).toBeUndefined()
  })
})

describe('annotation reads beside a cut', () => {
  const gene = (name: string) => ({
    name,
    refName: 'chr1',
    start: 1100,
    end: 1900,
  })
  const track = (trackId: string, name: string, type: string) => ({
    trackId,
    name,
    assemblyNames: ['hg38'],
    adapter: { type, tag: trackId },
  })
  const bySlot = (obj: Record<string, unknown>, key?: unknown) =>
    obj[String(key)]
  const adapterOnly = (obj: Record<string, unknown>, key?: unknown) =>
    key === 'adapter' ? obj.adapter : undefined

  // each CoreGetFeatures read, held open until the test settles it
  let reads: { tag: unknown; settle: (features: unknown[]) => void }[]
  const readOf = (tag: string) => reads.findLast(r => r.tag === tag)!
  const subgraphCuts = () =>
    mockRpcCall.mock.calls.filter(c => c[1] === 'GetSubgraph').length

  beforeEach(() => {
    reads = []
    vi.mocked(readConfObject).mockImplementation(bySlot)
    mockSession.tracks = [
      track('rgfa-track', 'graph', 'GfaTabixAdapter'),
      track('genes-a', 'Genes A', 'Gff3TabixAdapter'),
      track('genes-b', 'Genes B', 'Gff3TabixAdapter'),
      track('trgt', 'TRGT repeats', 'BedTabixAdapter'),
    ]
    mockRpcCall.mockReset()
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, args: Record<string, unknown>) => {
        if (method === 'GetSubgraph') {
          return Promise.resolve(SIMPLE_GFA)
        }
        if (method === 'GraphComputeLayout') {
          return Promise.resolve({ result: MOCK_LAYOUT, duration: 5 })
        }
        return new Promise(resolve => {
          const config = args.adapterConfig as { tag?: unknown; type: string }
          reads.push({ tag: config.tag ?? config.type, settle: resolve })
        })
      },
    )
  })

  afterEach(() => {
    vi.mocked(readConfObject).mockImplementation(adapterOnly)
    mockSession.tracks = []
  })

  function cut(model: ReturnType<typeof createModel>) {
    return model.cutSubgraph(
      { type: 'GfaTabixAdapter', uri: 'https://example.com/graph' },
      TEST_REGION,
    )
  }

  async function cutAndSettle(model: ReturnType<typeof createModel>) {
    const loaded = cut(model)
    await vi.waitFor(() => {
      expect(reads).toHaveLength(3)
    })
    for (const read of reads) {
      read.settle([])
    }
    await loaded
  }

  test('the bubble, gene and repeat reads go out together', async () => {
    const model = attachedModel()
    const loaded = cut(model)
    // in turn, only one would ever be outstanding
    await vi.waitFor(() => {
      expect(reads.map(r => r.tag)).toEqual([
        'MinigraphBubbleAdapter',
        'genes-a',
        'trgt',
      ])
    })
    expect(model.isLoading).toBe(true)
    readOf('genes-a').settle([gene('ABC1')])
    await vi.waitFor(() => {
      expect(model.geneFeatures?.map(g => g.name)).toEqual(['ABC1'])
    })
    expect(model.isLoading).toBe(true)
    readOf('MinigraphBubbleAdapter').settle([])
    readOf('trgt').settle([])
    await loaded
    expect(model.isLoading).toBe(false)
    expect(model.error).toBeUndefined()
  })

  // Re-cuts of one pane, its bubble index failing as `errors` has it and
  // reading where that has none, and how many reads of the index each cut has
  // made by then
  async function bubbleReadsOver(cuts: number, errors: (Error | undefined)[]) {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const respond = mockRpcCall.getMockImplementation()!
    let asked = 0
    mockRpcCall.mockImplementation(
      (sid: unknown, method: string, args: Record<string, unknown>) => {
        if (
          (args.adapterConfig as { type?: string } | undefined)?.type !==
          'MinigraphBubbleAdapter'
        ) {
          return respond(sid, method, args)
        }
        const error = errors[asked++]
        return error ? Promise.reject(error) : Promise.resolve([])
      },
    )
    const model = attachedModel()
    const counts: number[] = []
    for (let i = 0; i < cuts; i++) {
      const loaded = cut(model)
      await vi.waitFor(() => {
        expect(reads.length).toBeGreaterThanOrEqual(2)
      })
      for (const read of reads.splice(0)) {
        read.settle([])
      }
      await loaded
      counts.push(asked)
    }
    warn.mockRestore()
    return counts
  }

  // most graphs have no bubble index, and a pan re-cuts many times
  test('a bubble index that is not there is not asked for again', async () => {
    const missing = new Error('HTTP 404 fetching graph.bubbles.bed.gz.tbi')
    expect(await bubbleReadsOver(3, [missing])).toEqual([1, 1, 1])
  })

  test('a bubble index another error kept from reading is asked for again, three times in a row at most', async () => {
    const offline = () => new Error('Failed to fetch')
    expect(await bubbleReadsOver(3, [offline()])).toEqual([1, 2, 3])
    expect(
      await bubbleReadsOver(5, Array.from({ length: 5 }, offline)),
    ).toEqual([1, 2, 3, 3, 3])
  })

  test('a bubble index that reads starts its count of failures again', async () => {
    const offline = new Error('Failed to fetch')
    expect(
      await bubbleReadsOver(6, [
        offline,
        offline,
        undefined,
        offline,
        offline,
        undefined,
      ]),
    ).toEqual([1, 2, 3, 4, 5, 6])
  })

  test('a cut too large to draw still reads its genes, for when the limit is raised', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const model = attachedModel()
    model.setMaxGraphNodes(1)
    const loaded = cut(model)
    await vi.waitFor(() => {
      expect(reads.map(r => r.tag)).toContain('genes-a')
    })
    readOf('genes-a').settle([gene('ABC1')])
    await loaded
    expect(String(model.error)).toMatch(/too large to draw/i)
    await vi.waitFor(() => {
      expect(model.geneFeatures?.map(g => g.name)).toEqual(['ABC1'])
    })
  })

  test('picking another gene track reads it and leaves the graph alone', async () => {
    const model = attachedModel()
    await cutAndSettle(model)
    const { graph, layoutResult } = model

    model.setGeneTrackId('genes-b')
    await vi.waitFor(() => {
      expect(reads.map(r => r.tag)).toContain('genes-b')
    })
    readOf('genes-b').settle([gene('XYZ2')])
    await vi.waitFor(() => {
      expect(model.geneFeatures?.map(g => g.name)).toEqual(['XYZ2'])
    })
    expect(subgraphCuts()).toBe(1)
    expect(model.graph).toBe(graph)
    expect(model.layoutResult).toBe(layoutResult)
  })

  test('a gene track that does not load is said once by name, until it loads again', async () => {
    const model = attachedModel()
    await cutAndSettle(model)
    const said = () =>
      mockSession.notify.mock.calls.filter(([m]) => /did not load/.test(m))
    mockSession.notify.mockClear()
    const answer = mockRpcCall.getMockImplementation()!
    mockRpcCall.mockImplementation((sid: unknown, method: string, args) =>
      method === 'CoreGetFeatures'
        ? Promise.reject(new Error('404'))
        : answer(sid, method, args),
    )
    model.setGeneTrackId('genes-b')
    await vi.waitFor(() => {
      expect(said()).toHaveLength(1)
    })
    expect(said()[0]![0]).toMatch(/Genes B.*404/)
    model.setGeneTrackId('genes-a')
    await vi.waitFor(() => {
      expect(said()).toHaveLength(2)
    })
    model.setGeneTrackId('genes-b')
    await vi.waitFor(() => {
      expect(
        mockRpcCall.mock.calls.filter(c => c[1] === 'CoreGetFeatures').length,
      ).toBeGreaterThan(3)
    })
    expect(said()).toHaveLength(2)
  })

  test("a track configured on an alias of the cut's assembly is offered", async () => {
    mockSession.assemblyNames = ['hg38']
    mockSession.assemblyAliases = { GRCh38: 'hg38' }
    mockSession.tracks[1]!.assemblyNames = ['GRCh38']
    const model = attachedModel()
    await cutAndSettle(model)
    expect(model.geneTrackChoices.map(t => t.trackId)).toContain('genes-a')
    mockSession.assemblyNames = []
    mockSession.assemblyAliases = {}
  })

  test('a file stated beside a region reads its annotations inside its load', async () => {
    mockReadFile.mockResolvedValue(SIMPLE_GFA)
    const model = attachedModel()
    const loaded = model.loadGFAFromLocation(
      { uri: 'https://example.com/g.gfa', locationType: 'UriLocation' },
      TEST_REGION,
    )
    await vi.waitFor(() => {
      expect(reads.map(r => r.tag)).toEqual(['genes-a', 'trgt'])
    })
    expect(model.isLoading).toBe(true)
    const featureReads = mockRpcCall.mock.calls.filter(
      c => c[1] === 'CoreGetFeatures',
    )
    expect(featureReads.map(c => c[2].signal)).toEqual([
      expect.any(AbortSignal),
      expect.any(AbortSignal),
    ])

    readOf('genes-a').settle([gene('ABC1')])
    readOf('trgt').settle([])
    await loaded
    expect(model.isLoading).toBe(false)
    expect(model.geneFeatures?.map(g => g.name)).toEqual(['ABC1'])
  })

  test('a slow gene read does not land over the pick that followed it', async () => {
    const model = attachedModel()
    await cutAndSettle(model)

    model.setGeneTrackId('genes-b')
    model.setGeneTrackId('genes-a')
    await vi.waitFor(() => {
      expect(reads.filter(r => r.tag === 'genes-a')).toHaveLength(2)
    })
    readOf('genes-a').settle([gene('ABC1')])
    await vi.waitFor(() => {
      expect(model.geneFeatures?.map(g => g.name)).toEqual(['ABC1'])
    })
    readOf('genes-b').settle([gene('XYZ2')])
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(model.geneFeatures?.map(g => g.name)).toEqual(['ABC1'])
  })

  test('picking another gene track aborts the read of the one it replaced', async () => {
    const model = attachedModel()
    await cutAndSettle(model)

    model.setGeneTrackId('genes-b')
    model.setGeneTrackId('genes-a')
    await vi.waitFor(() => {
      expect(reads.filter(r => r.tag === 'genes-a')).toHaveLength(2)
    })
    const [replaced, chosen] = mockRpcCall.mock.calls
      .filter(c => c[1] === 'CoreGetFeatures')
      .slice(-2)
      .map(c => c[2].signal)
    expect(replaced).toMatchObject({ aborted: true })
    expect(chosen).toMatchObject({ aborted: false })
  })

  test("a cut's gene read does not land over a track picked during it", async () => {
    const model = attachedModel()
    const loaded = cut(model)
    await vi.waitFor(() => {
      expect(reads).toHaveLength(3)
    })
    model.setGeneTrackId('genes-b')
    await vi.waitFor(() => {
      expect(reads.map(r => r.tag)).toContain('genes-b')
    })
    readOf('genes-b').settle([gene('XYZ2')])
    readOf('genes-a').settle([gene('ABC1')])
    readOf('MinigraphBubbleAdapter').settle([])
    readOf('trgt').settle([])
    await loaded

    expect(model.geneFeatures?.map(g => g.name)).toEqual(['XYZ2'])
  })
})

// GRCh38 runs 1>2>4 over chr1:1000-5000; HG002#1 takes 3 for 2, HG003#1
// follows GRCh38
const WALK_TABLES: GraphTables = {
  nodes: {
    names: ['1', '2', '3', '4'],
    lengths: Int32Array.of(1000, 1000, 400, 2000),
    refs: Int32Array.of(0, 0, 1, 0),
    starts: Float64Array.of(1000, 2000, 0, 3000),
    ranks: Int32Array.of(0, 0, 1, 0),
    refNames: ['chr1', 'HG002#1#chr1'],
  },
  links: {
    from: Int32Array.of(0, 0, 1, 2),
    to: Int32Array.of(1, 2, 3, 3),
    strands: new Uint8Array(4),
  },
  walks: {
    names: ['GRCh38#0#chr1', 'HG002#1#chr1', 'HG003#1#chr1'],
    starts: Float64Array.of(1000, 0, 0),
    ends: Float64Array.of(5000, 3400, 4000),
    offsets: Int32Array.of(0, 3, 6, 9),
    steps: Int32Array.of(0, 1, 3, 0, 2, 3, 0, 1, 3),
    reversed: new Uint8Array(9),
  },
  departures: departureTable(),
  revisited: 0,
}

describe('a walk-file cut', () => {
  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = [
      {
        ...TEST_TRACK,
        adapter: {
          type: 'GfaWalksSyntenyAdapter',
          assemblyNameToPanSN: { hg38: 'GRCh38' },
        },
      },
    ]
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, args: { opts: SubgraphCutOptions }) =>
        method === 'GetSubgraph'
          ? Promise.resolve(
              walkCutFor(WALK_TABLES, TEST_REGION, args.opts.walkRows),
            )
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
  })

  test.each(['walkrows', 'anchored'])(
    'names its walk on the cut assembly as the reference, under %s',
    async layoutMode => {
      const model = restoredView({ spec: { layout: { mode: layoutMode } } })
      await model.load()
      expect(model.graph!.anchoredBy).toBe('tags')
      expect(model.graph!.referencePath).toBe('GRCh38#0#chr1')
    },
  )

  test('measures a lifted walk by its own steps alone', async () => {
    const model = restoredView({ spec: { layout: { mode: 'anchored' } } })
    await model.load()
    const walk = walkHighlight(model.graph!, 'HG002#1#chr1')
    expect(walk).toMatchObject({ bp: 3400 })
    expect(walk).not.toHaveProperty('referenceBp')
  })

  test('is asked for in walk rows, and draws the rows walkRows makes', async () => {
    const model = restoredView({ spec: { layout: { mode: 'walkrows' } } })
    await model.load()
    expect(mockRpcCall).toHaveBeenCalledWith(
      expect.any(String),
      'GetSubgraph',
      expect.objectContaining({
        opts: expect.objectContaining({ walkRows: true }),
      }),
    )
    const whole = loadGraph(WALK_TABLES, 'whole')
    const bars = walkRows(whole, TEST_REGION)!
    expect(model.walkRowBars?.reference).toEqual(bars.reference)
    expect(model.walkRowBars?.rows).toEqual(bars.rows)
    expect(model.graph!.paths!.slice(1).map(p => p.nodeIds)).toEqual([[], []])
    expect(model.graph!.nodes.map(n => n.depth)).toEqual(
      whole.nodes.map(n => n.depth),
    )
  })

  // HG004#1 leaves the reference at 1500 and rejoins it at 4500 with no step
  // between, so its row is a hairline of no bp
  test("a stepless row's hairline takes the pointer along its length", async () => {
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, args: { opts: SubgraphCutOptions }) =>
        method === 'GetSubgraph'
          ? Promise.resolve(
              walkCutFor(
                {
                  ...WALK_TABLES,
                  departures: departureTable([
                    {
                      name: 'HG004#1#chr1',
                      hapStart: 500,
                      ownBp: 0,
                      missingBp: 0,
                      leavePos: 1500,
                      leaveReversed: false,
                      leavePasses: 1,
                      rejoinPos: 4500,
                      rejoinReversed: false,
                      rejoinPasses: 1,
                      fromSteps: false,
                    },
                  ]),
                },
                TEST_REGION,
                args.opts.walkRows,
              ),
            )
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = restoredView({ spec: { layout: { mode: 'walkrows' } } })
    await model.load()
    const rows = model.walkRowList
    const i = rows.findIndex(r => r.stepless)
    const row = rows[i]!
    const run = row.runs[0]!
    expect(row.bp).toBe(0)
    expect(run).toMatchObject({ start: 500, bp: 3000 })
    const x =
      (model.walkRowBars!.origin + run.start + run.bp / 2) * model.scaleX +
      model.translateX
    const y = model.walkRowPlacement!.rowY(i) * model.scaleY + model.translateY
    expect(model.walkRowAt(x, y)).toBe(i)
  })

  test('parses its walks whole for a layout that draws nodes', async () => {
    const model = restoredView({ spec: { layout: { mode: 'walkrows' } } })
    await model.load()
    model.setLayoutMode('anchored')
    await model.recomputeLayout()
    expect(model.walkCut).toBeUndefined()
    expect(model.graph!.paths).toEqual(loadGraph(WALK_TABLES, 'whole').paths)
  })
})

// WALK_TABLES without its tags, as a GBZ cuts it, with the reference walk
// second: the walks alone place it
const PATH_TABLES: GraphTables = {
  ...WALK_TABLES,
  nodes: {
    ...WALK_TABLES.nodes,
    refs: Int32Array.of(-1, -1, -1, -1),
    refNames: [],
  },
  walks: {
    names: ['HG002#1#chr1', 'GRCh38#0#chr1', 'HG003#1#chr1'],
    starts: Float64Array.of(0, 1000, 0),
    ends: Float64Array.of(3400, 5000, 4000),
    offsets: Int32Array.of(0, 3, 6, 9),
    steps: Int32Array.of(0, 2, 3, 0, 1, 3, 0, 1, 3),
    reversed: new Uint8Array(9),
  },
}

describe('a path walk cut parsed whole after walk rows', () => {
  const READ = { name: 'r1', path: [{ name: '3', strand: '+' }] }
  const adapter = {
    type: 'GbzBaseSyntenyAdapter',
    reads: 'reads.gaf.gz',
    assemblyNameToPanSN: { hg38: 'GRCh38' },
  }

  beforeEach(() => {
    mockRpcCall.mockReset()
    mockSession.tracks = [{ ...TEST_TRACK, adapter }]
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, args: { opts: SubgraphCutOptions }) =>
        method === 'GetSubgraph'
          ? Promise.resolve(
              walkCutFor(PATH_TABLES, TEST_REGION, args.opts.walkRows),
            )
          : method === 'GetGraphReads'
            ? Promise.resolve({ records: [READ], total: 1 })
            : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
  })

  async function cutIn(layoutMode: string) {
    const model = restoredView({ spec: { layout: { mode: layoutMode } } })
    await model.cutSubgraph(adapter, TEST_REGION, {
      walkRows: layoutMode === 'walkrows',
    })
    return model
  }

  test('anchors on the walk the track puts on the assembly, as a cut parsed whole at once does', async () => {
    const direct = await cutIn('anchored')
    const model = await cutIn('walkrows')
    model.setLayoutMode('anchored')
    await model.recomputeLayout()
    expect(model.walkCut).toBeUndefined()
    expect(direct.graph!.referencePath).toBe('GRCh38#0#chr1')
    expect(model.graph!.referencePath).toBe(direct.graph!.referencePath)
    expect(model.loadedReferencePath).toBe(direct.loadedReferencePath)
    expect(model.drawsLoadedReference).toBe(true)
  })

  test('reads no reads for walk rows, which draw none, and reads them for a tube map', async () => {
    const asked = () =>
      mockRpcCall.mock.calls.filter(([, m]) => m === 'GetGraphReads').length
    const rows = await cutIn('walkrows')
    expect(rows.graph!.reads).toBeUndefined()
    expect(asked()).toBe(0)
    const tubes = await cutIn('tubemap')
    expect(tubes.graph!.reads).toEqual([READ])
    expect(asked()).toBe(1)
  })
})
