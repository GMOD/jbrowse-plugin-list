import { SimpleFeature } from '@jbrowse/core/util'
import { HttpError, myfetch } from 'p2s_mapper'

import { parseAlphaMissense } from '../AlphaMissensePathogenicityAdapter/parseAlphaMissense'
import { clinVarBuild, isUnnumberedMitochondrion } from './clinVar'
import { featureFilterLabel } from './featureFields'
import { fetchTrackScores } from './trackScoresSource'
import { loadUniProtFeatures, uniProtFeatureRecords } from './uniprotFeatures'
import {
  VARIANT_EFFECT_SOURCE_NAMES,
  VariantEffectRefusal,
  alphaMissenseRecords,
  reduceRecords,
} from './variantEffects'

import type { ClinVarBuild } from './clinVar'
import type { LookupAggregate, LookupOp as TrackStat } from './color/setting'
import type { FeatureFilter } from './featureFields'
import type { VariantEffectAsk } from './variantEffectLoader'
import type { SourceRecords, VariantEffectValues } from './variantEffects'
import type {
  AbstractSessionModel,
  SimpleFeatureSerialized,
} from '@jbrowse/core/util'

/** What a column reads of a named source's records: one op, over the
 * records `filter` passes. */
export interface SourceRead {
  aggregate: LookupAggregate
  filter?: FeatureFilter
}

/**
 * What a structure asks a variant-effect source for: AlphaMissense and
 * UniProt's features by the UniProt entry they number, ClinVar by the
 * transcript whose genome it reads.
 * `key` names the answer in the page-wide cache and tells a stale answer from
 * a current one; `recordsKey` names the source's records, which every column
 * reading them shares; `label` names the request in a message.
 */
export type VariantEffectRequest = {
  key: string
  label: string
} & (
  | {
      scheme: 'alphamissense' | 'uniprot'
      recordsKey: string
      accession: string
      read: SourceRead
    }
  | {
      scheme: 'clinvar'
      recordsKey: string
      build: ClinVarBuild
      assemblyName: string
      feature: SimpleFeatureSerialized
      read: SourceRead
    }
  | {
      scheme: 'genome-track'
      trackId: string
      stat: TrackStat
      scoreField?: string
      filter?: FeatureFilter
      assemblyName: string
      feature: SimpleFeatureSerialized
    }
)

function readKey({ aggregate, filter }: SourceRead) {
  return `${aggregate.op}:${aggregate.field}:${JSON.stringify(filter ?? [])}`
}

/**
 * AlphaMissense and UniProt's features number a UniProt entry, so a PDB entry
 * waits for SIFTS to name one. An isoform model is numbered for the isoform
 * while they number the entry, so it asks nothing.
 */
export function uniProtSourceAsk(
  scheme: 'alphamissense' | 'uniprot',
  {
    uniprotId,
    isoformAccession,
    isLoading,
  }: {
    uniprotId: string | undefined
    isoformAccession?: string
    isLoading: boolean
  },
  read: SourceRead,
): VariantEffectAsk {
  const source = VARIANT_EFFECT_SOURCE_NAMES[scheme]
  return isLoading
    ? { status: 'waiting' }
    : isoformAccession
      ? {
          status: 'unavailable',
          reason: `${source} are numbered for the canonical entry, not isoform ${isoformAccession}`,
        }
      : uniprotId
        ? {
            status: 'ready',
            request: {
              scheme,
              key: `${scheme}:${uniprotId}:${readKey(read)}`,
              recordsKey: `${scheme}:${uniprotId}`,
              label: uniprotId,
              accession: uniprotId,
              read,
            },
          }
        : {
            status: 'unavailable',
            reason: `No UniProt entry to place ${source} on`,
          }
}

/**
 * ClinVar is read off the genome under the structure's transcript, so it needs
 * the transcript and the assembly the genome view shows it on, which NCBI has
 * to publish a VCF for. `assemblyNames` are that assembly's names and aliases.
 */
