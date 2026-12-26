import PluginManager from '@jbrowse/core/PluginManager'
import { getAdapter } from '@jbrowse/core/data_adapters/dataAdapterCache'
import { beforeEach, expect, test, vi } from 'vitest'

import { readReferenceGaps } from './referenceGaps'

vi.mock('@jbrowse/core/data_adapters/dataAdapterCache')

const pluginManager = new PluginManager([])
const sequence = { adapterConfig: { type: 'TwoBitAdapter' }, refName: 'chr10' }

function gapsOf(dataAdapter: object, start = 0, end = 100) {
  vi.mocked(getAdapter).mockResolvedValue({ dataAdapter } as never)
  return readReferenceGaps(pluginManager, {
    sessionId: 's',
    sequence,
    region: { assemblyName: 'hg38', refName: 'GRCh38#0#chr10', start, end },
  })
}

beforeEach(() => {
  vi.mocked(getAdapter).mockReset()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

test('a file that lists its runs of N is asked once for a chromosome, by its own name for it', async () => {
  const getRunsOfN = vi.fn().mockResolvedValue([
    { start: 5, end: 14 },
    { start: 47_780_368, end: 47_870_368 },
  ])
  const adapter = { getRunsOfN, getSequence: vi.fn() }
  expect(await gapsOf(adapter)).toEqual([[47_780_368, 47_870_368]])
  expect(await gapsOf(adapter, 500, 900)).toEqual([[47_780_368, 47_870_368]])
  expect(getRunsOfN).toHaveBeenCalledTimes(1)
  expect(getRunsOfN).toHaveBeenCalledWith('chr10', {})
  expect(adapter.getSequence).not.toHaveBeenCalled()
})

test('a list that failed to load is asked for again', async () => {
  const getRunsOfN = vi
    .fn()
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValue([])
  expect(await gapsOf({ getRunsOfN })).toBe('unread')
  expect(await gapsOf({ getRunsOfN })).toEqual([])
})

test('a file that lists none is read for the bases of the window, up to 1 Mb', async () => {
  const getSequence = vi
    .fn()
    .mockResolvedValue(`ACGT${'n'.repeat(10)}NNACGNNNA`)
  expect(await gapsOf({ getSequence }, 1000, 1023)).toEqual([[1004, 1016]])
  expect(await gapsOf({ getSequence }, 0, 1_000_001)).toBe('unread')
  expect(getSequence).toHaveBeenCalledTimes(1)
})

test('an assembly with no sequence is unread', async () => {
  // a ChromSizesAdapter answers undefined
  expect(await gapsOf({ getSequence: () => Promise.resolve(undefined) })).toBe(
    'unread',
  )
  expect(
    await readReferenceGaps(pluginManager, {
      sessionId: 's',
      region: { assemblyName: 'hg38', refName: 'chr10', start: 0, end: 9 },
    }),
  ).toBe('unread')
})
