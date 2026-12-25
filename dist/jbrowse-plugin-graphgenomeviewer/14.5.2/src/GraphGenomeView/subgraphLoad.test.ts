import { gfaTables } from '@jbrowse/bandage-core/gfa/gfaTables'
import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { types } from '@jbrowse/mobx-state-tree'

import { walkCutFor } from '../GfaTabixAdapter/walkCut.ts'
import { ggvSpec } from '../graphSpec/hostSpec'
import { hoverInRegion } from '../hoverSync/lgvHover'
import { legendSections } from './legendSections'
import { fakeRenderer } from './modelTestSupport'
import stateModelFactory from './viewModel'

import type { SubgraphCutOptions } from '../GetSubgraph'
import type {
  AbridgedCut,
  AbridgedWalk,
} from '@jbrowse/bandage-core/abridgedKey'
import type { GraphTables } from '@jbrowse/bandage-core/gfa/graphTables'
import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'
import type { readConfObject } from '@jbrowse/core/configuration'

interface MockAssembly {
  name: string
  aliases?: string[]
  initialized?: boolean
  getCanonicalRefName2?: (refName: string) => string
}

const mockRpcCall = vi.fn()
const mockSession = {
  tracks: [] as Record<string, unknown>[],
  rpcManager: { call: mockRpcCall },
  notify: vi.fn(),
  assemblyManager: {
    has: (_name: string) => false,
    get: (_name: string) => undefined as MockAssembly | undefined,
    waitForAssembly: undefined as
      | ((name: string) => Promise<MockAssembly | undefined>)
      | undefined,
    assemblyList: [] as { name: string; aliases: string[] }[],
  },
}

vi.mock('@jbrowse/core/util', () => ({
  getSession: () => mockSession,
  getContainingView: () => {
    throw new Error('no containing view found')
  },
  getContainingTrack: () => {
    throw new Error('not in a track')
  },
  getRpcSessionId: () => 'test',
  isSessionModelWithWidgets: () => false,
  parseLocString: () => ({}),
  getEnv: () => ({}),
  useWidthSetter: () => {},
  measureText: () => 0,
  IntervalTree: class {},
  getSnapshot: () => ({}),
  applySnapshot: () => {},
  objectHash: () => '',
}))

vi.mock(import('@jbrowse/core/configuration'), async importOriginal => ({
  ...(await importOriginal()),
  readConfObject: vi
    .fn<typeof readConfObject>()
    .mockImplementation(
      (obj: Record<string, unknown>, key?: unknown) => obj[String(key)],
    ),
}))

const mockReadFile = vi.hoisted(() => vi.fn())
vi.mock('@jbrowse/core/util/io', () => ({
  openLocation: () => ({ readFile: mockReadFile }),
}))

// pangenome_hprc's segments track once NA20809 haplotype 2 is loaded
const TRACK = {
  trackId: 'segments',
  assemblyNames: ['hg38', 'NA20809.2'],
  adapter: { type: 'GfaTabixAdapter' },
}

// A GRCh38 backbone s1, s3 and one NA20809#2 allele between them, which is what
// the adapter returns for a window on either assembly.
const GFA = [
  'H\tVN:Z:1.0',
  'S\ts1\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32000000\tSR:i:0',
  'S\ts3\t*\tLN:i:900\tSN:Z:GRCh38#0#chr6\tSO:i:32001100\tSR:i:0',
  'S\th1\t*\tLN:i:200\tSN:Z:NA20809#2#CM094351.1\tSO:i:31901000\tSR:i:1',
  'L\ts1\t+\th1\t+\t0M',
  'L\th1\t+\ts3\t+\t0M',
].join('\n')

const ON_HG38 = {
  refName: 'chr6',
  assemblyName: 'hg38',
  start: 32_000_000,
  end: 32_002_000,
}

const ON_NA20809 = {
  refName: 'CM094351.1',
  assemblyName: 'NA20809.2',
  start: 31_900_900,
  end: 31_901_300,
}

function createView(snapshot: Record<string, unknown> = {}) {
  return stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: { layout: { mode: 'anchored' } },
    ...snapshot,
  } as never)
}

async function cut(region: typeof ON_HG38, gfa = GFA) {
  mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
    method === 'GetSubgraph'
      ? Promise.resolve(gfa)
      : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createView({
    loadedTrackId: TRACK.trackId,
    loadedRegion: region,
  })
  await model.load()
  return model
}

// in a tree, as a session holds a view, so its reactions run
function attachedView(snapshot: Record<string, unknown> = {}) {
  return types.model({ view: stateModelFactory() }).create({
    view: {
      type: 'GraphGenomeView',
      spec: { layout: { mode: 'anchored' } },
      loadedTrackId: TRACK.trackId,
      loadedRegion: ON_HG38,
      ...snapshot,
    } as never,
  }).view
}

// whether the key names the charcoal the ramp paints off the reference
const keysOff = (model: ReturnType<typeof createView>) =>
  model.graphKey.some(section =>
    section.entries.some(entry => entry.key === 'off'),
  )

// the cut as the adapter hands it over, with what it left hollow
const cutOf = (tables: GraphTables, abridged?: AbridgedCut) =>
  walkCutFor(tables, { start: 32000000, end: 32001900 }, false, abridged)

const hollowWalk = (name: string, loadable = true): AbridgedWalk => ({
  name,
  bp: 200,
  fragmentBp: 200,
  haplotype: name.split('#').slice(0, 2).join('#'),
  status: loadable ? 'loadable' : 'tooLarge',
})

const abridgedOf = (
  walks: AbridgedWalk[],
  { read = [], ...more }: Partial<AbridgedCut> & { read?: string[] } = {},
): AbridgedCut => ({
  walks,
  haplotypes: 2,
  requested: [],
  unmatched: [],
  region: {
    refName: 'GRCh38#0#chr6',
    start: 32000000,
    end: 32001900,
    context: 1000,
    contained: false,
    attachBp: 65536,
  },
  replay: { read, windowOnly: [] },
  ...more,
})

const NA20809 = 'NA20809#2#CM094351.1'

function answerCutsWith(cut: unknown) {
  mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
    method === 'GetSubgraph'
      ? Promise.resolve(cut)
      : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
}

beforeEach(() => {
  mockRpcCall.mockReset()
  mockSession.tracks = [TRACK]
  mockSession.assemblyManager.has = () => false
  mockSession.assemblyManager.get = () => undefined
  mockSession.assemblyManager.waitForAssembly = undefined
  mockSession.assemblyManager.assemblyList = []
})

// R100k-02: none of the haplotypes asked for had a step in the window, and
// the drawing was the plain reference all of them matching it would draw
test('the key counts the haplotypes the cut was asked for that it holds no walk of', async () => {
  const tables = gfaTables(
    [
      GFA,
      'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
      'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
    ].join('\n'),
  )
  mockRpcCall.mockImplementation(
    (_sid: unknown, method: string, request: EngineRequest) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables))
        : method === 'GraphComputeLayout'
          ? layoutEngine(request)
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createView({
    loadedTrackId: TRACK.trackId,
    loadedRegion: ON_HG38,
    spec: {
      layout: { mode: 'anchored' },
      data: { haplotypes: ['NA20809#2', 'HG002#1', 'HG002#2'] },
    },
  })
  await model.load()
  model.startRenderingBackend(fakeRenderer())
  model.setWidth(800)
  expect(
    model.graphKey
      .flatMap(section => section.entries)
      .find(entry => entry.key === 'absent')?.text,
  ).toBe('2 of 3 haplotypes have no walk here')
})

