import { formatViewName } from '../utils/launchViewUtils'
import { maybeLaunchSideBySide } from '../utils/sideBySide'
import { setupProteinAssembly } from './proteinAssemblySetup'
import {
  fetchUniProtFeatureTypes,
  proteinTrackConfs,
} from './proteinTrackSetup'

import type { Protein1DLinkage } from '../../Protein1DLinkage'
import type { TemporaryAssemblySession } from './proteinAssemblySetup'
import type { ProteinTrackConf } from './proteinTrackSetup'
import type { Feature } from '@jbrowse/core/util'

interface TrackLaunchingView {
  id: string
  launchTrack: (
    trackId: string,
    options: { inlineConf: Record<string, unknown> },
  ) => Promise<unknown>
  navToLocString: (loc: string, assemblyName: string) => Promise<unknown>
}

// No `addSessionTrackConf`: the host rejects a session track naming a
// temporary assembly, so the type keeps the tracks on the view
export interface ProteinAnnotationSession extends TemporaryAssemblySession {
  addView: (
    typeName: 'LinearGenomeView',
    snapshot: {
      type: 'LinearGenomeView'
      displayName: string
      proteinLinkage: Protein1DLinkage | undefined
    },
  ) => object
  notifyError: (message: string, error?: unknown) => void
  assemblyManager: {
    has: (name: string) => boolean
  }
}

function isTrackLaunchingView(view: object): view is TrackLaunchingView {
  return (
    'id' in view &&
    typeof view.id === 'string' &&
    'launchTrack' in view &&
    typeof view.launchTrack === 'function' &&
    'navToLocString' in view &&
    typeof view.navToLocString === 'function'
  )
}

/** The ClinVar track for a linked transcript, or none where the genome's
 * build has no ClinVar VCF; see clinVarTrackSource. */
export type ClinVarTrackSource = (
  linkage: Protein1DLinkage,
  idPrefix: string,
) => Promise<ProteinTrackConf | undefined>

interface AnnotationViewArgs {
  session: ProteinAnnotationSession
  feature?: Feature
  selectedTranscript?: Feature
  uniprotId: string
  confidenceUrl?: string
  connectedViewId?: string
  connectedAssemblyName?: string
  clinVar?: ClinVarTrackSource
  /** Split the view off to the right of the genome view. Left undefined the
   * view is added below, whatever the launch dialog's stored preference says:
   * only the dialog passes it. */
  sideBySide?: boolean
}

export async function launchProteinAnnotationView(args: AnnotationViewArgs) {
  // Fetched before anything is added: a failed download would otherwise
  // leave a temporary assembly behind with no view on it
  const featureTypes = await fetchUniProtFeatureTypes(args.uniprotId)
  await openProteinAnnotationView({ ...args, featureTypes })
}

/** The view, once the entry's feature types are in hand. */
export async function openProteinAnnotationView({
  session,
  feature,
  selectedTranscript,
  uniprotId,
  confidenceUrl,
  connectedViewId,
  connectedAssemblyName,
  featureTypes,
  clinVar,
  sideBySide,
}: AnnotationViewArgs & { featureTypes: string[] }) {
  // A second view of an entry, another isoform's say, shares the first's
  // assembly; adding it again makes the host warn. `has`, because `get` reports
  // an unknown name to every plugin that resolves assemblies, and on a
  // jbrowse.org/ucsc config the Hubs plugin then probes jbrowse.org/ucsc/P04637/
  // and logs two 404s.
  if (!session.assemblyManager.has(uniprotId)) {
    setupProteinAssembly(session, uniprotId)
  }

  // The linkage drives the 1D<->genome hover highlight. It is a property of
  // the view (see Protein1DLinkage) so it is saved with the session.
  const proteinLinkage: Protein1DLinkage | undefined =
    connectedViewId && selectedTranscript
      ? {
          connectedViewId,
          assemblyName: connectedAssemblyName,
          feature: selectedTranscript.toJSON(),
          uniprotId,
        }
      : undefined

  const view = session.addView('LinearGenomeView', {
    type: 'LinearGenomeView',
    displayName: formatViewName(
      'Protein annotations',
      feature,
      selectedTranscript,
      uniprotId,
    ),
    proteinLinkage,
  })
  if (!isTrackLaunchingView(view)) {
    throw new Error('The host added a view that cannot open tracks')
  }
  // Only when asked: maybeLaunchSideBySide falls back to the stored preference
  // on undefined, which would move the callers that never passed it
  if (sideBySide !== undefined) {
    maybeLaunchSideBySide(session, view.id, sideBySide, connectedViewId)
  }

  const idPrefix = `${view.id}-${uniprotId}`
  const open = async (conf: ProteinTrackConf) => {
    try {
      // the host reports a config it rejects itself and resolves undefined
      await view.launchTrack(conf.trackId, { inlineConf: conf })
    } catch (e) {
      session.notifyError(`Could not open the ${conf.name} track: ${e}`, e)
    }
  }
  // ClinVar waits on the transcript's alignment to the entry and a range read
  // of NCBI's VCF, so it is asked for first and opened last, after the tracks
  // that need only the entry
  const clinVarTrack =
    proteinLinkage && clinVar
      ? clinVar(proteinLinkage, idPrefix).catch((e: unknown) => {
          session.notifyError(`Could not open the ClinVar track: ${e}`, e)
          return undefined
        })
      : undefined

  // Each config rides on its track in this view, not in the session's track
  // list: the host rejects a session track naming a temporary assembly, and
  // the track selector lists session tracks only, so every track opens here
  // or is unreachable
  for (const conf of proteinTrackConfs({
    uniprotId,
    featureTypes,
    confidenceUrl,
    idPrefix,
  })) {
    await open(conf)
  }
  await view.navToLocString(uniprotId, uniprotId)

  const conf = await clinVarTrack
  if (conf) {
    await open(conf)
  }
}