export function clinVarAsk(
  {
    feature,
    assemblyName,
    assemblyNames,
  }: {
    feature: SimpleFeatureSerialized | undefined
    assemblyName: string | undefined
    assemblyNames: readonly string[]
  },
  read: SourceRead,
): VariantEffectAsk {
  const source = VARIANT_EFFECT_SOURCE_NAMES.clinvar
  const build = clinVarBuild(assemblyNames)
  if (!feature) {
    return {
      status: 'unavailable',
      reason: `No transcript to place ${source} on`,
    }
  }
  if (!assemblyName) {
    return {
      status: 'unavailable',
      reason: `No genome view to read ${source} on`,
    }
  }
  if (!build) {
    return {
      status: 'unavailable',
      reason: `NCBI publishes ${source} on GRCh38 and GRCh37, not ${assemblyName}`,
    }
  }
  const { refName, start, end, uniqueId } = feature
  if (isUnnumberedMitochondrion(refName, build)) {
    return {
      status: 'unavailable',
      reason: `${assemblyName}'s ${refName} is NC_001807, not the rCRS mitochondrion ClinVar's GRCh37 VCF numbers`,
    }
  }
  const name = [feature.name, feature.id].find(n => typeof n === 'string')
  const recordsKey = `clinvar:${build}:${assemblyName}:${refName}:${start}-${end}:${uniqueId}`
  return {
    status: 'ready',
    request: {
      scheme: 'clinvar',
      key: `${recordsKey}:${readKey(read)}`,
      recordsKey,
      label: name ?? `${refName}:${start + 1}-${end}`,
      build,
      assemblyName,
      feature,
      read,
    },
  }
}

/**
 * A genome track is read under the transcript's codons on the connected genome
 * view's assembly, so it needs the transcript and that view. `trackName`
 * labels the request in a message.
 */
export function genomeTrackAsk({
  trackId,
  trackName,
  stat,
  scoreField,
  filter,
  feature,
  assemblyName,
}: {
  trackId: string | undefined
  trackName: string | undefined
  stat: TrackStat
  scoreField?: string
  filter?: FeatureFilter
  feature: SimpleFeatureSerialized | undefined
  assemblyName: string | undefined
}): VariantEffectAsk {
  const source = VARIANT_EFFECT_SOURCE_NAMES['genome-track']
  if (!trackId) {
    return { status: 'unavailable', reason: 'No genome track is chosen' }
  }
  if (!feature) {
    return {
      status: 'unavailable',
      reason: `No transcript to place ${source} on`,
    }
  }
  if (!assemblyName) {
    return {
      status: 'unavailable',
      reason: `No genome view to read ${source} on`,
    }
  }
  const { refName, start, end, uniqueId } = feature
  return {
    status: 'ready',
    request: {
      scheme: 'genome-track',
      key: `genome-track:${assemblyName}:${trackId}:${stat}:${scoreField}:${JSON.stringify(filter)}:${refName}:${start}-${end}:${uniqueId}`,
      label: trackName ?? trackId,
      trackId,
      stat,
      scoreField,
      filter,
      assemblyName,
      feature,
    },
  }
}

// TP53's ClinVar slice is under 1 MB, but a stalled host should not leave a
// structure waiting on it for good
const DOWNLOAD_TIMEOUT_MS = 60_000

/**
 * Runs `task` against a timeout. The signal reaches the fetches, but not an
 * assembly load or the genome sequence RPC, so the whole task races it too.
 */
export function withTimeout<T>(
  task: (signal: AbortSignal) => Promise<T>,
  timeoutMs: number,
): Promise<T> {
  const signal = AbortSignal.timeout(timeoutMs)
  return Promise.race([
    task(signal),
    new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => {
        reject(new Error(`no answer in ${timeoutMs / 1000} s`))
      })
    }),
  ])
}

interface CacheEntry<T> {
  values: Promise<T>
  controller: AbortController
  waiters: number
  settled: boolean
}

/**
 * `load`'s answer, fetched once per key for every caller on the page. A
 * failure is forgotten, so the next call tries again. The download stops
 * once every caller's `signal` has aborted and it is still running, and the
 * next call for the key starts afresh. A `lingering` download waits out the
 * tick first, so a column whose read changed, which leaves and asks again at
 * once, keeps the source's download it shared.
 */
function joinFetch<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  signal: AbortSignal | undefined,
  lingering: boolean,
) {
  let entry = cache.get(key)
  if (!entry) {
    const controller = new AbortController()
    const created: CacheEntry<T> = {
      values: withTimeout(
        timeout => load(AbortSignal.any([timeout, controller.signal])),
        DOWNLOAD_TIMEOUT_MS,
      ),
      controller,
      waiters: 0,
      settled: false,
    }
    const forget = () => {
      created.settled = true
      if (cache.get(key) === created) {
        cache.delete(key)
      }
    }
    created.values.then(() => {
      created.settled = true
    }, forget)
    cache.set(key, created)
    entry = created
  }
  const waiting = entry
  const stopUnwaited = () => {
    if (waiting.waiters === 0 && !waiting.settled) {
      waiting.controller.abort()
      if (cache.get(key) === waiting) {
        cache.delete(key)
      }
    }
  }
  waiting.waiters++
  signal?.addEventListener(
    'abort',
    () => {
      waiting.waiters--
      if (lingering) {
        setTimeout(stopUnwaited, 0)
      } else {
        stopUnwaited()
      }
    },
    { once: true },
  )
  return waiting.values
}