test.each([
  ['can be loaded', true, 'length only: sequence not read yet'],
  ['cannot', false, 'length only: too large to read here'],
])(
  "the key's hollow row says whether a walk here %s, and counts the haplotypes with a hollow stretch under it",
  async (_, loadable, text) => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.nodes.placeholders = Uint8Array.from(tables.nodes.names, name =>
      name === 'h1' ? 1 : 0,
    )
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, request: EngineRequest) =>
        method === 'GetSubgraph'
          ? Promise.resolve(
              cutOf(tables, abridgedOf([hollowWalk(NA20809, loadable)])),
            )
          : method === 'GraphComputeLayout'
            ? layoutEngine(request)
            : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createView({
      loadedTrackId: TRACK.trackId,
      loadedRegion: ON_HG38,
      spec: { layout: { mode: 'anchored' }, transform: [] },
    })
    await model.load()
    model.startRenderingBackend(fakeRenderer())
    model.setWidth(800)
    const row = legendSections(model)
      .flatMap(section => section.rows)
      .find(row => row.key === 'not-shown')
    expect(row).toMatchObject({ label: text, under: '1 of 2 haplotypes' })
    expect(legendSections(model).map(section => section.testid)).not.toEqual(
      expect.arrayContaining(['graph-asked-legend', 'graph-missed-legend']),
    )
  },
)

// review 3: the note read the picker, so picking two others over a drawing
// cut for three said "2 of 2 haplotypes have no walk here" of a cut that
// never asked for them, and a stopped load kept it so
test('the note on haplotypes with no walk counts the ones the drawing on screen was cut for, while the picker asks for others, a cut for them is in flight and once it is stopped', async () => {
  const tables = gfaTables(
    [
      GFA,
      'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
      'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
    ].join('\n'),
  )
  mockRpcCall.mockImplementation(
    (_sid: unknown, method: string, request: EngineRequest) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables))
        : method === 'GraphComputeLayout'
          ? layoutEngine(request)
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const model = createView({
    loadedTrackId: TRACK.trackId,
    loadedRegion: ON_HG38,
    spec: {
      layout: { mode: 'anchored' },
      data: { haplotypes: ['NA20809#2', 'HG002#1', 'HG002#2'] },
    },
  })
  await model.load()
  model.startRenderingBackend(fakeRenderer())
  model.setWidth(800)
  const absent = () =>
    model.graphKey
      .flatMap(section => section.entries)
      .find(entry => entry.key === 'absent')?.text
  const drawn = '2 of 3 haplotypes have no walk here'
  expect(absent()).toBe(drawn)

  model.setSubgraphHaplotypes(['HG003#1', 'HG003#2'])
  expect(model.cutStale).toBe(true)
  expect(absent()).toBe(drawn)

  mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
    method === 'GetSubgraph'
      ? new Promise(() => {})
      : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  void model.load()
  expect(model.cutStale).toBe(false)
  expect(absent()).toBe(drawn)
  model.stopLoad()
  expect(model.nodeCount).toBe(3)
  expect(absent()).toBe(drawn)
})

// chr17:44-47 Mb on the HPRC demo: the track's 8 default haplotypes of the
// walk file's 463 drew "1 to 9 haplotypes" with nothing saying they were all
// that was read
test("the key says how many haplotypes the cut was chosen for, of the walk file's own list, and nothing when it read every one", async () => {
  const tables = gfaTables(
    [
      GFA,
      'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
      'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
    ].join('\n'),
  )
  mockRpcCall.mockImplementation(
    (_sid: unknown, method: string, request: EngineRequest) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables))
        : method === 'GraphComputeLayout'
          ? layoutEngine(request)
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
  )
  const loaded = async (spec: Record<string, unknown>) => {
    const model = createView({
      loadedTrackId: TRACK.trackId,
      loadedRegion: ON_HG38,
      spec: { layout: { mode: 'anchored' }, ...spec },
    })
    await model.load()
    model.startRenderingBackend(fakeRenderer())
    model.setWidth(800)
    return model
  }
  const chosen = (model: Awaited<ReturnType<typeof loaded>>) =>
    model.graphKey
      .flatMap(section => section.entries)
      .find(entry => entry.key === 'chosen')?.text
  const fileList = (n: number) =>
    Array.from({ length: n }, (_, i) => `HG${i}#1`)

  const some = await loaded({
    data: { haplotypes: ['NA20809#2', 'HG002#1', 'HG002#2'] },
  })
  // the reference's walk is drawn beside them, and named
  expect(chosen(some)).toBe('GRCh38 and 3 chosen haplotypes')
  for (const n of [5, 463]) {
    some.setHaplotypeNames(fileList(n))
    expect(chosen(some)).toBe(
      `GRCh38 and 3 chosen haplotypes of ${n} in the file`,
    )
  }
  some.setHaplotypeNames(undefined)
  expect(chosen(some)).toBe('GRCh38 and 3 chosen haplotypes')

  const every = await loaded({})
  every.setHaplotypeNames(fileList(463))
  expect(every.graphKey.flatMap(section => section.entries)).not.toEqual(
    expect.arrayContaining([expect.objectContaining({ key: 'chosen' })]),
  )
})

test('a cut on the reference draws', async () => {
  const model = await cut(ON_HG38)
  expect(model.error).toBeUndefined()
  expect(model.nodeCount).toBe(3)
})

// Framed on NA20809.2's contig, the anchored layouts, the colour ramp and every
// highlight would put GRCh38 coordinates on CM094351.1.
test('a cut on another assembly the track names is refused, naming the reference', async () => {
  const model = await cut(ON_NA20809)
  expect(String(model.error)).toMatch(/cut on its reference, hg38/)
  expect(model.hasGraph).toBe(false)
  expect(mockRpcCall).not.toHaveBeenCalled()
})

test("a track naming its reference by an alias of the region's assembly cuts it", async () => {
  mockSession.tracks = [{ ...TRACK, assemblyNames: ['GRCh38', 'NA20809.2'] }]
  const hg38 = { name: 'hg38', aliases: ['GRCh38'] }
  const known = (name: string) => name === 'hg38' || name === 'GRCh38'
  mockSession.assemblyManager.has = known
  mockSession.assemblyManager.get = name => (known(name) ? hg38 : undefined)
  const model = await cut(ON_HG38)
  expect(model.error).toBeUndefined()
  expect(model.nodeCount).toBe(3)
})

describe('a region named by aliases', () => {
  const ALIASED = { ...ON_HG38, assemblyName: 'GRCh38', refName: '6' }

  function sessionKnowsHg38(initialized = true) {
    const hg38: MockAssembly = {
      name: 'hg38',
      aliases: ['GRCh38'],
      initialized,
      getCanonicalRefName2: refName =>
        hg38.initialized && refName === '6' ? 'chr6' : refName,
    }
    const known = (name: string) => name === 'hg38' || name === 'GRCh38'
    mockSession.assemblyManager.has = known
    mockSession.assemblyManager.get = name => (known(name) ? hg38 : undefined)
    return hg38
  }

  function cutRegion() {
    return (mockRpcCall.mock.calls[0]![2] as { region: unknown }).region
  }

  test('is cut and kept by canonical names, so hover sync and pairing match', async () => {
    sessionKnowsHg38()
    const model = await cut(ALIASED)
    expect(model.error).toBeUndefined()
    expect(cutRegion()).toEqual(ON_HG38)
    expect(model.graphRegion).toEqual(ON_HG38)
    const hover = { refName: 'chr6', assemblyName: 'hg38', coord: 32_000_500 }
    expect(hoverInRegion(hover, model.graphRegion!)).toBe(true)
    expect(model.nodeLaunchTargets('s1+').reference?.assembly).toBe('hg38')
  })

  test('waits for its assembly to load before resolving the refName', async () => {
    const hg38 = sessionKnowsHg38(false)
    mockSession.assemblyManager.waitForAssembly = async () => {
      hg38.initialized = true
      return hg38
    }
    const model = await cut(ALIASED)
    expect(cutRegion()).toEqual(ON_HG38)
    expect(model.graphRegion).toEqual(ON_HG38)
  })
})

test('a cut that finds no segments is an error, not an empty graph', async () => {
  const model = await cut(ON_HG38, 'H\tVN:Z:1.0')
  expect(String(model.error)).toMatch(/No graph segments/)
  expect(model.hasGraph).toBe(false)
})

