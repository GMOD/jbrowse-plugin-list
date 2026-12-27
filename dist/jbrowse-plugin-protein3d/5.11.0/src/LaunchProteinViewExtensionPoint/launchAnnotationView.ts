import { SimpleFeature } from '@jbrowse/core/util'

import { clinVarTrackConfFor } from '../LaunchProteinView/components/clinVarTrackSource'
import {
  fetchEntryAnnotations,
  openProteinAnnotationView,
} from '../LaunchProteinView/components/launchProteinAnnotationView'
import { canAddTemporaryAssembly } from '../LaunchProteinView/components/proteinAssemblySetup'
import { describeMissingStructure } from '../LaunchProteinView/resolveGeneLaunch'
import { uniProtEntry } from '../LaunchProteinView/utils/uniprotAccession'
import { normalizeAnnotationLaunch } from './normalizeAnnotationLaunch'
import {
  resolveTranscriptLinkage,
  withConnectedGenomeView,
} from './transcriptLinkage'

import type { AbstractSessionModel } from '@jbrowse/core/util'

export interface AnnotationLaunchArgs {
  session: AbstractSessionModel
}

/** Fails by throwing, as `launchProteinView` does and for the same reason. */
export async function launchAnnotationView(args: AnnotationLaunchArgs) {
  const { session, ...given } = args
  const normalized = normalizeAnnotationLaunch(given)
  for (const warning of normalized.warnings) {
    console.warn(warning)
    session.notify(`Protein annotation view launch: ${warning}`, 'warning')
  }
  if ('error' in normalized) {
    throw new Error(normalized.error)
  }
  if (!canAddTemporaryAssembly(session)) {
    throw new Error(
      'this session cannot add the temporary assembly the view opens on',
    )
  }
  const { launch } = normalized
  const { named, resolved, connectedView, assemblyName } =
    await resolveTranscriptLinkage(session, launch, {
      findStructure: !launch.uniprotId,
    })
  const accession = launch.uniprotId ?? named?.uniprotId
  if (!accession) {
    throw new Error(
      launch.gene && named
        ? `${describeMissingStructure(launch.gene, named)}; name a uniprotId`
        : 'no UniProt entry to open',
    )
  }
  const entry = await fetchEntryAnnotations(session, uniProtEntry(accession))
  const transcript = resolved ? new SimpleFeature(resolved.feature) : undefined
  await withConnectedGenomeView(
    session,
    transcript
      ? { connectedViewId: launch.connectedViewId, connectedView }
      : {},
    connectedViewId =>
      openProteinAnnotationView({
        session,
        feature: transcript,
        selectedTranscript: transcript,
        entry,
        connectedViewId,
        connectedAssemblyName: assemblyName,
        clinVar: (linkage, idPrefix) =>
          clinVarTrackConfFor({ session, linkage, idPrefix }),
      }),
  )
  return args
}
