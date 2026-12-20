import { expect, test, vi } from 'vitest'

import { fetchClinVarRecords } from './clinVarSource'
import {
  uniProtSourceAsk,
  clinVarAsk,
  fetchVariantEffects,
  genomeTrackAsk,
  withTimeout,
} from './variantEffectSource'

import type { FeatureFilter } from './featureFields'
import type { SourceRead } from './variantEffectSource'
import type { AbstractSessionModel } from '@jbrowse/core/util'

vi.mock('./clinVarSource', () => ({
  fetchClinVarRecords: vi.fn(async () => ({ records: [], positions: [0] })),
}))

test('times out a task that ignores the signal, as an assembly load or an RPC does', async () => {
  let aborted = false
  await expect(
    withTimeout(signal => {
      signal.addEventListener('abort', () => {
        aborted = true
      })
      return new Promise(() => {})
    }, 20),
  ).rejects.toThrow('no answer in 0.02 s')
  expect(aborted).toBe(true)
})

test('answers with the task when it settles in time', async () => {
  await expect(withTimeout(async () => 'values', 1000)).resolves.toBe('values')
})

function keyOf(filter?: FeatureFilter) {
  const asked = genomeTrackAsk({
    trackId: 'dog10k',
    trackName: 'Dog10K',
    stat: 'count',
    filter,
    feature: { uniqueId: 'sod1', refName: 'chr31', start: 0, end: 10 },
    assemblyName: 'canFam4',
  })
  return asked.status === 'ready' ? asked.request.key : undefined
}

test('a filter names a different request, so a changed one is fetched afresh', () => {
  const passing = keyOf([{ field: 'FILTER', equal: 'PASS' }])
  expect(passing).toBeDefined()
  expect(passing).not.toBe(keyOf())
  expect(passing).toBe(keyOf([{ field: 'FILTER', equal: 'PASS' }]))
})

// the fetches read no session; the stand-in answers nothing
const session: AbstractSessionModel = Object.create(null)

const tick = () => new Promise(resolve => setTimeout(resolve, 5))

function amRequest(accession: string, read: SourceRead) {
  const ask = uniProtSourceAsk(
    'alphamissense',
    { uniprotId: accession, isLoading: false },
    read,
  )
  return ask.status === 'ready' ? ask.request : undefined
}

function gatedFetch() {
  const signals: AbortSignal[] = []
  let release = () => {}
  const gate = new Promise<void>(resolve => {
    release = resolve
  })
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      const signal = init?.signal ?? new AbortController().signal
      signals.push(signal)
      await gate
      signal.throwIfAborted()
      return new Response(
        'protein_variant,am_pathogenicity,am_class\nM1A,0.2,LBen\nK2E,0.9,LPath',
      )
    }),
  )
  return {
    signals,
    release: () => {
      release()
    },
  }
}

test('a column whose read changes mid-download keeps the download the source shares', async () => {
  const { signals, release } = gatedFetch()
  const first = amRequest('P0SUP1', {
    aggregate: { op: 'mean', field: 'score', as: 'am' },
  })
  const second = amRequest('P0SUP1', {
    aggregate: { op: 'max', field: 'score', as: 'am' },
  })
  const leaving = new AbortController()
  const left = first && fetchVariantEffects(first, session, leaving.signal)
  left?.catch(() => {})
  await tick()
  leaving.abort()
  const asked = second && fetchVariantEffects(second, session)
  await tick()
  release()
  expect([...((await asked)?.byPosition ?? [])]).toEqual([
    [1, 0.2],
    [2, 0.9],
  ])
  expect(signals).toHaveLength(1)
  expect(signals[0]?.aborted).toBe(false)
})

test('a source download no column waits for any more stops once the tick is out', async () => {
  const { signals } = gatedFetch()
  const request = amRequest('P0GONE', {
    aggregate: { op: 'mean', field: 'score', as: 'am' },
  })
  const leaving = new AbortController()
  const left = request && fetchVariantEffects(request, session, leaving.signal)
  left?.catch(() => {})
  await tick()
  leaving.abort()
  await tick()
  expect(signals[0]?.aborted).toBe(true)
})

test('a ClinVar request aborted before its code arrives reads nothing from NCBI', async () => {
  const ask = clinVarAsk(
    {
      feature: { uniqueId: 'tx', refName: 'chr17', start: 0, end: 90 },
      assemblyName: 'hg38',
      assemblyNames: ['hg38'],
    },
    { aggregate: { op: 'count', as: 'n' } },
  )
  const controller = new AbortController()
  const asked =
    ask.status === 'ready'
      ? fetchVariantEffects(ask.request, session, controller.signal)
      : undefined
  asked?.catch(() => {})
  controller.abort()
  await tick()
  expect(asked).toBeDefined()
  expect(fetchClinVarRecords).not.toHaveBeenCalled()
})