describe('overlapping cuts', () => {
  const TWO_NODES = [
    'H\tVN:Z:1.0',
    'S\ta1\t*\tLN:i:10\tSN:Z:GRCh38#0#chr6\tSO:i:100\tSR:i:0',
    'S\ta2\t*\tLN:i:10\tSN:Z:GRCh38#0#chr6\tSO:i:110\tSR:i:0',
    'L\ta1\t+\ta2\t+\t0M',
  ].join('\n')
  const THREE_NODES = [
    'H\tVN:Z:1.0',
    'S\tb1\t*\tLN:i:10\tSN:Z:GRCh38#0#chr6\tSO:i:100\tSR:i:0',
    'S\tb2\t*\tLN:i:10\tSN:Z:GRCh38#0#chr6\tSO:i:110\tSR:i:0',
    'S\tb3\t*\tLN:i:10\tSN:Z:GRCh38#0#chr6\tSO:i:120\tSR:i:0',
    'L\tb1\t+\tb2\t+\t0M',
    'L\tb2\t+\tb3\t+\t0M',
  ].join('\n')

  // Two re-cuts in flight at once, the way two quick changes in the settings
  // dialog leave them, each answered when the test says.
  function twoCuts() {
    const pending: ((gfa: string) => void)[] = []
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? new Promise<string>(resolve => {
            pending.push(resolve)
          })
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createView({
      loadedTrackId: TRACK.trackId,
      loadedRegion: { ...ON_HG38, start: 0, end: 200 },
    })
    const first = model.load()
    const second = model.load()
    return { model, pending, first, second }
  }

  test('the later cut wins when the earlier one finishes last', async () => {
    const { model, pending, first, second } = twoCuts()
    pending[1]!(THREE_NODES)
    await second
    pending[0]!(TWO_NODES)
    await first
    expect(model.nodeCount).toBe(3)
  })

  test('the spinner stays up until the live cut lands', async () => {
    const { model, pending, first, second } = twoCuts()
    pending[0]!(TWO_NODES)
    await first
    expect(model.isLoading).toBe(true)
    pending[1]!(THREE_NODES)
    await second
    expect(model.isLoading).toBe(false)
    expect(model.nodeCount).toBe(3)
  })
})