async function sharedFetch<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  load: (signal: AbortSignal) => Promise<T>,
  signal?: AbortSignal,
  { lingering = false } = {},
) {
  signal?.throwIfAborted()
  return joinFetch(cache, key, load, signal, lingering)
}

const alphaMissenseCache = new Map<
  string,
  CacheEntry<ReturnType<typeof alphaMissenseRecords>>
>()

const clinVarCache = new Map<string, CacheEntry<SourceRecords>>()

async function fetchAlphaMissense(accession: string, signal: AbortSignal) {
  const response = await myfetch(
    `https://alphafold.ebi.ac.uk/files/AF-${accession}-F1-aa-substitutions.csv`,
    { signal },
  ).catch((e: unknown) => {
    throw e instanceof HttpError && e.status === 404
      ? new Error('AlphaFold DB publishes none for this entry', { cause: e })
      : e
  })
  return alphaMissenseRecords(parseAlphaMissense(await response.text()))
}

/**
 * A column's values of a source's records. A count or a distinct reads 0
 * where no record passes; another op that finds no number anywhere leaves
 * the structure grey and says why.
 */
function readRecords(
  records: SourceRecords,
  { read, label, scheme }: VariantEffectRequest & { read: SourceRead },
) {
  const values = reduceRecords(records, read.aggregate, read.filter)
  if (values.size === 0) {
    throw new VariantEffectRefusal(
      read.filter?.length
        ? `None of the ${records.records.length} ${VARIANT_EFFECT_SOURCE_NAMES[scheme]} for ${label} passes the filter ${featureFilterLabel(read.filter)}`
        : `No ${VARIANT_EFFECT_SOURCE_NAMES[scheme]} for ${label} carry a number in ${read.aggregate.field}`,
    )
  }
  return values
}

async function load(
  request: VariantEffectRequest,
  session: AbstractSessionModel,
  signal: AbortSignal,
): Promise<VariantEffectValues> {
  if (request.scheme === 'genome-track') {
    return {
      numbering: 'transcript',
      byPosition: await fetchTrackScores({
        session,
        trackId: request.trackId,
        stat: request.stat,
        scoreField: request.scoreField,
        filter: request.filter,
        feature: new SimpleFeature(request.feature),
        assemblyName: request.assemblyName,
        signal,
      }),
    }
  }
  if (request.scheme === 'clinvar') {
    const { fetchClinVarRecords } = await import('./clinVarSource')
    const records = await sharedFetch(
      clinVarCache,
      request.recordsKey,
      s =>
        fetchClinVarRecords({
          build: request.build,
          feature: new SimpleFeature(request.feature),
          assemblyName: request.assemblyName,
          session,
          signal: s,
        }),
      signal,
      { lingering: true },
    )
    return {
      numbering: 'transcript',
      byPosition: readRecords(records, request),
    }
  }
  if (request.scheme === 'uniprot') {
    const features = await loadUniProtFeatures(request.accession)
    return {
      numbering: 'uniprot',
      byPosition: readRecords(uniProtFeatureRecords(features), request),
    }
  }
  const records = await sharedFetch(
    alphaMissenseCache,
    request.recordsKey,
    s => fetchAlphaMissense(request.accession, s),
    signal,
    { lingering: true },
  )
  return {
    numbering: 'uniprot',
    sequence: records.sequence,
    byPosition: readRecords(records, request),
  }
}

const cache = new Map<string, CacheEntry<VariantEffectValues>>()

/**
 * A request's values, fetched once per key for every structure and view of
 * the page; a named source's records once per source key, for every column
 * that reads them (see sharedFetch).
 */
export function fetchVariantEffects(
  request: VariantEffectRequest,
  session: AbstractSessionModel,
  signal?: AbortSignal,
): Promise<VariantEffectValues> {
  return sharedFetch(cache, request.key, s => load(request, session, s), signal)
}
