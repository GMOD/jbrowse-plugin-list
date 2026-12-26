import { WALK_CONTEXT, WalkFile } from '@gmod/gfa-tabix'
import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { readConfObject } from '@jbrowse/core/configuration'

import { foldedRuns } from '../foldedRuns'
import { ggvSpec } from '../graphSpec/hostSpec'
import { isRecord } from '../isRecord'
import { mockRpcCall, mockSession } from './modelTestMocks'
import stateModelFactory from './viewModel'

import type { SubgraphCutOptions } from '../GetSubgraph'
import type { CarrierStretch } from '../repeatNames/sourceNames'
import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)

// Twelve 500 bp reference nodes over chr1:0-6000, where HG002#1 leaves after
// node 3 for 4 kb of its own and rejoins before node 9; chr1:0-1000 holds no
// site
const walks =
  require.resolve('../GfaTabixAdapter/test_data/walks8/rejoin.GRCh38.walks.gz')
const SITE = { refName: 'chr1', assemblyName: 'hg38', start: 0, end: 6000 }
const PLAIN = { ...SITE, end: 1000 }
const REPEATS = 'https://repeats.test/HG002_1.rmsk.bed.gz'
const HUBS = { 'HG002#1': { assembly: 'GCA_000002.1', repeats: REPEATS } }
const ADAPTER = { type: 'GfaTabixAdapter' }
const TRACK = { trackId: 'walks', assemblyNames: [], adapter: ADAPTER }
const SVA_F = {
  kind: 'named',
  name: { family: 'SVA_F', className: 'Retroposon/SVA', bp: 3600, of: 4000 },
}
const CHIP = 'SVA_F · HG002#1'

// The window's walks folded as the worker folds them for GetSubgraph
async function sentFold({
  region,
  opts,
}: {
  region?: { start: number; end: number }
  opts?: SubgraphCutOptions
}) {
  const { abridged, ...runs } = await new WalkFile({
    walksPath: walks,
  }).getRunsForRange('chr1', region?.start ?? 0, region?.end ?? 0, {
    context: WALK_CONTEXT,
    contained: true,
  })
  return {
    fold: foldedRuns(runs, opts?.foldBelowBp ?? 0, {
      sites: opts?.sites,
      encoding: opts?.site,
    }),
    abridged,
  }
}

type Answer = (read: CarrierStretch, signal?: AbortSignal) => Promise<unknown>
let answerRead: Answer = () => Promise.resolve(SVA_F)

const bySlot = (obj: Record<string, unknown>, key?: unknown) => obj[String(key)]

beforeEach(() => {
  vi.mocked(readConfObject).mockImplementation(bySlot)
  mockSession.tracks = [TRACK]
  mockSession.assemblyNames = ['hg38']
  mockSession.notify.mockReset()
  answerRead = () => Promise.resolve(SVA_F)
  mockRpcCall.mockReset()
  mockRpcCall.mockImplementation(
    async (
      _sid: unknown,
      method: string,
      args: EngineRequest & {
        region?: { start: number; end: number }
        reads?: CarrierStretch[]
        signal?: AbortSignal
      },
    ) => {
      const [read] = args.reads ?? []
      return method === 'GetSubgraph'
        ? sentFold(args)
        : method === 'GraphComputeLayout'
          ? layoutEngine(args)
          : method === 'GetRepeatNames'
            ? read
              ? {
                  haplotypes: HUBS,
                  names: [await answerRead(read, args.signal)],
                }
              : { haplotypes: HUBS, names: [] }
            : Promise.reject(new Error(`Unexpected RPC: ${method}`))
    },
  )
})

afterEach(() => {
  mockSession.tracks = []
  mockSession.assemblyNames = []
})

const asked = () =>
  mockRpcCall.mock.calls.flatMap(([, method, args]) =>
    method === 'GetRepeatNames'
      ? [isRecord(args) && Array.isArray(args.reads) ? args.reads.length : -1]
      : [],
  )

async function cut(
  model: ReturnType<typeof create>,
  region: typeof SITE = SITE,
) {
  await model.cutSubgraph(ADAPTER, region, {}, 500)
  model.refitView()
}

const NAMED: GraphSpec = { labels: { repeats: { show: true } } }

function create(spec: GraphSpec = {}) {
  const model = stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: ggvSpec({ layout: { mode: 'anchored' }, ...spec }),
    loadedTrackId: 'walks',
  })
  model.setWidth(1600)
  return model
}

async function drawn(spec: GraphSpec = {}) {
  const model = create(spec)
  await cut(model)
  return model
}

const siteNode = (model: ReturnType<typeof create>) =>
  model.graph?.nodes.find(node => (node.carriers?.length ?? 0) > 0)

