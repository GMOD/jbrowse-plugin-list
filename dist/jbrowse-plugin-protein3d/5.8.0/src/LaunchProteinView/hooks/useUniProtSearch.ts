import { isRecognizedDatabaseId, searchUniProtEntries } from 'p2s_mapper'
import useSWR from 'swr'

import { STATIC_SWR_OPTIONS } from './swrOptions'

import type { UniProtSearchResult } from 'p2s_mapper'

export function partialFailureNotice({
  attemptedCount,
  failedCount,
}: UniProtSearchResult) {
  return failedCount > 0 && failedCount < attemptedCount
    ? `UniProt lookup failed for ${failedCount} of ${attemptedCount} identifiers`
    : undefined
}

interface Identifiers {
  recognizedIds?: string[]
  geneId?: string
  geneName?: string
}

/** What a pick of the identifier menu searches: every identifier, or the one */
function pickedIdentifiers(
  selectedQueryId: string,
  all: Identifiers,
): Identifiers {
  return selectedQueryId === 'auto'
    ? all
    : selectedQueryId.startsWith('gene:')
      ? { geneName: selectedQueryId.slice('gene:'.length) }
      : { recognizedIds: [selectedQueryId] }
}

export default function useUniProtSearch({
  organismId,
  selectedQueryId = 'auto',
  enabled = true,
  ...identifiers
}: Identifiers & {
  // NCBI taxon id scoping the gene-name query; undefined searches all species
  organismId?: number
  selectedQueryId?: string
  enabled?: boolean
}) {
  const {
    recognizedIds = [],
    geneId,
    geneName,
  } = pickedIdentifiers(selectedQueryId, identifiers)
  const searchable = recognizedIds.some(isRecognizedDatabaseId) || !!geneName

  const { data, error, isLoading, isValidating, mutate } =
    useSWR<UniProtSearchResult>(
      enabled && searchable
        ? [
            'uniprotSearch',
            recognizedIds.join(','),
            geneName,
            geneId,
            organismId,
          ]
        : null,
      async () =>
        searchUniProtEntries({
          recognizedIds,
          geneId,
          geneName,
          organismId,
        }),
      {
        ...STATIC_SWR_OPTIONS,
        keepPreviousData: true,
      },
    )

  const result = error ? undefined : data
  return {
    entries: result?.entries ?? [],
    isLoading,
    error,
    partialFailure: result ? partialFailureNotice(result) : undefined,
    retry: () => {
      void mutate()
    },
    retrying: isValidating,
  }
}
