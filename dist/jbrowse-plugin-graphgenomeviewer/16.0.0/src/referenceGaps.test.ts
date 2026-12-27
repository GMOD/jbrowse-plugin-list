import PluginManager from '@jbrowse/core/PluginManager'
import { getAdapter } from '@jbrowse/core/data_adapters/dataAdapterCache'
import { beforeEach, expect, test, vi } from 'vitest'

import { readReferenceGaps } from './referenceGaps'
import { twoBitRunsOfN } from './twoBitRunsOfN'

vi.mock('@jbrowse/core/data_adapters/dataAdapterCache')
vi.mock('./twoBitRunsOfN')

const pluginManager = new PluginManager([])
const FASTA = 'BgzipFastaAdapter'

function gapsOf(
  dataAdapter: object,
  start = 0,
  end = 100,
  type = 'TwoBitAdapter',
) {
  vi.mocked(getAdapter).mockResolvedValue({ dataAdapter } as never)
  return readReferenceGaps(pluginManager, {
    sessionId: 's',
    sequence: { adapterConfig: { type }, refName: 'chr10' },
    region: { assemblyName: 'hg38', refName: 'GRCh38#0#chr10', start, end },
  })
}

beforeEach(() => {
  vi.mocked(getAdapter).mockReset()
  vi.mocked(twoBitRunsOfN).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

// an adapter of a .2bit whose list is `runs`
function listing(...runs: Promise<[number, number][]>[]) {
  for (const read of runs) {
    vi.mocked(twoBitRunsOfN).mockReturnValueOnce(read)
  }
  return {
    getConf: () => ({ uri: 'https://example.com/hg38.2bit' }),
    getSequence: vi.fn(),
  }
}

test('a .2bit is asked once for the runs of N of a chromosome, by its own name for it, however wide the window', async () => {
  const adapter = listing(
    Promise.resolve([
      [5, 14],
      [47_780_368, 47_870_368],
    ]),
  )
  expect(await gapsOf(adapter)).toEqual([[47_780_368, 47_870_368]])
  expect(await gapsOf(adapter, 0, 90_000_000)).toEqual([
    [47_780_368, 47_870_368],
  ])
  expect(twoBitRunsOfN).toHaveBeenCalledTimes(1)
  expect(vi.mocked(twoBitRunsOfN).mock.calls[0]?.[1]).toBe('chr10')
  expect(adapter.getSequence).not.toHaveBeenCalled()
})

test('a list that failed to load is asked for again', async () => {
  const adapter = listing(
    Promise.reject(new Error('offline')),
    Promise.resolve([]),
  )
  expect(await gapsOf(adapter)).toBeUndefined()
  expect(await gapsOf(adapter)).toEqual([])
})

test('a file that lists none is read for the bases of the window, up to 1 Mb', async () => {
  const getSequence = vi
    .fn()
    .mockResolvedValue(`ACGT${'n'.repeat(10)}NNACGNNNA`)
  expect(await gapsOf({ getSequence }, 1000, 1023, FASTA)).toEqual([
    [1004, 1016],
  ])
  expect(await gapsOf({ getSequence }, 0, 1_000_001, FASTA)).toBeUndefined()
  expect(getSequence).toHaveBeenCalledTimes(1)
})

test('an assembly with no sequence has no list', async () => {
  // a ChromSizesAdapter answers undefined
  expect(
    await gapsOf(
      { getSequence: () => Promise.resolve(undefined) },
      0,
      100,
      'ChromSizesAdapter',
    ),
  ).toBeUndefined()
  expect(
    await readReferenceGaps(pluginManager, {
      sessionId: 's',
      region: { assemblyName: 'hg38', refName: 'chr10', start: 0, end: 9 },
    }),
  ).toBeUndefined()
})
