import { addProteinView } from '../../ProteinView/addProteinView'
import { proteinViewSnapshot } from '../../ProteinView/proteinViewSpec'
import { clinVarTrackConfFor } from '../components/clinVarTrackSource'
import { launchProteinAnnotationView } from '../components/launchProteinAnnotationView'
import { canAddTemporaryAssembly } from '../components/proteinAssemblySetup'
import { maybeLaunchSideBySide } from './sideBySide'
import { getGeneDisplayName, getTranscriptDisplayName } from './util'

import type { ProteinStructureSpec } from '../../ProteinView/proteinViewSpec'
import type { TemporaryAssemblySession } from '../components/proteinAssemblySetup'
import type { LaunchingGenomeView } from './genomeView'
import type { AbstractSessionModel, Feature } from '@jbrowse/core/util'

interface LaunchViewParams {
  session: AbstractSessionModel
  view: LaunchingGenomeView
  feature: Feature
  selectedTranscript?: Feature
  uniprotId?: string
}

/** Where one structure of a launch comes from, and the UniProt entry a
 * structure from a url is a model of, when its source says */
export type StructureSource = Pick<
  ProteinStructureSpec,
  'url' | 'data' | 'fileName' | 'alphaFoldComplexId' | 'uniprotId'
>

interface Launch3DExtraParams {
  /** one view of them all, the rest superposed onto the first */
  sources: StructureSource[]
  userProvidedTranscriptSequence?: string
}

export function formatViewName(
  prefix: string,
  feature?: Feature,
  selectedTranscript?: Feature,
  uniprotId?: string,
) {
  return [
    ...new Set([
      prefix,
      uniprotId,
      getGeneDisplayName(feature),
      getTranscriptDisplayName(selectedTranscript),
    ]),
  ]
    .filter(s => !!s)
    .join(' - ')
}

export async function launch3DProteinView({
  session,
  view,
  feature,
  selectedTranscript,
  uniprotId,
  sources,
  userProvidedTranscriptSequence,
  sideBySide,
}: Omit<LaunchViewParams, 'view'> &
  Launch3DExtraParams & {
    view: { id: string }
    // explicit override; when undefined the launch-dialog localStorage
    // preference decides (left genome | right protein)
    sideBySide?: boolean
  }) {
  const snap = proteinViewSnapshot({
    displayName: formatViewName(
      'Protein view',
      feature,
      selectedTranscript,
      uniprotId,
    ),
    structures: sources.map(source => ({
      ...source,
      userProvidedTranscriptSequence,
      feature: selectedTranscript?.toJSON(),
      connectedViewId: view.id,
    })),
  })
  const proteinView = await addProteinView(session, snap)
  maybeLaunchSideBySide(session, proteinView.id, sideBySide, view.id)
  return proteinView
}

/**
 * The entry a 1D view opens for an accession. UniProt publishes features for
 * the entry, not for `P04637-7`, whose GFF is a header alone. The view aligns
 * the transcript to the entry's sequence, so an isoform's residues still land
 * on their own codons.
 */
export function uniProtEntry(uniprotId: string) {
  return uniprotId.replace(/-\d+$/, '')
}

// The 1D annotation view adds a temporary assembly, so it requires a session
// that takes one and a known uniprotId. Demanding both in the signature forces
// callers to narrow up front — there's no silent no-op when a wide session or
// missing id slips through.
async function launch1DProteinView({
  session,
  view,
  feature,
  selectedTranscript,
  uniprotId,
  confidenceUrl,
  sideBySide,
}: Omit<LaunchViewParams, 'session' | 'uniprotId'> & {
  session: AbstractSessionModel & TemporaryAssemblySession
  uniprotId: string
  confidenceUrl?: string
  // explicit only: left undefined the view is added below
  sideBySide?: boolean
}) {
  // An isoform's pLDDT is in the isoform's numbering and has no place on the
  // entry
  const entry = uniProtEntry(uniprotId)
  await launchProteinAnnotationView({
    session,
    selectedTranscript,
    feature,
    uniprotId: entry,
    confidenceUrl: entry === uniprotId ? confidenceUrl : undefined,
    connectedViewId: view.id,
    connectedAssemblyName: view.assemblyNames[0],
    sideBySide,
    clinVar: (linkage, idPrefix) =>
      clinVarTrackConfFor({ session, linkage, idPrefix }),
  })
}

// What the launches below are CALLED, shared for the same reason their
// availability is: the AlphaFold and Foldseek menus offer the same actions, and
// had drifted to different names ("Launch 3D protein structure view" vs "Launch
// 3D protein view"). Two names for one action reads as two actions.
export const PROTEIN_LAUNCH_LABELS = {
  '3d': 'Launch 3D protein structure view',
  '1d': 'Launch 1D protein annotation view',
} as const

// The 1D-annotation launch has the same availability rule on both the AlphaFold
// and Foldseek launch menus: a session that takes a temporary assembly, and a
// uniprotId. The tracks ride on the view, so a session that refuses session
// tracks (`disableAddTracks`) still qualifies. Returning it as a ready-to-run
// thunk (or undefined when unavailable) is the single source of truth — an
// unavailable action is unrepresentable rather than a menu item that silently
// no-ops.
export function getConditionalProteinLaunches({
  session,
  view,
  feature,
  selectedTranscript,
  uniprotId,
  confidenceUrl,
  sideBySide,
}: LaunchViewParams & {
  confidenceUrl?: string
  // A function is read when the launch runs, for a caller whose answer is a
  // stored preference that may change while its menu stays mounted
  sideBySide?: boolean | (() => boolean)
}) {
  const assemblySession = canAddTemporaryAssembly(session) ? session : undefined
  return {
    launch1D:
      assemblySession && uniprotId
        ? () =>
            launch1DProteinView({
              session: assemblySession,
              view,
              feature,
              selectedTranscript,
              uniprotId,
              confidenceUrl,
              sideBySide:
                typeof sideBySide === 'function' ? sideBySide() : sideBySide,
            })
        : undefined,
  }
}
