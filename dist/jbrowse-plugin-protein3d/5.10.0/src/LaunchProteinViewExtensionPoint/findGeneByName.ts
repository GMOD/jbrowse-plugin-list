import { readConfObject } from '@jbrowse/core/configuration'
import { parseLocString } from '@jbrowse/core/util'

import {
  codingTranscripts,
  isCodingFeature,
  mayCode,
} from '../LaunchProteinView/codingFeature'
import {
  resolveGeneLaunch,
  sessionGeneLaunchHost,
} from '../LaunchProteinView/resolveGeneLaunch'
import { formatViewName } from '../LaunchProteinView/utils/launchViewUtils'
import { getGeneDisplayName } from '../LaunchProteinView/utils/util'
import {
  featureTrackConfig,
  findTranscript,
  getTrackId,
} from './resolveShortLaunch'

import type { ConnectedViewSpec } from './resolveShortLaunch'
import type { AbstractSessionModel, Feature } from '@jbrowse/core/util'

interface FoundGene {
  feature: Feature
  trackId: string
}

// what a gene is called, and what else it is found by
const OWN_NAMES = ['gene_name', 'gene', 'name', 'id', 'gene_id', 'locus_tag']
const SYNONYMS = ['old_locus_tag', 'gene_synonym']

function namesOf(features: readonly Feature[], attributes: readonly string[]) {
  return features
    .flatMap(f => attributes.map(attribute => f.get(attribute)))
    .flat()
    .filter(value => typeof value === 'string')
}

/** How closely a name is a gene's, its transcripts' names included: its own as
 * written, its own in another case, then a synonym */
const NAME_MATCHES = ['exact', 'anyCase', 'synonym'] as const

function nameMatch(gene: Feature, name: string) {
  const named = [gene, ...codingTranscripts(gene)]
  const own = namesOf(named, OWN_NAMES)
  const lower = name.toLowerCase()
  const isName = (value: string) => value.toLowerCase() === lower
  return own.includes(name)
    ? 'exact'
    : own.some(isName)
      ? 'anyCase'
      : namesOf(named, SYNONYMS).some(isName)
        ? 'synonym'
        : undefined
}

/**
 * What a spec naming only a gene launches: the gene's transcript and
 * translation, the AlphaFold model of its UniProt entry, and a genome view on
 * the gene with the track the index found it in. A `connectedView` the spec
 * carries keeps its own `loc` and `tracks`.
 */
export async function resolveGeneNameLaunch({
  session,
  gene,
  transcriptId,
  uniprotId,
  findStructure,
  connectedView,
  assemblyName,
}: {
  session: AbstractSessionModel
  gene: string
  transcriptId?: string
  uniprotId?: string
  findStructure?: boolean
  connectedView?: ConnectedViewSpec
  assemblyName: string | undefined
}) {
  if (!assemblyName) {
    throw new Error('no assembly to look the gene up on')
  }
  const { feature, trackId } = await findGeneByName({
    session,
    gene,
    assemblyName,
    trackIds: (connectedView?.tracks ?? [])
      .map(getTrackId)
      .filter(t => t !== undefined),
    preferredLoc: connectedView?.loc,
  })
  const preferred = transcriptId
    ? findTranscript(codingTranscripts(feature), transcriptId)
    : undefined
  if (transcriptId && !preferred) {
    throw new Error(`transcript "${transcriptId}" not found in ${gene}`)
  }
  const launch = await resolveGeneLaunch({
    host: sessionGeneLaunchHost(session, assemblyName),
    feature,
    preferredTranscriptId: preferred?.id(),
    uniprotId,
    findStructure,
  })
  if (preferred && launch.transcript.id() !== preferred.id()) {
    throw new Error(
      `could not translate a protein sequence for "${transcriptId}"`,
    )
  }
  return {
    feature: launch.transcript.toJSON(),
    userProvidedTranscriptSequence: launch.userProvidedTranscriptSequence,
    uniprotId: launch.uniprotId,
    lookupError: launch.lookupError,
    url: launch.url,
    displayName: formatViewName(
      'Protein view',
      feature,
      launch.transcript,
      launch.uniprotId,
    ),
    connectedView: {
      ...connectedView,
      assembly: assemblyName,
      loc:
        connectedView?.loc ??
        `${feature.get('refName')}:${feature.get('start') + 1}-${feature.get('end')}`,
      tracks: connectedView?.tracks ?? [trackId],
    },
  }
}

