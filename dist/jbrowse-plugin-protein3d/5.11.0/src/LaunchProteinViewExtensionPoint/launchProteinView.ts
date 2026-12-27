import { SimpleFeature } from '@jbrowse/core/util'
import { coerceAlignmentAlgorithm } from 'p2s_mapper'

import { describeMissingStructure } from '../LaunchProteinView/resolveGeneLaunch'
import { maybeLaunchSideBySide } from '../LaunchProteinView/utils/sideBySide'
import { addProteinView } from '../ProteinView/addProteinView'
import {
  expandedColor,
  withColorMarks,
} from '../ProteinView/color/expandedColor'
import { checkedColorSetting } from '../ProteinView/color/setting'
import { proteinViewSnapshot } from '../ProteinView/proteinViewSpec'
import { errorMessage } from '../ProteinView/util'
import { resolveDatasetStructures } from './datasetLaunch'
import { resolveLaunchVariant } from './launchVariant'
import { normalizeLaunch } from './normalizeLaunch'
import { translateLaunchTranscript } from './resolveShortLaunch'
import {
  launchAssemblyName,
  resolveTranscriptLinkage,
  withConnectedGenomeView,
} from './transcriptLinkage'

import type {
  ProteinStructureSpec,
  ProteinViewSpec,
} from '../ProteinView/proteinViewSpec'
import type {
  LaunchStructure,
  LaunchViewSettings,
  NormalizedLaunch,
} from './normalizeLaunch'
import type { ConnectedViewSpec } from './resolveShortLaunch'
import type {
  AbstractSessionModel,
  SimpleFeatureSerialized,
} from '@jbrowse/core/util'

/**
 * The settings as the view takes them: the algorithm coerced to the model's
 * enumeration, and the color checked, its shorthands written out, with the
 * mark an `alignmentDomain` color draws its sites by. Throws on a color it
 * refuses.
 */
export function launchViewSettings({
  alignmentAlgorithm,
  encoding,
  transform,
  ...settings
}: LaunchViewSettings) {
  const lifted = expandedColor({ encoding, transform })
  const marks = Array.isArray(settings.marks)
    ? withColorMarks(settings.marks, lifted.marks)
    : (lifted.marks ?? settings.marks)
  return {
    ...settings,
    ...(marks === undefined ? {} : { marks }),
    alignmentAlgorithm:
      alignmentAlgorithm === undefined
        ? undefined
        : coerceAlignmentAlgorithm(alignmentAlgorithm),
    ...(lifted.encoding === undefined && lifted.transform === undefined
      ? {}
      : checkedColorSetting(lifted)),
  }
}

// The structure keys written on the launch itself are the one-structure
// shorthand, and `feature`, `userProvidedTranscriptSequence` and
// `connectedViewId` the defaults every entry of `structures` shares.
export interface LaunchArgs extends LaunchViewSettings, ProteinStructureSpec {
  session: AbstractSessionModel
  /**
   * the structures to open, each taking the launch's transcript (`feature`,
   * `userProvidedTranscriptSequence`, `connectedViewId`) unless it names its
   * own; absent, the launch's own structure members name one
   */
  structures?: LaunchStructure[]
  /**
   * the protein sequence to align against; absent, the translation of the
   * transcript the launch finds through `transcriptId`, `gene` or `feature`
   */
  userProvidedTranscriptSequence?: string
  /**
   * a gene name, looked up in the assembly's text search index; alone it
   * launches the gene's AlphaFold model beside a genome view on the gene
   */
  gene?: string
  /**
   * a dataset of the config's protein3d.datasets, whose structure listed under
   * `transcriptId`, else `gene`, the launch opens
   */
  datasetId?: string
  /**
   * the transcript the structures map to, matched with or without its version;
   * among the `gene`'s transcripts, else found on a track at `connectedView`'s
   * `loc`
   */
  transcriptId?: string
  /** 'chr17:7674220 C>T' or 'chr17:7674220', placed on the transcript */
  variant?: string
  /**
   * the view's `encoding` (see ProteinViewSpec), checked on launch, an
   * `alignmentDomain` color adding its sites mark
   */
  encoding?: ProteinViewSpec['encoding']
  /** the view's `transform` lookup steps (see ProteinViewSpec), checked on launch */
  transform?: ProteinViewSpec['transform']
  /**
   * a genome view the launch opens and connects: a LinearGenomeView spec
   * entry's `assembly`, `loc` and `tracks`
   */
  connectedView?: ConnectedViewSpec
  /**
   * place a connectedView this launch creates beside the protein view; unset,
   * the launch dialog's stored preference decides
   */
  sideBySide?: boolean
}

/**
 * The structures a launch opens, given the AlphaFold model its `gene` lookup
 * picked for the transcript, an isoform's for an isoform transcript. That
 * model fills only the structure the launch leaves to the gene; every entry of
 * `structures` names its own source, so `{ uniprotId: 'P04637' }` there opens
 * the canonical model beside any transcript.
 */
export function withGeneModel(
  { requested, geneModel }: Pick<NormalizedLaunch, 'requested' | 'geneModel'>,
  named: { url?: string } | undefined,
) {
  return named && geneModel
    ? requested.map(s => ({ ...s, url: named.url }))
    : requested
}

