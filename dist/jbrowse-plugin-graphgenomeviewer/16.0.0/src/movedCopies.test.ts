import { foldedCut } from '@jbrowse/bandage-core/foldedCut'
import { loadGraph } from '@jbrowse/bandage-core/pipeline'
import PluginManager from '@jbrowse/core/PluginManager'
import { getAdapter } from '@jbrowse/core/data_adapters/dataAdapterCache'
import { isRpcResult } from '@jbrowse/core/util/librpc'

import GetSubgraph from './GetSubgraph'
import Adapter from './GfaTabixAdapter/GfaTabixAdapter.ts'
import configSchema from './GfaTabixAdapter/configSchema.ts'
import LanesAdapter from './GfaWalksSyntenyAdapter/GfaWalksSyntenyAdapter.ts'
import lanesSchema from './GfaWalksSyntenyAdapter/configSchema.ts'
import { readMovedCopies } from './movedCopies.ts'

import type { SubgraphCutOptions } from './GetSubgraph'
import type { WalkCut } from './GfaTabixAdapter/walkCut.ts'
import type { FoldCut } from './sentFold'

vi.mock('@jbrowse/core/data_adapters/dataAdapterCache')
// a reference with no N
vi.mock('./referenceGaps.ts', () => ({
  readReferenceGaps: () => Promise.resolve([]),
}))

const local = (file: string) => ({
  localPath: require
    .resolve('./GfaTabixAdapter/test_data/walks8/moved.R.gfa')
    .replace('moved.R.gfa', file),
  locationType: 'LocalPathLocation',
})
const list = (file: string) => ({
  movedCopiesLocation: local(`${file}.moved-copies.v1.bed.gz`),
})

// 2,000-5,000 is skipped by GONE, by FAR, which has 3 kb of its own at 10,000, and by
// TURN, which has 2.9 kb in place of it. The list beside the walk file names FAR and
// TURN
const MOVED = {
  walks: 'moved.R',
  region: { assemblyName: 'R', refName: 'c', start: 1000, end: 11_500 },
}

// What the labels say over a window, folded in the worker and folded of its cut on the
// main thread
async function labels(slots: object = {}, { walks, region } = MOVED) {
  const adapter = new Adapter(
    configSchema.create({
      walksLocation: local(`${walks}.walks.gz`),
      walksIndex: local(`${walks}.walks.gz.idx`),
      ...slots,
    }),
  )
  vi.mocked(getAdapter).mockResolvedValue({ dataAdapter: adapter } as never)
  const cut = async (opts: SubgraphCutOptions) => {
    const sent: unknown = await new GetSubgraph(new PluginManager([])).execute({
      adapterConfig: { type: 'GfaTabixAdapter' },
      region,
      sessionId: 's',
      opts,
    })
    return structuredClone(isRpcResult(sent) ? sent.value : sent)
  }
  const inWorker = (await cut({ foldBelowBp: 500 })) as FoldCut
  const tables = (await cut({})) as WalkCut
  const { threadEvents } = foldedCut(loadGraph(tables, 'cut'), 500, {
    referenceGaps: tables.referenceGaps,
    movedCopies: tables.movedCopies,
  })
  const said = inWorker.fold.threadEvents.map(event => event.label)
  expect(threadEvents?.map(event => event.label)).toEqual(said)
  return said
}

const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
beforeEach(() => {
  warn.mockClear()
})

const SAID = [
  'skips 3 kb, 2 haplotypes',
  'skips 3 kb, adds 2.9 kb, 1 haplotype',
  'adds 3 kb, 1 haplotype',
]

test('a skip says how many of its haplotypes the list names', async () => {
  expect(await labels()).toEqual(SAID)
  expect(await labels(list('moved.R'))).toEqual([
    `${SAID[0]}; 1 of them may have it near by`,
    ...SAID.slice(1),
  ])
  expect(warn).not.toHaveBeenCalled()
})

test('where the list is missing or was made for another graph, the labels do without it, and the console says why', async () => {
  expect(await labels(list('missing.R'))).toEqual(SAID)
  expect(warn).toHaveBeenLastCalledWith(expect.stringContaining('ENOENT'))
  const region = {
    assemblyName: 'GRCh38',
    refName: 'chr1',
    start: 0,
    end: 6000,
  }
  const other = { walks: 'rejoin.GRCh38', region }
  const without = await labels({}, other)
  expect(warn).toHaveBeenCalledTimes(2)
  expect(await labels(list('moved.R'), other)).toEqual(without)
  expect(warn).toHaveBeenLastCalledWith(
    expect.stringContaining(
      'MovedCopiesError: The list of moved copies is for',
    ),
  )
})

test('both adapters of a walk file read the whole list, wherever the window lies', async () => {
  const slots = {
    walksLocation: local('moved.R.walks.gz'),
    walksIndex: local('moved.R.walks.gz.idx'),
    ...list('moved.R'),
  }
  const far = { ...MOVED.region, start: 11_900, end: 12_000 }
  for (const adapter of [
    new Adapter(configSchema.create(slots)),
    new LanesAdapter(lanesSchema.create({ ...slots, assemblyNames: ['R'] })),
  ]) {
    expect(await adapter.getMovedCopies(far)).toEqual([
      {
        start: 2000,
        end: 5000,
        copies: [
          { start: 10_000, end: 10_000 },
          { start: 2000, end: 5000 },
        ],
        haplotypes: ['FAR#1', 'TURN#1'],
      },
    ])
  }
})

test('a read that its view gave up says nothing', async () => {
  const gone = new AbortController()
  const getMovedCopies = vi.fn(() => {
    gone.abort()
    return Promise.reject(new Error('it stopped'))
  })
  vi.mocked(getAdapter).mockResolvedValue({
    dataAdapter: { getMovedCopies },
  } as never)
  const read = (signal?: AbortSignal) =>
    readMovedCopies(new PluginManager([]), {
      adapterConfig: {},
      region: MOVED.region,
      sessionId: 's',
      signal,
    })
  expect(await read(gone.signal)).toBeUndefined()
  expect(getMovedCopies).toHaveBeenCalledWith(MOVED.region, {
    signal: gone.signal,
  })
  expect(warn).not.toHaveBeenCalled()
  expect(await read()).toBeUndefined()
  expect(warn).toHaveBeenCalledTimes(1)
})

test('the coarse tier asks no list', async () => {
  const getMovedCopies = vi.fn()
  vi.mocked(getAdapter).mockResolvedValue({
    dataAdapter: { getSubgraph: () => Promise.resolve(''), getMovedCopies },
  } as never)
  const cut = (tier: 'fine' | 'coarse') =>
    new GetSubgraph(new PluginManager([])).execute({
      adapterConfig: {},
      region: MOVED.region,
      sessionId: 's',
      opts: { tier },
    })
  await cut('coarse')
  expect(getMovedCopies).not.toHaveBeenCalled()
  await cut('fine')
  expect(getMovedCopies).toHaveBeenCalledTimes(1)
})