interface HitAssembly {
  isValidRefName: (refName: string) => boolean
  getCanonicalRefName: (refName: string) => string | undefined
}

interface SearchHit {
  getLocation: () => string | undefined
  getTrackId: () => string | undefined
}

interface HitRegion {
  refName: string
  start: number
  end: number
}

function parsedLoc(loc: string, assembly: HitAssembly) {
  try {
    const parsed = parseLocString(loc, refName =>
      assembly.isValidRefName(refName),
    )
    return {
      ...parsed,
      refName: assembly.getCanonicalRefName(parsed.refName) ?? parsed.refName,
    }
  } catch {
    return undefined
  }
}

function hitRegion(hit: SearchHit, assembly: HitAssembly) {
  const loc = hit.getLocation()
  const parsed = loc ? parsedLoc(loc, assembly) : undefined
  return parsed?.start !== undefined && parsed.end !== undefined
    ? { refName: parsed.refName, start: parsed.start, end: parsed.end }
    : undefined
}

function hitTrackIds(hit: SearchHit, trackIds: readonly string[]) {
  const hitTrackId = hit.getTrackId()
  return new Set([...(hitTrackId ? [hitTrackId] : []), ...trackIds])
}

interface NamedGene extends FoundGene {
  match: (typeof NAME_MATCHES)[number]
  coding: boolean
  /** on the refName of the genome view the launch names, or none is named */
  preferred: boolean
  region: HitRegion
}

function isSameGene(a: NamedGene, b: NamedGene) {
  return (
    getGeneDisplayName(a.feature) === getGeneDisplayName(b.feature) ||
    (a.region.refName === b.region.refName &&
      a.feature.get('start') === b.feature.get('start') &&
      a.feature.get('end') === b.feature.get('end'))
  )
}

/**
 * The coding gene a name means among all that answer to it: one of that name,
 * as written before in another case, then on the preferred refName. A synonym
 * names a gene only where it is no other gene's name or synonym, so it throws
 * where one is.
 */
function chooseGene(genes: readonly NamedGene[], name: string) {
  const coding = genes
    .filter(g => g.coding)
    .toSorted(
      (a, b) =>
        NAME_MATCHES.indexOf(a.match) - NAME_MATCHES.indexOf(b.match) ||
        Number(b.preferred) - Number(a.preferred),
    )
  const [best] = coding
  if (best?.match === 'synonym') {
    const symbols = coding
      .filter((g, i) => !coding.slice(0, i).some(h => isSameGene(g, h)))
      .map(g => getGeneDisplayName(g.feature))
    if (genes.some(g => g.match !== 'synonym')) {
      throw new Error(
        `"${name}" is a gene with no coding sequence, and a synonym of ${symbols.join(' and ')}; name ${symbols.join(' or ')} to open that`,
      )
    }
    if (symbols.length > 1) {
      throw new Error(
        `"${name}" is a synonym of ${symbols.join(' and ')}; name one of them`,
      )
    }
  }
  return best
}

/**
 * The gene a name means under the search hits (`chooseGene`), preferring the
 * refName of `preferredLoc`, the genome view the launch names. A hit whose
 * location the assembly cannot parse is passed over. Once a gene of exactly
 * that name is found, only hits on the preferred refName are fetched, and once
 * one of that name in any case is, a fetch that fails is passed over.
 */