describe('canceling and retrying', () => {
  function pendingCuts() {
    const pending: ((gfa: string) => void)[] = []
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? new Promise<string>(resolve => {
            pending.push(resolve)
          })
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    return pending
  }

  function cutSignal(index: number) {
    return (mockRpcCall.mock.calls[index]![2] as { signal: AbortSignal }).signal
  }

  function launchedView() {
    return createView({ loadedTrackId: TRACK.trackId, loadedRegion: ON_HG38 })
  }

  test('canceling a first cut aborts it, and its late answer never lands', async () => {
    const pending = pendingCuts()
    const model = launchedView()
    const load = model.load()
    expect(model.canCancelLoad).toBe(true)

    model.cancelLoad()
    expect(cutSignal(0).aborted).toBe(true)
    expect(model.isLoading).toBe(false)
    expect(model.loadCanceled).toBe(true)

    pending[0]!(GFA)
    await load
    expect(model.hasGraph).toBe(false)
    expect(model.error).toBeUndefined()
  })

  test('retry cuts the same region again', async () => {
    pendingCuts()
    const model = launchedView()
    void model.load()
    model.cancelLoad()

    mockRpcCall.mockResolvedValue(GFA)
    model.retryLoad()
    expect(model.loadCanceled).toBe(false)
    await vi.waitFor(() => {
      expect(model.nodeCount).toBe(3)
    })
  })

  test('loading a haplotype in full cuts again with it after those the spec states, within the most nodes the view draws', async () => {
    answerCutsWith(GFA)
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    expect(mockRpcCall.mock.calls.at(-1)?.[2]).toMatchObject({
      opts: { unabridged: 'auto', nodeLimit: 20_000 },
    })
    mockRpcCall.mockClear()
    model.loadInFull('HG002#1')
    model.loadInFull('HG002#1')
    expect(model.unabridged).toEqual(['HG002#1'])
    await vi.waitFor(() => {
      expect(mockRpcCall).toHaveBeenCalledTimes(1)
    })
    expect(mockRpcCall.mock.calls[0]?.[2]).toMatchObject({
      opts: { unabridged: ['HG002#1'] },
    })
    model.loadInFull('HG002#2')
    expect(model.unabridged).toEqual(['HG002#1', 'HG002#2'])
  })

  test('a haplotype taken off the list leaves the others, the last one leaves as many as fit, and every haplotype goes back to that too', async () => {
    answerCutsWith(GFA)
    const model = attachedView({
      spec: { data: { unabridged: ['HG002#1', 'HG002#2'] } },
    })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    model.showLengthOnly('HG002#1')
    expect(model.unabridged).toEqual(['HG002#2'])
    model.showLengthOnly('HG002#2')
    expect(model.statedSpec.data?.unabridged).toBeUndefined()
    model.loadAllInFull()
    expect(model.unabridged).toBe('all')
    expect(model.askedInFullChips).toEqual([
      {
        text: 'every haplotype',
        remove: 'Read as many haplotypes in full as fit',
      },
    ])
    model.showLengthOnly()
    expect(model.unabridged).toBe('auto')
  })

  test('a Load under every haplotype asks for that haplotype in their place, and one under none reads it with no others, until it is taken off again', async () => {
    answerCutsWith(GFA)
    const every = attachedView({ spec: { data: { unabridged: 'all' } } })
    await vi.waitFor(() => {
      expect(every.hasGraph).toBe(true)
    })
    every.loadInFull('HG002#1')
    expect(every.unabridged).toEqual(['HG002#1'])
    const none = attachedView({ spec: { data: { unabridged: 'none' } } })
    await vi.waitFor(() => {
      expect(none.hasGraph).toBe(true)
    })
    expect(
      mockRpcCall.mock.calls.findLast(
        ([, method]) => method === 'GetSubgraph',
      )?.[2],
    ).toMatchObject({ opts: { unabridged: 'none' } })
    none.loadInFull('HG002#1')
    expect(none.unabridged).toEqual({ only: ['HG002#1'] })
    none.showLengthOnly('HG002#1')
    expect(none.unabridged).toBe('none')
  })

  test.each([
    ['a list', ['NA20809'], ['HG002#1', 'NA20809'], ['NA20809', 'HG002#1']],
    [
      'a list read with no others',
      { only: ['NA20809'] },
      { only: ['HG002#1', 'NA20809'] },
      { only: ['NA20809', 'HG002#1'] },
    ],
  ])(
    'a Load of a haplotype the others left no room for puts it first in %s, where one after the names that fill the room is missed, and a Load of one not read yet puts it last',
    async (_, unabridged, first, last) => {
      const cutLeaving = (status: 'crowded' | 'loadable') =>
        cutOf(
          gfaTables(GFA),
          abridgedOf([{ ...hollowWalk('HG002#1#chr1'), status }], {
            requested: ['NA20809'],
          }),
        )
      for (const [status, asked] of [
        ['crowded', first],
        ['loadable', last],
      ] as const) {
        answerCutsWith(cutLeaving(status))
        const model = attachedView({ spec: { data: { unabridged } } })
        await vi.waitFor(() => {
          expect(model.hollowHaplotypes).toMatchObject([
            { haplotype: 'HG002#1', status, named: false },
          ])
        })
        model.loadInFull('HG002#1')
        expect(model.unabridged).toEqual(asked)
      }
    },
  )

  test('a name asked for in full that matches no haplotype of the cut is listed as not matching, with a × and one sentence on how to name one', async () => {
    answerCutsWith(
      cutOf(
        gfaTables(GFA),
        abridgedOf([hollowWalk(NA20809)], {
          requested: ['Nope', 'NA20809'],
          unmatched: ['Nope'],
        }),
      ),
    )
    const model = attachedView({
      spec: { data: { unabridged: ['Nope', 'NA20809'] } },
    })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    expect(model.askedInFullChips).toEqual([
      {
        name: 'Nope',
        text: 'Nope (no match here)',
        remove: 'Show Nope as length only again',
      },
      {
        name: 'NA20809',
        text: 'NA20809',
        remove: 'Show NA20809 as length only again',
      },
    ])
    const note =
      'No haplotype here matches Nope. Name a sample, such as NA20809, a haplotype, such as NA20809#2, or a sequence, such as NA20809#2#CM094351.1.'
    expect(model.unmatchedNote).toBe(note)
    expect(
      legendSections(model)
        .find(section => section.testid === 'graph-missed-legend')
        ?.rows.map(row => row.label),
    ).toEqual([note])
    model.showLengthOnly('Nope')
    expect(model.unabridged).toEqual(['NA20809'])
  })

  test('the sentence on a name that matches no haplotype keeps its examples from one cut to the next, whichever walk the next cut lists first', async () => {
    const cutListing = (...names: string[]) =>
      cutOf(
        gfaTables(GFA),
        abridgedOf(
          names.map(name => hollowWalk(name)),
          { requested: ['Nope'], unmatched: ['Nope'] },
        ),
      )
    answerCutsWith(cutListing(NA20809, 'HG002#1#chr1'))
    const model = attachedView({ spec: { data: { unabridged: ['Nope'] } } })
    await vi.waitFor(() => {
      expect(model.unmatchedNote).toMatch(/such as HG002#1#chr1\.$/)
    })
    const first = model.unmatchedNote
    answerCutsWith(cutListing('HG002#1#chr1', NA20809))
    const drawn = model.abridged
    model.loadInFull('HG002#1')
    await vi.waitFor(() => {
      expect(model.abridged).not.toBe(drawn)
      expect(model.isLoading).toBe(false)
    })
    expect(model.unmatchedNote).toBe(first)
  })

  test('a graph that replaces the one laid out waits for its own layout, so the drawing on screen stays whole until then and the key goes on counting the cut it draws', async () => {
    const tables = gfaTables(GFA)
    const layouts: (() => void)[] = []
    mockRpcCall.mockImplementation(
      (
        _sid: unknown,
        method: string,
        request: EngineRequest & { opts?: SubgraphCutOptions },
      ) =>
        method === 'GetSubgraph'
          ? Promise.resolve(
              cutOf(
                tables,
                typeof request.opts?.unabridged === 'object'
                  ? abridgedOf([], { read: ['HG002#1#chr1'] })
                  : abridgedOf([hollowWalk('HG002#1#chr1')]),
              ),
            )
          : method === 'GraphComputeLayout'
            ? new Promise(resolve => {
                layouts.push(() => {
                  resolve(layoutEngine(request))
                })
              })
            : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView({ spec: { layout: { mode: 'force' } } })
    await vi.waitFor(() => {
      expect(layouts).toHaveLength(1)
    })
    expect(model.awaitsLayout).toBe(false)
    layouts[0]!()
    await vi.waitFor(() => {
      expect(model.isLoading).toBe(false)
    })
    const drawn = model.graph
    model.loadInFull('HG002#1')
    await vi.waitFor(() => {
      expect(layouts).toHaveLength(2)
    })
    expect(model.graph).not.toBe(drawn)
    expect(model.laidOutGraph).toBe(drawn)
    expect(model.awaitsLayout).toBe(true)
    expect(model.abridged?.replay.read).toEqual(['HG002#1#chr1'])
    expect(model.drawnAbridged?.replay.read).toEqual([])
    layouts[1]!()
    await vi.waitFor(() => {
      expect(model.isLoading).toBe(false)
    })
    expect(model.awaitsLayout).toBe(false)
    expect(model.drawnAbridged).toBe(model.abridged)
  })

  test('a cut refused as too large says to open a smaller region in a view of its own, which no zoom cuts again', async () => {
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.reject(
            Object.assign(
              new Error(
                'Zoom in to about 13.9Kbp, or choose fewer haplotypes, to see the graph',
              ),
              { name: 'NodeLimitError', regionTooLarge: true, fitsBp: 13_932 },
            ),
          )
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView()
    await vi.waitFor(() => {
      expect(String(model.error)).toBe(
        'NodeLimitError: Open a region of about 13 kb or smaller to see the graph.',
      )
    })
  })

  // each cut by what it was asked to read in full: a list, or as many as fit
  function answerCutsBy(
    asked: (tables: GraphTables) => unknown,
    fitted: (tables: GraphTables) => unknown,
  ) {
    const tables = gfaTables(GFA)
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, args: { opts: SubgraphCutOptions }) =>
        method === 'GetSubgraph'
          ? Promise.resolve(
              typeof args.opts.unabridged === 'object'
                ? asked(tables)
                : fitted(tables),
            )
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
  }

  test('a haplotype asked for in full that does not fit keeps the drawing: a notice says so once, and the key goes on saying it beside the list', async () => {
    answerCutsBy(
      tables =>
        cutOf(
          tables,
          abridgedOf(
            [
              {
                ...hollowWalk('HG002#1#chr1', false),
                requestedAs: 'HG002#1',
                advice: { fitsBp: 9000, zoomHelps: true },
              },
            ],
            {
              requested: ['HG002#1'],
              advice: { fitsBp: 12_000, zoomHelps: true },
            },
          ),
        ),
      tables => cutOf(tables, abridgedOf([hollowWalk('HG002#1#chr1')])),
    )
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    expect(model.missedNote).toBeUndefined()
    expect(legendSections(model).map(section => section.testid)).not.toContain(
      'graph-missed-legend',
    )
    mockSession.notify.mockClear()
    model.loadInFull('HG002#1')
    const note =
      'HG002#1 is too large to read in full here, so it stays length only. Open a region of about 12 kb or smaller to read it.'
    await vi.waitFor(() => {
      expect(model.missedNote).toBe(note)
    })
    expect(model.hasGraph).toBe(true)
    expect(model.error).toBeUndefined()
    expect(model.unabridged).toEqual(['HG002#1'])
    expect(mockSession.notify).toHaveBeenCalledTimes(1)
    expect(mockSession.notify).toHaveBeenCalledWith(note, 'warning')
    const rows = legendSections(model).flatMap(section => section.rows)
    expect(rows.map(row => row.label)).toEqual(
      expect.arrayContaining([
        note,
        'Always read in full: HG002#1 (too large here)',
      ]),
    )
    expect(model.hollowHaplotype('HG002#1#chr1')).toMatchObject({
      status: 'tooLarge',
      advice: { fitsBp: 9000, zoomHelps: true },
    })
  })

  test('a load says Loading while the drawing stays, through every stage of the load and with no ellipsis of its own before the one the status line draws, and as it lands that the haplotype is read in full and how many it pushed out', async () => {
    const landed: (() => void)[] = []
    answerCutsBy(
      tables =>
        new Promise(resolve => {
          landed.push(() => {
            resolve(
              cutOf(
                tables,
                abridgedOf([hollowWalk(NA20809)], { read: ['HG002#1#chr1'] }),
              ),
            )
          })
        }),
      tables =>
        cutOf(
          tables,
          abridgedOf([hollowWalk('HG002#1#chr1')], { read: [NA20809] }),
        ),
    )
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
      expect(model.isLoading).toBe(false)
    })
    mockSession.notify.mockClear()
    const drawn = model.graph
    model.loadInFull('HG002#1')
    await vi.waitFor(() => {
      expect(landed).toHaveLength(1)
    })
    expect(model.statusMessage).toBe('Loading HG002#1')
    expect(model.graph).toBe(drawn)
    model.setStatusMessage('Computing layout')
    expect(model.statusMessage).toBe('Loading HG002#1')
    landed[0]!()
    await vi.waitFor(() => {
      expect(mockSession.notify).toHaveBeenCalledWith(
        'Loaded HG002#1 in full. To make room, 1 other haplotype is length only now',
        'success',
      )
    })
    expect(model.loadingInFull).toBeUndefined()
    expect(model.missedNote).toBeUndefined()
  })

  describe('a Load of one haplotype that never lands', () => {
    async function loadingView(spec: Record<string, unknown> = {}) {
      const cut = cutOf(
        gfaTables(GFA),
        abridgedOf([hollowWalk('HG002#1#chr1')], { read: [NA20809] }),
      )
      answerCutsWith(cut)
      const model = attachedView(spec)
      await vi.waitFor(() => {
        expect(model.hasGraph).toBe(true)
        expect(model.isLoading).toBe(false)
      })
      const pending = pendingCuts()
      model.loadInFull('HG002#1')
      await vi.waitFor(() => {
        expect(pending).toHaveLength(1)
      })
      expect(model.statusMessage).toBe('Loading HG002#1')
      return model
    }

    // the next file opened in the view said it was loading HG002#1 throughout
    test('is no longer said once the graph is closed', async () => {
      const model = await loadingView()
      model.clearGraph()
      expect(model.loadingInFull).toBeUndefined()
      model.setStatusMessage('Reading file')
      expect(model.statusMessage).toBe('Reading file')
    })

    // the haplotype's own Load button stayed disabled
    test('is no longer said once it is stopped', async () => {
      const model = await loadingView()
      model.stopLoad()
      expect(model.loadingInFull).toBeUndefined()
    })
  })

  test('a Load whose layout a change of setting replaces is said to be done, since its cut is drawn', async () => {
    const hollow = abridgedOf([hollowWalk('HG002#1#chr1')], { read: [NA20809] })
    const full = abridgedOf([], { read: [NA20809, 'HG002#1'] })
    let cuts = 0
    const layouts: (() => void)[] = []
    mockRpcCall.mockImplementation(
      (_sid: unknown, method: string, request: EngineRequest) =>
        method === 'GetSubgraph'
          ? Promise.resolve(cutOf(gfaTables(GFA), cuts++ === 0 ? hollow : full))
          : new Promise(resolve => {
              layouts.push(() => {
                resolve(layoutEngine(request))
              })
            }),
    )
    const model = attachedView({ spec: { layout: { mode: 'force' } } })
    await vi.waitFor(() => {
      expect(layouts).toHaveLength(1)
    })
    layouts[0]!()
    await vi.waitFor(() => {
      expect(model.isLoading).toBe(false)
    })
    mockSession.notify.mockClear()
    model.loadInFull('HG002#1')
    await vi.waitFor(() => {
      expect(layouts).toHaveLength(2)
    })
    expect(model.loadingInFull).toBe('HG002#1')
    model.setLayoutQuality(3)
    await vi.waitFor(() => {
      expect(layouts).toHaveLength(3)
    })
    layouts[1]!()
    layouts[2]!()
    await vi.waitFor(() => {
      expect(model.loadingInFull).toBeUndefined()
    })
    expect(mockSession.notify).toHaveBeenCalledTimes(1)
  })

  test('a window too large to draw is cut once, with the most nodes the view draws for the reader to keep to, and is not read again with no walk in full', async () => {
    answerCutsWith(cutOf(gfaTables(GFA), abridgedOf([], { read: [NA20809] })))
    const model = attachedView({ spec: { data: { limits: { nodes: 2 } } } })
    await vi.waitFor(() => {
      expect(String(model.error)).toMatch(/Graph too large to draw: 3 nodes/)
    })
    expect(
      mockRpcCall.mock.calls
        .filter(([, method]) => method === 'GetSubgraph')
        .map(call => (call[2] as { opts: SubgraphCutOptions }).opts),
    ).toMatchObject([{ unabridged: 'auto', nodeLimit: 2 }])
  })

  test('lifting a walk through a run not fetched cuts again with its name first on the list the reader takes, and the spec is left as it was', async () => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.nodes.placeholders = Uint8Array.from(tables.nodes.names, name =>
      name === 'h1' ? 1 : 0,
    )
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables, abridgedOf([hollowWalk(NA20809)])))
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    model.liftWalks(['GRCh38#0#chr6'])
    expect(model.walksWanted).toEqual([])
    mockRpcCall.mockClear()
    model.liftWalks(['GRCh38#0#chr6', 'NA20809#2#CM094351.1'])
    expect(model.walksWanted).toEqual(['NA20809#2#CM094351.1'])
    expect(model.statedSpec.data?.unabridged).toBeUndefined()
    await vi.waitFor(() => {
      expect(mockRpcCall).toHaveBeenCalledTimes(1)
    })
    expect(mockRpcCall.mock.calls[0]?.[2]).toMatchObject({
      opts: { unabridged: ['NA20809#2#CM094351.1'] },
    })
  })

  test('lifting a walk through a run not fetched under a spec that reads none cuts again reading that walk and no other, and the spec is left as it was', async () => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.nodes.placeholders = Uint8Array.from(tables.nodes.names, name =>
      name === 'h1' ? 1 : 0,
    )
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables, abridgedOf([hollowWalk(NA20809)])))
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView({ spec: { data: { unabridged: 'none' } } })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    model.liftWalks(['GRCh38#0#chr6'])
    expect(model.walksWanted).toEqual([])
    mockRpcCall.mockClear()
    model.liftWalks(['GRCh38#0#chr6', 'NA20809#2#CM094351.1'])
    expect(model.walksWanted).toEqual(['NA20809#2#CM094351.1'])
    expect(model.statedSpec.data?.unabridged).toBe('none')
    await vi.waitFor(() => {
      expect(mockRpcCall).toHaveBeenCalledTimes(1)
    })
    expect(mockRpcCall.mock.calls[0]?.[2]).toMatchObject({
      opts: { unabridged: { only: ['NA20809#2#CM094351.1'] } },
    })
  })

  test('lifting a walk whose steps not fetched lie past the window cuts nothing again, since the cut draws it exactly', async () => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.walks.abridgedSteps = Float64Array.from([Number.NaN, 40])
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables))
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    mockRpcCall.mockClear()
    model.liftWalks(['GRCh38#0#chr6', 'NA20809#2#CM094351.1'])
    expect(model.walksWanted).toEqual([])
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  test('picking a sample in walk rows fetches nothing, since its bar is drawn the same', async () => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.walks.abridgedSteps = Float64Array.from([Number.NaN, 40])
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(tables)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView({ spec: { layout: { mode: 'walkrows' } } })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    mockRpcCall.mockClear()
    model.setWalkRowSamples(['NA20809'])
    expect(model.walksWanted).toEqual([])
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  test('a tube map over walks a cut left hollow draws that cut: the cut already read as many walks in full as fit, and the spec is left as it was', async () => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.nodes.placeholders = Uint8Array.from(tables.nodes.names, name =>
      name === 'h1' ? 1 : 0,
    )
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(cutOf(tables, abridgedOf([hollowWalk(NA20809)])))
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView({ spec: { layout: { mode: 'tubemap' } } })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
      expect(model.isLoading).toBe(false)
    })
    const cuts = mockRpcCall.mock.calls.filter(
      ([, method]) => method === 'GetSubgraph',
    )
    expect(cuts).toHaveLength(1)
    expect(cuts[0]?.[2]).toMatchObject({ opts: { unabridged: 'auto' } })
    expect(model.abridged?.walks.map(walk => walk.name)).toEqual([NA20809])
    expect(model.walksWanted).toEqual([])
    expect(model.statedSpec.data?.unabridged).toBeUndefined()
  })

  test('turning on ribbons in walk rows reads the routes of the rows they would leave out', async () => {
    const tables = gfaTables(
      [
        GFA,
        'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
        'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
      ].join('\n'),
    )
    tables.nodes.placeholders = Uint8Array.from(tables.nodes.names, name =>
      name === 'h1' ? 1 : 0,
    )
    tables.walks.abridgedSteps = Float64Array.from([Number.NaN, 40])
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve({
            ...tables,
            abridged: abridgedOf([hollowWalk(NA20809)]),
          })
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = attachedView({ spec: { layout: { mode: 'walkrows' } } })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    expect(model.walksWanted).toEqual([])
    model.setShown(['rows', 'ribbons'], true)
    expect(model.walksWanted).toEqual(['NA20809#2#CM094351.1'])
    expect(model.statedSpec.data?.unabridged).toBeUndefined()
  })

  test('a cut option changed on a drawn view cuts again with it', async () => {
    answerCutsWith(GFA)
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    mockRpcCall.mockClear()
    model.setSubgraphHaplotypes(['NA20809'])
    model.setSubgraphHaplotypes(['NA20809'])
    expect(mockRpcCall).toHaveBeenCalledTimes(1)
    expect(mockRpcCall.mock.calls[0]?.[2]).toMatchObject({
      opts: { haplotypes: ['NA20809'] },
    })
  })

  test('a sample filter over whole walks fetches nothing', async () => {
    answerCutsWith(
      gfaTables(
        [
          GFA,
          'W\tGRCh38\t0\tchr6\t32000000\t32001900\t>s1>s3',
          'W\tNA20809\t2\tCM094351.1\t31900800\t31903000\t>s1>h1>s3',
        ].join('\n'),
      ),
    )
    const model = attachedView({ spec: { layout: { mode: 'walkrows' } } })
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    mockRpcCall.mockClear()
    model.setWalkRowSamples(['NA20809'])
    expect(mockRpcCall).not.toHaveBeenCalled()
  })

  test('a layout change that changes the cut cuts once', async () => {
    answerCutsWith(GFA)
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    mockRpcCall.mockClear()
    void model.switchLayout('walkrows')
    expect(mockRpcCall).toHaveBeenCalledTimes(1)
    expect(mockRpcCall.mock.calls[0]?.[2]).toMatchObject({
      opts: { walkRows: true },
    })
  })

  test('closing the graph forgets the walks it read in full by name', async () => {
    answerCutsWith(GFA)
    const model = attachedView()
    await vi.waitFor(() => {
      expect(model.hasGraph).toBe(true)
    })
    model.loadInFull('HG002#1')
    model.clearGraph()
    expect(model.unabridged).toBe('auto')
  })

  test('a newer cut aborts the one it replaces', () => {
    pendingCuts()
    const model = launchedView()
    void model.load()
    void model.load()
    expect(cutSignal(0).aborted).toBe(true)
    expect(cutSignal(1).aborted).toBe(false)
  })

  test('a reload over a drawn graph cannot be canceled', async () => {
    const model = await cut(ON_HG38)
    pendingCuts()
    void model.load()
    expect(model.canCancelLoad).toBe(false)

    model.cancelLoad()
    expect(model.isLoading).toBe(true)
    expect(model.nodeCount).toBe(3)
  })

  test('a stored track the session no longer has is reported', async () => {
    mockSession.tracks = []
    const model = launchedView()
    await model.load()
    expect(String(model.error)).toMatch(/"segments", is not in this session/)
    expect(model.canRetryLoad).toBe(true)
    expect(mockRpcCall).not.toHaveBeenCalled()
  })
})

