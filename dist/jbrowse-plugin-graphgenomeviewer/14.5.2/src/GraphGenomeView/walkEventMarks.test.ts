import { mockRpcCall, mockSession } from './modelTestMocks'
import { MOCK_LAYOUT, createModel } from './modelTestSupport'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

const CHR = 'GRCh38#0#chr1'

// A coarse tier's cut: GRCh38 chr1 0-9000 in three segments, no allele
const TIER = [
  'H\tVN:Z:1.0\twb:i:1',
  `S\tr0\t*\tLN:i:3000\tSN:Z:${CHR}\tSO:i:0\tSR:i:0`,
  `S\tr1\t*\tLN:i:3000\tSN:Z:${CHR}\tSO:i:3000\tSR:i:0`,
  `S\tr2\t*\tLN:i:3000\tSN:Z:${CHR}\tSO:i:6000\tSR:i:0`,
  'L\tr0\t+\tr1\t+\t0M',
  'L\tr1\t+\tr2\t+\t0M',
].join('\n')

// Haplotypes 0 and 1 skip 2,000-7,000, which the tier folded away
const EVENTS = {
  refName: CHR,
  cover: [{ start: 0, end: 9000, haps: [0, 1, 2] }],
  holes: [],
  events: [
    {
      start: 1999,
      end: 7001,
      leavePos: 2000,
      leaveStrand: '+',
      rejoinPos: 7000,
      rejoinStrand: '+',
      ownBp: 0,
      missingBp: 0,
      haps: [0, 1],
      times: [1, 1],
    },
  ],
}

const REGION = { refName: 'chr1', assemblyName: 'hg38', start: 0, end: 9000 }
const ADAPTER = {
  type: 'GfaTabixAdapter',
  eventsLocation: { uri: 'walks.gz.events.gz', locationType: 'UriLocation' },
}

function respond() {
  const calls: string[] = []
  mockRpcCall.mockImplementation((_sid: unknown, method: string) => {
    calls.push(method)
    return method === 'GetSubgraph'
      ? Promise.resolve(TIER)
      : method === 'GetWalkEvents'
        ? Promise.resolve(EVENTS)
        : method === 'GraphComputeLayout'
          ? Promise.resolve({ result: MOCK_LAYOUT, duration: 5 })
          : Promise.reject(new Error(`Unexpected RPC: ${method}`))
  })
  return calls
}

beforeEach(() => {
  mockRpcCall.mockReset()
  mockSession.tracks = []
})

test("a coarse cut draws the walk file's changes of its bound or more over the tier, and the pointer hovers a link it draws", async () => {
  const calls = respond()
  const model = createModel()
  await model.cutSubgraph(
    ADAPTER,
    REGION,
    { tier: 'coarse' },
    1000,
    false,
    // 50 bp a px: changes of 3,000 bp or more
    50,
  )
  expect(calls).toContain('GetWalkEvents')
  const graph = model.graph!
  const link = graph.edges.findIndex(e => e.walkEvent)
  expect(graph.edges[link]?.walkEvent).toMatchObject({
    leavePos: 2000,
    rejoinPos: 7000,
    kind: 'link',
    haplotypes: 2,
  })
  // the pointer looks for links at all only where one stands for a change
  expect(model.hoverFindsLinks).toBe(true)
  model.setHoveredEdge(link)
  expect(model.hoveredEdge).toBe(link)
})

test('a fine cut, a cut for no zoom and a track naming no events file read no events', async () => {
  for (const [adapter, opts, bound] of [
    [ADAPTER, {}, 50],
    [ADAPTER, { tier: 'coarse' as const }, undefined],
    [{ type: 'GfaTabixAdapter' }, { tier: 'coarse' as const }, 50],
  ] as const) {
    const calls = respond()
    const model = createModel()
    await model.cutSubgraph(adapter, REGION, opts, 1000, false, bound)
    expect(calls).not.toContain('GetWalkEvents')
    expect(model.graph?.edges.some(e => e.walkEvent)).toBe(false)
    expect(model.hoverFindsLinks).toBe(false)
    model.setHoveredEdge(0)
    expect(model.hoveredEdge).toBeNull()
  }
})

test('the events a cut cannot read leave it drawn without them, said once', async () => {
  mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
    method === 'GetSubgraph'
      ? Promise.resolve(TIER)
      : method === 'GraphComputeLayout'
        ? Promise.resolve({ result: MOCK_LAYOUT, duration: 5 })
        : Promise.reject(new Error('EventsPairingError')),
  )
  const model = createModel()
  await model.cutSubgraph(
    ADAPTER,
    REGION,
    { tier: 'coarse' },
    1000,
    false,
    // 50 bp a px: changes of 3,000 bp or more
    50,
  )
  expect(model.graph?.nodes.length).toBeGreaterThan(0)
  expect(model.graph?.edges.some(e => e.walkEvent)).toBe(false)
  expect(mockSession.notify).toHaveBeenCalledWith(
    expect.stringContaining('the events file did not load'),
    'warning',
  )
})

// A coarse cut whose events are still being read, and the read's release
async function cutAwaitingEvents(keep: boolean) {
  let release = () => {}
  const events = new Promise(resolve => {
    release = () => {
      resolve(EVENTS)
    }
  })
  const newer = TIER.replaceAll('\tr', '\tnewer')
  let cuts = 0
  mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
    method === 'GetSubgraph'
      ? Promise.resolve(cuts++ === 0 ? TIER : newer)
      : method === 'GetWalkEvents'
        ? events
        : method === 'GraphComputeLayout'
          ? Promise.resolve({ result: MOCK_LAYOUT, duration: 5 })
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createModel()
  const older = model.cutSubgraph(
    ADAPTER,
    REGION,
    { tier: 'coarse' },
    // folds nothing, so its three nodes are over a limit of one
    0,
    keep,
    50,
  )
  // the graph itself is in, and only the events are out
  await new Promise(resolve => setTimeout(resolve, 0))
  return {
    model,
    land: () => {
      release()
      return older
    },
  }
}

test("a newer cut stays drawn when an older one's events land after it", async () => {
  const { model, land } = await cutAwaitingEvents(false)
  await model.cutSubgraph(ADAPTER, REGION, {}, 1000, false)
  const drawn = model.graph
  expect(drawn?.nodes[0]?.name).toMatch(/^newer/)
  await land()
  expect(model.graph).toBe(drawn)
})

test("a cleared pane stays clear when a cut's events land after it, and the cut asks for no narrower one", async () => {
  const { model, land } = await cutAwaitingEvents(true)
  model.clearGraph()
  model.setMaxGraphNodes(1)
  expect(await land()).toBe(false)
  expect(model.graph).toBeUndefined()
})

test('a cut whose events file did not load is read again when next asked for, and draws its changes', async () => {
  const calls = respond()
  const answer = mockRpcCall.getMockImplementation()!
  let down = true
  mockRpcCall.mockImplementation((sid: unknown, method: string) => {
    if (method === 'GetWalkEvents' && down) {
      calls.push(method)
      return Promise.reject(new Error('HTTP 503'))
    }
    return answer(sid, method) as unknown
  })
  const model = createModel()
  const cut = () =>
    model.cutSubgraph(ADAPTER, REGION, { tier: 'coarse' }, 1000, true, 50)
  const changes = () => model.graph?.edges.filter(e => e.walkEvent).length
  await cut()
  expect(changes()).toBe(0)
  down = false
  await cut()
  expect(changes()).toBe(1)
  await cut()
  expect(calls.filter(method => method === 'GetWalkEvents')).toHaveLength(2)
})
