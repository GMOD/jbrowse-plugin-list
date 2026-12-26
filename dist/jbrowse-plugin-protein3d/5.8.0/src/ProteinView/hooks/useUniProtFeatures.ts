import useSWR from 'swr'

import { STATIC_SWR_OPTIONS } from '../../LaunchProteinView/hooks/swrOptions'
import { loadUniProtFeatures } from '../uniprotFeatures'

export default function useUniProtFeatures(uniprotId: string | undefined) {
  const { data, error, isLoading } = useSWR(
    uniprotId ? ['uniprotFeatures', uniprotId] : null,
    // the download a `uniprot` lookup column reads too, made once a page
    ([, id]) => loadUniProtFeatures(id),
    // A UniProt entry's GFF is static reference data, so the default
    // refetch-on-focus/reconnect only re-downloads and re-lays out the tracks.
    STATIC_SWR_OPTIONS,
  )

  return {
    features: data,
    error,
    isLoading,
  }
}