describe('Repeat names', () => {
  test('a fold of runs gives the site its carrier, where its own sequence starts on its contig and how long it is', async () => {
    const model = await drawn()
    expect(model.graph?.nodes.flatMap(node => node.carriers ?? [])).toEqual([
      { path: 'HG002#1#chr1', start: expect.any(Number), bp: 4000 },
    ])
  })

  test('is off by default, and off asks nothing, names nothing and holds no export', async () => {
    const model = await drawn()
    expect(model.repeatNames).toBe(false)
    await model.loadRepeatNames()
    expect(asked()).toEqual([])
    expect(model.nodeNames).toBeUndefined()
    expect(model.repeatNamesSettled).toBe(true)
  })

  test('on, asks which haplotypes are named, then the site’s carrier stretch once, and its size label and hover name it', async () => {
    const model = await drawn(NAMED)
    expect(model.repeatNamesSettled).toBe(false)
    await model.loadRepeatNames()
    const node = siteNode(model)
    const carrier = node?.carriers?.[0]
    expect(asked()).toEqual([0, 1])
    expect(mockRpcCall.mock.calls.at(-1)?.[2]).toMatchObject({
      adapterConfig: ADAPTER,
      reads: [carrier],
    })
    expect(model.nodeNames?.get(node?.id ?? '')).toBe(CHIP)
    expect(model.overlayLabels.sizes.map(label => label.text)).toContain(
      `4 kb · ${CHIP}`,
    )
    expect(model.siteNameLines(node?.id ?? '')).toEqual([
      'RepeatMasker: SVA_F, Retroposon/SVA',
      "3,600 of HG002#1's 4,000 bp",
      `HG002#1#chr1:${((carrier?.start ?? 0) + 1).toLocaleString('en-US')}-${((carrier?.start ?? 0) + 4000).toLocaleString('en-US')}`,
      'Assembly GCA_000002.1',
      'Other haplotypes here are not named',
    ])
    expect(model.repeatNamesSettled).toBe(true)
    await model.loadRepeatNames()
    expect(asked()).toEqual([0, 1])
    model.setRepeatNames(false)
    expect(model.nodeNames).toBeUndefined()
    expect(model.siteNameLines(node?.id ?? '')).toEqual([])
  })

  test('a stretch no family covers more than half of, or a read that fails, leaves the length; a failed file is not asked again', async () => {
    answerRead = () => Promise.resolve({ kind: 'none' })
    const model = await drawn(NAMED)
    await model.loadRepeatNames()
    expect(model.nodeNames).toBeUndefined()
    answerRead = () => Promise.resolve({ kind: 'failed' })
    const failing = await drawn(NAMED)
    await failing.loadRepeatNames()
    await failing.loadRepeatNames()
    expect(asked()).toEqual([0, 1, 0, 1])
    expect(failing.nodeNames).toBeUndefined()
    expect(failing.overlayLabels.sizes.map(label => label.text)).toContain(
      '4 kb',
    )
    expect(failing.repeatNamesSettled).toBe(true)
    expect(mockSession.notify).not.toHaveBeenCalled()
  })

  test('a request that rejects is a failure, and an export does not wait on it', async () => {
    answerRead = () => Promise.reject(new Error('blocked'))
    const model = await drawn(NAMED)
    await model.loadRepeatNames()
    expect(model.nodeNames).toBeUndefined()
    expect(model.repeatNameLedger.failedFiles.has(REPEATS)).toBe(true)
    expect(model.repeatNamesSettled).toBe(true)
  })

  test('a list of named haplotypes that does not load is said once, and is asked again once the names are switched on again', async () => {
    const answer = mockRpcCall.getMockImplementation()!
    mockRpcCall.mockImplementation((sid: unknown, method: string, args) =>
      method === 'GetRepeatNames'
        ? Promise.reject(new Error('map 404'))
        : answer(sid, method, args),
    )
    const model = await drawn(NAMED)
    await model.loadRepeatNames()
    await model.loadRepeatNames()
    const said = () =>
      mockSession.notify.mock.calls.filter(([m]) =>
        String(m).includes('map 404'),
      )
    expect(said()).toHaveLength(1)
    expect(model.nodeNames).toBeUndefined()

    mockRpcCall.mockImplementation(answer)
    model.setRepeatNames(false)
    model.setRepeatNames(true)
    await model.loadRepeatNames()
    expect(model.nodeNames?.get(siteNode(model)?.id ?? '')).toBe(CHIP)
  })

  test('a name answered after a cut to another locus draws nothing there, and draws again with no request once the cut comes back', async () => {
    let answer: (value: unknown) => void = () => {}
    answerRead = () =>
      new Promise(resolve => {
        answer = resolve
      })
    const model = await drawn(NAMED)
    const loading = model.loadRepeatNames()
    await vi.waitFor(() => {
      expect(asked()).toEqual([0, 1])
    })
    expect(model.repeatNamesSettled).toBe(false)
    await cut(model, PLAIN)
    expect(siteNode(model)).toBeUndefined()
    answer(SVA_F)
    await loading
    expect(model.nodeNames).toBeUndefined()
    await cut(model)
    expect(model.nodeNames?.get(siteNode(model)?.id ?? '')).toBe(CHIP)
    await model.loadRepeatNames()
    expect(asked()).toEqual([0, 1])
  })

  test('a request aborted by a new cut is no answer: nothing is kept, the file has not failed, and a stretch the drawing still wants is asked again unprompted', async () => {
    answerRead = (_, signal) =>
      new Promise((_resolve, reject) => {
        signal?.addEventListener('abort', () => {
          reject(new Error('aborted'))
        })
      })
    const model = await drawn(NAMED)
    const loading = model.loadRepeatNames()
    await vi.waitFor(() => {
      expect(asked()).toEqual([0, 1])
    })
    let kept: unknown
    answerRead = () =>
      Promise.resolve(SVA_F).finally(() => {
        kept ??= {
          failed: model.repeatNameLedger.failedFiles.size,
          names: model.repeatNameLedger.names.size,
        }
      })
    model.abortRepeatNames()
    await loading
    await vi.waitFor(() => {
      expect(model.nodeNames?.get(siteNode(model)?.id ?? '')).toBe(CHIP)
    })
    expect(kept).toEqual({ failed: 0, names: 0 })
    expect(asked()).toEqual([0, 1, 1])
    expect(model.repeatNamesSettled).toBe(true)
  })
})
