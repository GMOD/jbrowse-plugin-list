import { fetchPdbEntry } from 'p2s_mapper'

const entries = new Map<string, ReturnType<typeof fetchPdbEntry>>()

/**
 * An RCSB entry, requested once a page however many launch dialogs and
 * structures read it: the dialog ranks isoforms by its sequences and the view
 * maps chains through its SIFTS mappings, the same GraphQL answer. A failed
 * request is forgotten, so a retry asks again.
 */
export function loadPdbEntry(pdbId: string) {
  const key = pdbId.toUpperCase()
  const pending = entries.get(key) ?? fetchPdbEntry(pdbId)
  entries.set(key, pending)
  pending.catch(() => {
    if (entries.get(key) === pending) {
      entries.delete(key)
    }
  })
  return pending
}
