import { expect, test, vi } from 'vitest'

import { loadPdbEntry } from './pdbEntryCache'

const ENTRY = { data: { entry: { polymer_entities: [] } } }

test('one request per entry, whatever the case of the id', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify(ENTRY)))
  vi.stubGlobal('fetch', fetch)
  const [a, b] = await Promise.all([loadPdbEntry('1abc'), loadPdbEntry('1ABC')])
  expect(a).toBe(b)
  expect(fetch).toHaveBeenCalledTimes(1)
})

test('a failed request is forgotten, so the next read asks again', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ data: { entry: null } }))),
  )
  await expect(loadPdbEntry('2DEF')).rejects.toThrow(/no entry 2DEF/)
  const fetch = vi.fn(async () => new Response(JSON.stringify(ENTRY)))
  vi.stubGlobal('fetch', fetch)
  await expect(loadPdbEntry('2DEF')).resolves.toBeDefined()
  expect(fetch).toHaveBeenCalledTimes(1)
})