export async function geneUnderHits({
  name,
  hits,
  assembly,
  trackIds,
  preferredLoc,
  featuresIn,
}: {
  name: string
  hits: readonly SearchHit[]
  assembly: HitAssembly
  trackIds: readonly string[]
  preferredLoc?: string
  featuresIn: (region: HitRegion, trackId: string) => Promise<Feature[]>
}) {
  const preferredRefName = preferredLoc
    ? parsedLoc(preferredLoc, assembly)?.refName
    : undefined
  const genes: NamedGene[] = []
  const found = (...matches: NamedGene['match'][]) =>
    genes.filter(g => g.coding && matches.includes(g.match))
  for (const hit of hits) {
    const region = hitRegion(hit, assembly)
    const preferred =
      preferredRefName === undefined || region?.refName === preferredRefName
    for (const trackId of region ? hitTrackIds(hit, trackIds) : []) {
      const exact = found('exact')
      if (
        region &&
        !exact.some(g => g.preferred) &&
        (preferred || exact.length === 0)
      ) {
        const features = await featuresIn(region, trackId).catch(
          (e: unknown) => {
            if (found('exact', 'anyCase').length === 0) {
              throw e
            }
            return []
          },
        )
        for (const feature of features) {
          const coding = isCodingFeature(feature)
          const match =
            coding || mayCode(feature.get('type'))
              ? nameMatch(feature, name)
              : undefined
          if (match) {
            genes.push({ feature, trackId, match, coding, preferred, region })
          }
        }
      }
    }
  }
  return chooseGene(genes, name)
}

/** Why no gene was found, naming the hits the assembly could not place. */
export function noGeneFound({
  gene,
  assemblyName,
  hits,
  assembly,
}: {
  gene: string
  assemblyName: string
  hits: readonly SearchHit[]
  assembly: HitAssembly
}) {
  const unplaced = hits.flatMap(hit => {
    const loc = hit.getLocation()
    return loc && !hitRegion(hit, assembly) ? [loc] : []
  })
  const unplacedNote =
    unplaced.length > 0
      ? `; ${unplaced.length} of the ${hits.length} search hits name a location ${assemblyName} cannot place, such as "${unplaced[0]}"; an index written with other reference names (chr17 for 17) needs refName aliases on the assembly`
      : ''
  return hits.length > 0
    ? `no coding gene named "${gene}" in the tracks the ${assemblyName} search index names${unplacedNote}`
    : `no search result for "${gene}" on ${assemblyName}; the assembly needs a text search index covering a gene track`
}

/**
 * The coding gene a name means on an assembly, through the host's text search
 * index: the same lookup the genome view's search box runs, followed by a
 * fetch of the features under each hit from the track the index names.
 * `trackIds` are searched too, for an index that names no track.
 */
export async function findGeneByName({
  session,
  gene,
  assemblyName,
  trackIds = [],
  preferredLoc,
}: {
  session: AbstractSessionModel
  gene: string
  assemblyName: string
  trackIds?: string[]
  preferredLoc?: string
}): Promise<FoundGene> {
  const { textSearchManager, assemblyManager, rpcManager } = session
  if (!textSearchManager) {
    throw new Error('this session has no text search to look a gene up with')
  }
  const assembly = await assemblyManager.waitForAssembly(assemblyName)
  if (!assembly) {
    throw new Error(`assembly "${assemblyName}" not found`)
  }
  const hits = await textSearchManager.search(
    { queryString: gene, searchType: 'exact' },
    assemblyName,
  )
  const found = await geneUnderHits({
    name: gene,
    hits,
    assembly,
    trackIds,
    preferredLoc,
    featuresIn: async (region, trackId) => {
      const conf = featureTrackConfig(session, trackId)
      return conf
        ? // eslint-disable-next-line no-restricted-syntax -- a declarative launch's lookup has no dialog to cancel it or report into
          rpcManager.call('getFeatures', 'CoreGetFeatures', {
            adapterConfig: readConfObject(conf, 'adapter'),
            regions: [{ assemblyName, ...region }],
          })
        : []
    },
  })
  if (!found) {
    throw new Error(noGeneFound({ gene, assemblyName, hits, assembly }))
  }
  return found
}