describe('reads', () => {
  const READS_TRACK = {
    trackId: 'gbz',
    assemblyNames: ['hg38'],
    adapter: { type: 'GbzBaseSyntenyAdapter', reads: 'reads.gaf.gz' },
  }
  const PATHS = [
    'H\tVN:Z:1.0',
    'S\t1\tACGT',
    'S\t2\tA',
    'S\t3\tG',
    'S\t4\tTTGCA',
    'L\t1\t+\t2\t+\t0M',
    'L\t1\t+\t3\t+\t0M',
    'L\t2\t+\t4\t+\t0M',
    'L\t3\t+\t4\t+\t0M',
    'P\thg38\t1+,2+,4+\t*',
    'P\talt\t1+,3+,4+\t*',
  ].join('\n')
  const READ = {
    name: 'r1',
    queryLength: 7,
    queryStart: 0,
    queryEnd: 7,
    strand: '+',
    path: [
      { name: '1', strand: '+' },
      { name: '3', strand: '+' },
      { name: '4', strand: '+' },
    ],
    pathLength: 10,
    pathStart: 1,
    pathEnd: 8,
    matches: 7,
    blockLength: 7,
    mappingQuality: 60,
    secondary: false,
  }

  async function cutWithReads(
    reads: () => Promise<unknown>,
    gfa = PATHS,
    mode = 'tubemap',
  ) {
    mockSession.tracks = [READS_TRACK]
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(gfa)
        : method === 'GetGraphReads'
          ? reads()
          : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createView({
      spec: { layout: { mode } },
      loadedTrackId: READS_TRACK.trackId,
      loadedRegion: ON_HG38,
    })
    await model.load()
    return model
  }

  test('a track naming reads fetches them over the cut before its layout', async () => {
    const model = await cutWithReads(() =>
      Promise.resolve({ records: [READ], total: 3 }),
    )
    expect(model.error).toBeUndefined()
    const [, method, args] = mockRpcCall.mock.calls.find(
      ([, m]) => m === 'GetGraphReads',
    )!
    expect(method).toBe('GetGraphReads')
    expect((args as { nodeNames: string[] }).nodeNames.sort()).toEqual([
      '1',
      '2',
      '3',
      '4',
    ])
    expect(model.graph?.reads).toEqual([READ])
    expect(model.readsShown).toEqual({ shown: 1, total: 3 })
    expect(model.layoutResult?.tubeMap?.layout.reads).toHaveLength(1)
    // the reads take the reds and blues, so the boxes stay clear
    model.setNodeColor('position')
    expect(model.drawnColorPreset?.value).toBe('uniform')
    expect(model.tubeMapNodeColors).toBeUndefined()
    expect(model.colorSchemeLock?.value).toBe('By strand')
  })

  test('a track naming reads cuts outside a tube map as one without, and fetches them on a switch into one', async () => {
    const model = await cutWithReads(
      () => Promise.resolve({ records: [READ], total: 1 }),
      PATHS,
      'force',
    )
    const methods = () => mockRpcCall.mock.calls.map(([, m]) => m as string)
    expect(methods()).not.toContain('GetGraphReads')
    expect(model.graph?.reads).toBeUndefined()
    await model.switchLayout('tubemap')
    await vi.waitFor(() => {
      expect(model.graph?.reads).toEqual([READ])
    })
    expect(methods()).toContain('GetGraphReads')
    expect(model.layoutResult?.tubeMap?.layout.reads).toHaveLength(1)
  })

  // the panels draw no reads, so the boxes take the scheme picked
  test('a tube map split into panels colours its boxes beside reads', async () => {
    const model = await cutWithReads(
      () => Promise.resolve({ records: [READ], total: 1 }),
      PATHS.replace('P\talt', 'P\tA#1#c').concat('\nP\tB#1#c\t1+,2+,4+\t*'),
    )
    expect(model.tubeMapReads).toBe(true)
    model.setFacet('sample')
    await model.recomputeLayout()
    model.setNodeColor('position')
    expect(model.layoutResult?.tubeMapPanels).toHaveLength(2)
    expect(model.tubeMapReads).toBe(false)
    expect(model.colorSchemeLock).toBeUndefined()
    expect(model.drawnColorPreset?.value).toBe('position')
  })

  const LONG = 'ACGT'.repeat(100)

  async function splitBySample(gfa: string) {
    const model = await cutWithReads(
      () => Promise.resolve({ records: [], total: 0 }),
      gfa,
    )
    model.setWidth(800)
    const whole = model.tubeMapKeys.backwards
    model.setFacet('sample')
    await model.recomputeLayout()
    expect(model.layoutResult?.tubeMapPanels?.length).toBeGreaterThan(1)
    return { whole, split: model.tubeMapKeys.backwards }
  }

  test('a tube map split into panels keys the heads a walk running a reference node backwards draws in its panel', async () => {
    const shown = await splitBySample(
      PATHS.replace('P\talt', 'P\tA#1#c')
        .replace('S\t2\tA', `S\t2\t${LONG}`)
        .concat(
          '\nL\t1\t+\t2\t-\t0M\nL\t2\t-\t4\t+\t0M\nP\tB#1#c\t1+,2-,4+\t*',
        ),
    )
    expect(shown).toEqual({ whole: true, split: true })
  })

  test('a tube map with its arrows switched off keys no heads', async () => {
    const model = await cutWithReads(
      () => Promise.resolve({ records: [], total: 0 }),
      PATHS.replace('P\talt', 'P\tA#1#c')
        .replace('S\t2\tA', `S\t2\t${LONG}`)
        .concat(
          '\nL\t1\t+\t2\t-\t0M\nL\t2\t-\t4\t+\t0M\nP\tB#1#c\t1+,2-,4+\t*',
        ),
    )
    model.setWidth(800)
    expect(model.tubeArrows).toBe(true)
    expect(model.tubeMapKeys.backwards).toBe(true)
    model.setTubeArrows(false)
    await model.recomputeLayout()
    expect(model.tubeArrows).toBe(false)
    expect(model.statedSpec.tubes?.arrows).toEqual({ show: false })
    expect(model.tubeMapKeys.backwards).toBe(false)
    model.setTubeArrows(true)
    expect(model.statedSpec.tubes?.arrows).toBeUndefined()
  })

  // the whole map turns node 3 round for the two walks that read it backwards,
  // so the third runs it right to left; each panel lays its walk out alone
  test("a tube map split into panels keys the heads its panels draw, not the whole map's", async () => {
    const shown = await splitBySample(
      PATHS.replace('P\talt\t1+,3+,4+', 'P\tA#1#c\t1+,3-,4+')
        .replace('S\t3\tG', `S\t3\t${LONG}`)
        .concat(
          '\nL\t1\t+\t3\t-\t0M\nL\t3\t-\t4\t+\t0M',
          '\nP\tB#1#c\t1+,3-,4+\t*\nP\tC#1#c\t1+,3+,4+\t*',
        ),
    )
    expect(shown).toEqual({ whole: true, split: false })
  })

  // the reads take the reds and blues, so the tubes keep their greys, which
  // the key names walk by walk
  test('beside reads a tube colour column leaves the key naming each walk', async () => {
    const model = await cutWithReads(() =>
      Promise.resolve({ records: [READ], total: 1 }),
    )
    mockSession.tracks = [
      {
        ...READS_TRACK,
        adapter: {
          ...READS_TRACK.adapter,
          samplesTsvLocation: {
            uri: 'samples.tsv',
            locationType: 'UriLocation',
          },
        },
      },
    ]
    mockReadFile.mockResolvedValue('name\tpopulation\nalt\tYRI\n')
    await model.loadWalkRowSampleTable()
    model.setTubeMapColorBy('population')
    expect(model.tubeMapColoring?.field).toBe('population')
    expect(model.tubeMapKeys.values).toBeUndefined()
    expect(model.pathLegend.map(e => [e.name, e.color])).toEqual([
      ['hg38', model.tubeMapTubeColors![0]],
      ['alt', model.tubeMapTubeColors![1]],
    ])
  })

  // A tube map draws the window alone, so its ramp key speaks for its boxes:
  // h0 is an allele before the window that the tube map trims away
  test("a tube map's ramp key names no node the window trimmed away", async () => {
    const OUTSIDE = [
      'H\tVN:Z:1.0',
      'S\ts0\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:31999000\tSR:i:0',
      'S\th0\t*\tLN:i:50\tSN:Z:NA20809#2#CM094351.1\tSO:i:31900000\tSR:i:1',
      'S\ts1\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32000000\tSR:i:0',
      'S\ts2\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32001000\tSR:i:0',
      'L\ts0\t+\th0\t+\t0M',
      'L\th0\t+\ts1\t+\t0M',
      'L\ts0\t+\ts1\t+\t0M',
      'L\ts1\t+\ts2\t+\t0M',
      'P\tref\ts0+,s1+,s2+\t*',
      'P\talt\ts0+,h0+,s1+,s2+\t*',
    ].join('\n')
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(OUTSIDE)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createView({
      spec: {
        layout: { mode: 'tubemap' },
        nodes: { encoding: { color: { field: 'position' } } },
      },
      loadedTrackId: TRACK.trackId,
      loadedRegion: ON_HG38,
    })
    await model.load()

    const drawn = model.tubeMapPicture!.nodes.map(n => n.name)
    const h0 = model.graph!.nodes.find(n => n.name === 'h0')!
    expect(drawn).not.toContain(h0.id)
    expect(keysOff(model)).toBe(false)
  })

  // a chain of six alleles runs past the flanking walk's reach, which once
  // keyed its middle as a second, lighter grey
  const DEEP = [
    'H\tVN:Z:1.0',
    'S\ts0\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32000000\tSR:i:0',
    'S\ts1\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32001000\tSR:i:0',
    ...Array.from(
      { length: 6 },
      (_, i) =>
        `S\th${i}\t*\tLN:i:50\tSN:Z:NA20809#2#CM094351.1\tSO:i:${i * 50}\tSR:i:1`,
    ),
    'L\ts0\t+\ts1\t+\t0M',
    'L\ts0\t+\th0\t+\t0M',
    ...Array.from({ length: 5 }, (_, i) => `L\th${i}\t+\th${i + 1}\t+\t0M`),
    'L\th5\t+\ts1\t+\t0M',
  ].join('\n')

  test.each([
    ['force', true],
    // a cut with no walks draws no rows, and walk rows fall back to force
    ['walkrows', true],
  ])(
    'a %s layout keys deep alleles as off the reference: %s',
    async (layoutMode, keyed) => {
      mockRpcCall.mockImplementation(
        (_sid: unknown, method: string, request: EngineRequest) =>
          method === 'GetSubgraph'
            ? Promise.resolve(DEEP)
            : method === 'GraphComputeLayout'
              ? layoutEngine(request)
              : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
      )
      const model = createView({
        spec: {
          layout: { mode: layoutMode },
          nodes: { encoding: { color: { field: 'position' } } },
        },
        loadedTrackId: TRACK.trackId,
        loadedRegion: ON_HG38,
      })
      await model.load()
      model.startRenderingBackend(fakeRenderer())
      model.setWidth(800)

      expect(keysOff(model)).toBe(keyed)
    },
  )

  // `flank` walks only s0, before the window, so the tube map draws no tube
  // for it, and the legend and a hover pair names with the tubes drawn
  test("a walk the window trims away takes no tube's colour", async () => {
    const FLANK = [
      'H\tVN:Z:1.0',
      'S\ts0\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:31999000\tSR:i:0',
      'S\th1\t*\tLN:i:50\tSN:Z:NA20809#2#CM094351.1\tSO:i:31900000\tSR:i:1',
      'S\ts1\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32000000\tSR:i:0',
      'S\ts2\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32001000\tSR:i:0',
      'L\ts0\t+\ts1\t+\t0M',
      'L\ts1\t+\th1\t+\t0M',
      'L\th1\t+\ts2\t+\t0M',
      'L\ts1\t+\ts2\t+\t0M',
      'P\tref\ts0+,s1+,s2+\t*',
      'P\tflank\ts0+\t*',
      'P\talt\ts0+,s1+,h1+,s2+\t*',
    ].join('\n')
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(FLANK)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createView({
      spec: { layout: { mode: 'tubemap' } },
      loadedTrackId: TRACK.trackId,
      loadedRegion: ON_HG38,
    })
    await model.load()

    const { pathColors } = model.layoutResult!.tubeMap!
    expect(model.pathLegend.map(e => [e.name, e.color])).toEqual([
      ['ref', pathColors[0]],
      ['alt', pathColors[1]],
    ])
    model.setHoveredRowWalks(['alt'])
    expect(model.tubeMapTubeColors![1]).toBe(pathColors[1])
    expect(model.tubeMapTubeColors![0]).not.toBe(pathColors[0])
  })

  // every walk runs s1 s2 straight through, so the tube map draws them as one
  // box, which reports both: its length, and its span to the linear view
  test('a box standing for a merged run reports the whole run', async () => {
    const RUN = [
      'H\tVN:Z:1.0',
      'S\ts1\t*\tLN:i:1000\tSN:Z:GRCh38#0#chr6\tSO:i:32000000\tSR:i:0',
      'S\ts2\t*\tLN:i:500\tSN:Z:GRCh38#0#chr6\tSO:i:32001000\tSR:i:0',
      'S\th\t*\tLN:i:50\tSN:Z:NA20809#2#CM094351.1\tSO:i:31900000\tSR:i:1',
      'S\ts3\t*\tLN:i:500\tSN:Z:GRCh38#0#chr6\tSO:i:32001500\tSR:i:0',
      'L\ts1\t+\ts2\t+\t0M',
      'L\ts2\t+\th\t+\t0M',
      'L\th\t+\ts3\t+\t0M',
      'L\ts2\t+\ts3\t+\t0M',
      'P\tref\ts1+,s2+,s3+\t*',
      'P\talt\ts1+,s2+,h+,s3+\t*',
    ].join('\n')
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(RUN)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    const model = createView({
      spec: ggvSpec({ layout: { mode: 'tubemap' } }),
      loadedTrackId: TRACK.trackId,
      loadedRegion: ON_HG38,
    })
    await model.load()

    const [box, ...rest] = model.layoutResult!.tubeMap!.members.keys()
    expect(rest).toEqual([])
    expect(model.nodeById!.get(box!)!.length).toBe(1500)
    model.setHoveredNode(box!)
    expect(model.hoveredSpan).toEqual({ start: 32_000_000, end: 32_001_500 })
  })

  test('the pointer on a tube names its read or haplotype', async () => {
    const model = await cutWithReads(() =>
      Promise.resolve({ records: [{ ...READ, cs: ':2*ga:4' }], total: 1 }),
    )
    const picture = model.tubeMapPicture!
    const { x, y } = model.tubeMapFrame!
    const onScreen = (r: { x0: number; x1: number; y0: number; y1: number }) =>
      [x((r.x0 + r.x1) / 2), y((r.y0 + r.y1) / 2)] as const
    const [haplotypes, reads] = picture.layers

    const [readX, readY] = onScreen(reads!.rects[0]!)
    model.setHoveredTube(model.tubeAt(readX, readY))
    expect(model.hoveredTubeText).toEqual({
      label: 'r1',
      readout: 'MAPQ 60, forward strand',
    })

    const mark = picture.mismatches.find(m => m.kind === 'substitution')!
    model.setHoveredTube(
      model.tubeAt(x((mark.x0 + mark.x1) / 2), y(mark.y + mark.height / 2)),
    )
    expect(model.hoveredTubeText?.readout).toBe(
      'MAPQ 60, forward strand, substitution A',
    )

    const alt = haplotypes!.rects.find(r => r.id === 1)!
    const [altX, altY] = onScreen(alt)
    model.setHoveredTube(model.tubeAt(altX, altY))
    expect(model.hoveredTubeText).toEqual({
      label: 'alt',
      readout: 'haplotype',
    })
  })

  test('beside reads the fold menu reads None, since no fold applies', async () => {
    const model = await cutWithReads(() =>
      Promise.resolve({ records: [READ], total: 1 }),
    )
    model.setTubeMapFold(50)
    const fold = model
      .layoutOptionMenuItems()
      .find(item => 'label' in item && item.label === 'Fold variants') as {
      subMenu: { label: string; checked: boolean }[]
    }
    expect(fold.subMenu.filter(i => i.checked).map(i => i.label)).toEqual([
      'None',
    ])
  })

  test('a re-cut stopped while reading reads leaves the last count in its legend', async () => {
    const model = await cutWithReads(() =>
      Promise.resolve({ records: [READ], total: 3 }),
    )
    let answer: (reads: unknown) => void = () => {}
    const graph = model.graph
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(PATHS)
        : new Promise(resolve => {
            answer = resolve
          }),
    )
    const load = model.load()
    await vi.waitFor(() => {
      expect(mockRpcCall.mock.calls.at(-1)![1]).toBe('GetGraphReads')
    })
    model.stopLoad()
    answer({ records: [READ, READ], total: 9 })
    await load
    expect(model.graph).toBe(graph)
    expect(model.readsShown).toEqual({ shown: 1, total: 3 })
  })

  test('reads that fail to load say so and leave the graph drawn without them', async () => {
    mockSession.notify.mockReset()
    const model = await cutWithReads(() =>
      Promise.reject(new Error('no index')),
    )
    expect(model.error).toBeUndefined()
    expect(model.graph?.reads).toBeUndefined()
    expect(model.layoutResult?.tubeMap?.layout.reads).toHaveLength(0)
    expect(mockSession.notify).toHaveBeenCalledWith(
      expect.stringMatching(/Reads are not drawn.*no index/),
      'warning',
    )
  })

  test("a GBZ cut and its reads carry the PanSN names the session's assemblies alias", async () => {
    mockSession.assemblyManager.assemblyList = [
      { name: 'hg38', aliases: ['GRCh38'] },
      { name: 'HG00097.1', aliases: ['HG00097#1'] },
    ]
    await cutWithReads(() => Promise.resolve({ records: [], total: 0 }))
    const sent = mockRpcCall.mock.calls.map(
      ([, method, args]) =>
        [
          method,
          (args as { adapterConfig: Record<string, unknown> }).adapterConfig
            .assemblyNameToPanSN,
        ] as const,
    )
    expect(sent).toEqual([
      ['GetSubgraph', { 'HG00097.1': 'HG00097#1' }],
      ['GetGraphReads', { 'HG00097.1': 'HG00097#1' }],
    ])
  })

  test('a track naming no reads asks for none', async () => {
    const model = await cut(ON_HG38)
    expect(model.hasGraph).toBe(true)
    expect(mockRpcCall.mock.calls.map(([, m]) => m)).not.toContain(
      'GetGraphReads',
    )
  })
})

