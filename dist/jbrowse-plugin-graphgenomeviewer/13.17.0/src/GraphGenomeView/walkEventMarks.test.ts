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
