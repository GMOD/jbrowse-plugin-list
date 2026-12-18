import useSWR from 'swr'

import { loadPdbEntry } from '../../pdbEntryCache'
import { STATIC_SWR_OPTIONS } from './swrOptions'

// The entry's protein sequences rank the isoforms and label the picker: a few
// kB of JSON from RCSB, where reading them out of the structure file meant
// downloading and parsing the whole mmCIF, minutes for a ribosome.
export default function usePdbEntry(pdbId: string | undefined) {
  const { data, error, isLoading, isValidating } = useSWR(
    pdbId ? (['pdb-entry', pdbId] as const) : null,
    ([, id]) => loadPdbEntry(id),
    STATIC_SWR_OPTIONS,
  )
  return { entry: data, error, isLoading, isValidating }
}
