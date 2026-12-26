import { readConfObject } from '@jbrowse/core/configuration'
import { parseLocString } from '@jbrowse/core/util'

import { codingTranscripts } from '../LaunchProteinView/codingFeature'
import {
  bareId,
  transcriptIds,
  unversioned,
} from '../LaunchProteinView/utils/structureDatasets'
import { fetchProteinSeq } from '../LaunchProteinView/utils/translateTranscripts'
import { getTranscriptDisplayName } from '../LaunchProteinView/utils/util'
import { trackConfigNode } from '../trackConfigNode'

import type { AnyConfigurationModel } from '@jbrowse/core/configuration'
import type {
  AbstractSessionModel,
  Feature,
  SimpleFeatureSerialized,
} from '@jbrowse/core/util'

export interface ConnectedViewSpec {
  loc?: string
  assembly?: string
  tracks?: (string | Record<string, unknown>)[]
}

export interface ResolvedShortLaunch {
  feature: SimpleFeatureSerialized
  userProvidedTranscriptSequence: string
}

export function getTrackId(track: string | Record<string, unknown>) {
  if (typeof track === 'string') {
    return track
  }
  const { trackId } = track
  return typeof trackId === 'string' ? trackId : undefined
}

/** The accession of each row under a transcript, a cleavage product's too: it
 * is all that names SARS-CoV-2's nsp12, which the file lists under ORF1ab */
function rowProteinIds(transcript: Feature) {
  return (transcript.get('subfeatures') ?? [])
    .map(row => row.get('protein_id'))
    .filter(id => typeof id === 'string')
}

/**
 * The transcript an id names, with or without its version. The id as written
 * wins over another version of it, since TAIR numbers a gene's isoforms that
 * way: `AT1G01010.2` is not `AT1G01010.1`.
 */
export function findTranscript(transcripts: Feature[], transcriptId: string) {
  const id = bareId(transcriptId)
  const base = unversioned(id)
  const listed = transcripts.map(transcript => ({
    transcript,
    ids: [
      transcript.id(),
      ...transcriptIds(transcript),
      ...rowProteinIds(transcript),
    ].map(bareId),
  }))
  return (
    listed.find(({ ids }) => ids.includes(id)) ??
    listed.find(({ ids }) => ids.some(i => unversioned(i) === base))
  )?.transcript
}

// Gene models live on feature tracks; a spec's variant or alignments track
// would be fetched for nothing
export function featureTrackConfig(
  session: AbstractSessionModel,
  trackId: string,
) {
  const entry = session.getTrackById(trackId)
  return entry?.type === 'FeatureTrack'
    ? trackConfigNode(session, entry)
    : undefined
}

async function fetchTranscript({
  session,
  trackConfs,
  region,
  transcriptId,
}: {
  session: AbstractSessionModel
  trackConfs: AnyConfigurationModel[]
  region: { assemblyName: string; refName: string; start: number; end: number }
  transcriptId: string
}) {
  for (const trackConf of trackConfs) {
    const feats = await session.rpcManager.call(
      'getFeatures',
      'CoreGetFeatures',
      // eslint-disable-next-line no-restricted-syntax -- a declarative launch's lookup has no dialog to cancel it or report into
      {
        adapterConfig: readConfObject(trackConf, 'adapter'),
        regions: [region],
      },
    )
    const hit = findTranscript(feats.flatMap(codingTranscripts), transcriptId)
    if (hit) {
      return hit
    }
  }
  return undefined
}

/** A launch's transcript as protein, or an error naming the transcript */
export async function translateLaunchTranscript({
  session,
  assemblyName,
  transcript,
}: {
  session: AbstractSessionModel
  assemblyName: string | undefined
  transcript: Feature
}) {
  const name = getTranscriptDisplayName(transcript) || transcript.id()
  if (!assemblyName) {
    throw new Error(
      `the transcript "${name}" is translated on one assembly, and this launch names none while the session holds several; give \`connectedView.assembly\`, a \`connectedViewId\` or its \`userProvidedTranscriptSequence\``,
    )
  }
  const protein = await fetchProteinSeq({
    session,
    assemblyName,
    feature: transcript,
  })
  if (!protein) {
    throw new Error(`could not translate a protein sequence for "${name}"`)
  }
  return protein
}

/**
 * Headless counterpart of the interactive structure list → TranscriptSelector
 * flow. Given a `transcriptId` and a connected genome view spec, it derives the
 * two things a ProteinView structure needs beyond its file: the transcript
 * `feature` (for the genome↔protein mapping) and the translated protein
 * sequence (for the alignment). Every failure throws with a descriptive message
 * so the caller can surface it — nothing degrades silently to an unlinked
 * structure.
 */
export async function resolveShortLaunch({
  session,
  transcriptId,
  connectedView,
}: {
  session: AbstractSessionModel
  transcriptId: string
  connectedView?: ConnectedViewSpec
}): Promise<ResolvedShortLaunch> {
  const assemblyName = connectedView?.assembly
  const loc = connectedView?.loc
  const trackSpecs = connectedView?.tracks ?? []
  if (!loc) {
    throw new Error(
      '`transcriptId` is looked up through `connectedView: { assembly, loc, tracks }`, and this launch gives no `connectedView` with a loc; a `connectedViewId` alone does not supply one',
    )
  }
  if (!assemblyName) {
    throw new Error(
      '`transcriptId` is looked up on one assembly, and this launch names none while the session holds several; give `connectedView.assembly` or a `connectedViewId`',
    )
  }

  const assembly = await session.assemblyManager.waitForAssembly(assemblyName)
  if (!assembly) {
    throw new Error(`assembly "${assemblyName}" not found`)
  }

  const parsed = parseLocString(loc, refName =>
    assembly.isValidRefName(refName),
  )
  if (parsed.start === undefined || parsed.end === undefined) {
    throw new Error(`could not parse a start-end region from loc "${loc}"`)
  }
  const region = {
    assemblyName,
    refName: assembly.getCanonicalRefName(parsed.refName) ?? parsed.refName,
    start: parsed.start,
    end: parsed.end,
  }

  const trackIds = trackSpecs.map(getTrackId).filter(t => t !== undefined)
  const transcript = await fetchTranscript({
    session,
    trackConfs: trackIds.flatMap(trackId => {
      const conf = featureTrackConfig(session, trackId)
      return conf ? [conf] : []
    }),
    region,
    transcriptId,
  })
  if (!transcript) {
    throw new Error(
      `transcript "${transcriptId}" not found at ${loc} in the feature tracks of [${trackIds.join(', ')}]`,
    )
  }

  return {
    feature: transcript.toJSON(),
    userProvidedTranscriptSequence: await translateLaunchTranscript({
      session,
      assemblyName,
      transcript,
    }),
  }
}
