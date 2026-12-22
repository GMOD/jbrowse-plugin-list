import { readConfObject } from '@jbrowse/core/configuration'
import { parseLocString } from '@jbrowse/core/util'
import { stripTrailingVersion } from 'p2s_mapper'

import { codingTranscripts } from '../LaunchProteinView/codingFeature'
import { fetchProteinSeq } from '../LaunchProteinView/utils/translateTranscripts'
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

// `transcript_id` because Ensembl's GFF3 prefixes the ID (`transcript:ENST…`),
// and the protein's accession because a bacterial or viral gene has no other
// name for what it codes for
export function transcriptMatches(transcript: Feature, transcriptId: string) {
  const target = stripTrailingVersion(transcriptId)
  return [
    transcript.get('name'),
    transcript.get('id'),
    transcript.get('transcript_id'),
    transcript.id(),
    transcript.get('protein_id'),
    ...(transcript.get('subfeatures') ?? []).map(sub => sub.get('protein_id')),
  ].some(
    candidate =>
      typeof candidate === 'string' &&
      (candidate === transcriptId ||
        stripTrailingVersion(candidate) === target),
  )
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

async function findTranscript({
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
    for (const feat of feats) {
      const hit = codingTranscripts(feat).find(t =>
        transcriptMatches(t, transcriptId),
      )
      if (hit) {
        return hit
      }
    }
  }
  return undefined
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
  const transcript = await findTranscript({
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

  const userProvidedTranscriptSequence = await fetchProteinSeq({
    session,
    assemblyName,
    feature: transcript,
  })
  if (!userProvidedTranscriptSequence) {
    throw new Error(
      `could not translate a protein sequence for "${transcriptId}"`,
    )
  }

  return {
    feature: transcript.toJSON(),
    userProvidedTranscriptSequence,
  }
}