/**
 * Each structure with the transcript it maps through, its own or the launch's,
 * and that transcript's protein: as written, else translated, else the
 * launch's. One with none of these opens unmapped. `warnings` names each
 * transcript that could not be translated and what its structure took instead.
 * An alignment the launch supplies needs no protein.
 */
export async function withTranscripts(
  structures: readonly LaunchStructure[],
  {
    feature: launchFeature,
    sequence: launchSequence,
    translate,
  }: {
    feature?: SimpleFeatureSerialized
    sequence?: string
    translate: (
      transcript: SimpleFeatureSerialized,
      connectedViewId: string | undefined,
    ) => Promise<string>
  },
) {
  const warnings = new Set<string>()
  const proteinOf = async (s: LaunchStructure) => {
    const feature = s.feature ?? launchFeature
    const written =
      s.userProvidedTranscriptSequence ??
      (s.feature ? undefined : launchSequence)
    if (written !== undefined || !feature || s.pairwiseAlignment) {
      return written
    }
    try {
      return await translate(feature, s.connectedViewId)
    } catch (e) {
      warnings.add(
        launchSequence === undefined
          ? `${errorMessage(e)}; its structure opens unmapped`
          : `${errorMessage(e)}; its structure is aligned to the launch's \`userProvidedTranscriptSequence\`, and maps to the wrong codons if that is another transcript's protein`,
      )
      return launchSequence
    }
  }
  return {
    structures: await Promise.all(
      structures.map(async s => ({
        ...s,
        feature: s.feature ?? launchFeature,
        userProvidedTranscriptSequence: await proteinOf(s),
      })),
    ),
    warnings,
  }
}

/**
 * A LaunchView point is a transformer, so the launch returns its extendee. A
 * failure throws: the host launches a spec through
 * `evaluateAsyncExtensionPointStrict`, reports the error on screen, and tells
 * `jb.addView` the launch failed rather than that it opened a genome view.
 */
export async function launchProteinView(args: LaunchArgs) {
  const { session, ...launch } = args
  const warn = (warnings: Iterable<string>) => {
    for (const warning of warnings) {
      console.warn(warning)
      session.notify(`Protein view launch: ${warning}`, 'warning')
    }
  }
  const normalized = normalizeLaunch(
    await resolveDatasetStructures(session, launch),
  )
  warn(normalized.warnings)
  if ('error' in normalized) {
    throw new Error(normalized.error)
  }
  const { geneModel, linkage } = normalized
  const {
    uniprotId,
    transcriptId,
    userProvidedTranscriptSequence,
    feature,
    connectedViewId,
    connectedView: givenConnectedView,
    gene,
    sideBySide,
    variant,
  } = linkage
  const settings = launchViewSettings(normalized.settings)

  // A gene name alone: the host's text search finds the gene, and the
  // launch dialog's defaults pick its isoform and AlphaFold model. A
  // structure, transcript or locus the spec names wins over those. The
  // short form instead derives the feature and sequence from the
  // connected track, and the same mapping applies to every structure.
  const { named, resolved, connectedView, assemblyName } =
    await resolveTranscriptLinkage(
      session,
      {
        gene,
        transcriptId,
        uniprotId,
        feature,
        userProvidedTranscriptSequence,
        connectedView: givenConnectedView,
        connectedViewId,
      },
      { findStructure: geneModel === 'required' },
    )
  if (gene && named && geneModel === 'required' && !named.url) {
    throw new Error(
      `${describeMissingStructure(gene, named)}; name a ${named.uniprotId ? 'pdbId or url' : 'uniprotId or pdbId'}`,
    )
  }
  const launchFeature = feature ?? resolved?.feature
  const { structures, warnings } = await withTranscripts(
    withGeneModel(normalized, named),
    {
      feature: launchFeature,
      sequence:
        resolved?.userProvidedTranscriptSequence ??
        userProvidedTranscriptSequence,
      translate: (transcript, ownViewId) =>
        translateLaunchTranscript({
          session,
          assemblyName:
            launchAssemblyName(session, { connectedViewId: ownViewId }) ??
            assemblyName,
          transcript: new SimpleFeature(transcript),
        }),
    },
  )
  warn(warnings)
  const placedVariant = variant
    ? await resolveLaunchVariant({
        session,
        variant,
        structures,
        launchFeature,
        assemblyName,
      })
    : undefined
  const requested = placedVariant?.structures ?? structures

  const { proteinView, ownsConnectedView } = await withConnectedGenomeView(
    session,
    { connectedViewId, connectedView },
    async (resolvedConnectedViewId, ownsConnectedView) => ({
      ownsConnectedView,
      proteinView: await addProteinView(
        session,
        proteinViewSnapshot({
          ...settings,
          displayName: settings.displayName ?? named?.displayName,
          structures: requested.map(s => ({
            ...s,
            connectedViewId: s.connectedViewId ?? resolvedConnectedViewId,
          })),
        }),
      ),
    }),
  )
  if (placedVariant) {
    session.addHighlight(placedVariant.highlight)
  }
  if (ownsConnectedView) {
    maybeLaunchSideBySide(session, proteinView.id, sideBySide)
  }
  return args
}