describe("a lifted walk's samples sheet colour", () => {
  const SHEET_TRACK = {
    trackId: 'walks',
    assemblyNames: ['hg38'],
    adapter: {
      type: 'GfaWalksSyntenyAdapter',
      assemblyNames: ['hg38'],
      assemblyNameToPanSN: { hg38: 'GRCh38' },
      samplesTsvLocation: { uri: 'samples.tsv', locationType: 'UriLocation' },
    },
  }
  const WALKS = [
    'H\tVN:Z:1.0',
    'S\t1\tACGT',
    'S\t2\tA',
    'S\t3\tG',
    'S\t4\tTTGCA',
    'L\t1\t+\t2\t+\t0M',
    'L\t1\t+\t3\t+\t0M',
    'L\t2\t+\t4\t+\t0M',
    'L\t3\t+\t4\t+\t0M',
    'P\tGRCh38#0#chr6\t1+,2+,4+\t*',
    'P\tHG002#1#c\t1+,3+,4+\t*',
    'P\tHG002#2#c\t1+,2+,4+\t*',
    'P\tHG00097#1#c\t1+,3+,4+\t*',
  ].join('\n')

  async function liftedWith(layers: { walk: string; color?: object }[]) {
    mockSession.tracks = [SHEET_TRACK]
    mockRpcCall.mockImplementation((_sid: unknown, method: string) =>
      method === 'GetSubgraph'
        ? Promise.resolve(WALKS)
        : Promise.reject(new Error(`Unexpected RPC: ${method}`)),
    )
    mockReadFile.mockResolvedValue(
      [
        'name\tcolor\tassembly',
        'HG002#1\t#2a9fd0\t',
        'HG002\t#d0302a\t',
        'reference\t#555555\thg38',
      ].join('\n'),
    )
    const model = createView({
      spec: { layout: { mode: 'force' } },
      loadedTrackId: SHEET_TRACK.trackId,
      loadedRegion: ON_HG38,
    })
    await model.load()
    await model.loadWalkRowSampleTable()
    model.setWalkLayers(layers)
    return new Map(
      model.walkLift?.walks.map(w => [w.name, w.encoding.value]) ?? [],
    )
  }

  test('a walk whose layer states no colour takes its haplotype, sample or assembly row colour', async () => {
    const values = await liftedWith([
      { walk: 'GRCh38#0#chr6' },
      { walk: 'HG002#1#c' },
      { walk: 'HG002#2#c' },
      { walk: 'HG00097#1#c' },
    ])
    expect(Object.fromEntries(values)).toEqual({
      'GRCh38#0#chr6': '#555555',
      'HG002#1#c': '#2a9fd0',
      'HG002#2#c': '#d0302a',
      // no row: its place among the picks' colour (pickColors)
      'HG00097#1#c': expect.stringMatching(/^#/),
    })
  })

  test("a layer's stated colour beats its sheet colour", async () => {
    const values = await liftedWith([
      { walk: 'HG002#1#c', color: { scheme: 'purple' } },
      { walk: 'HG002#2#c', color: { value: '#00ff00' } },
    ])
    expect(values.get('HG002#1#c')).toBeUndefined()
    expect(values.get('HG002#2#c')).toBe('#00ff00')
  })
})
