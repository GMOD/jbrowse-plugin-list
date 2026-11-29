import { resolveStructureUrl, structureDisplayLabel } from 'p2s_mapper'

import { checkedFigure } from './markProblems'

import type { ColorSlots } from '../vendor/jbrowse-color/colorScale'
import type { LookupStep } from './color/setting'
import type { FIGURE_KEYS } from './markProblems'
import type { DistanceMeasurement } from './measurements'
import type { StructureFilter } from './residueFilter'
import type { ResidueMark } from './residueMarks'
import type { SavedCamera } from './savedCamera'
import type { ProteinSurface } from './surface'
import type { SimpleFeatureSerialized } from '@jbrowse/core/util'
import type {
  AlignmentAlgorithm,
  PairwiseAlignment,
  ResidueRanges,
} from 'p2s_mapper'

/**
 * One structure in a ProteinView, described declaratively. Every field maps
 * directly onto a Structure model property, so a spec is exactly the snapshot
 * MST hydrates — no imperative post-creation setup.
 */
export interface ProteinStructureSpec {
  url?: string
  data?: string
  // the name of the file `data` was read from, which labels the structure
  fileName?: string
  // shorthands resolved to `url` at hydration when neither url nor data is set:
  // uniprotId -> AlphaFold model, alphaFoldComplexId -> AlphaFold DB's
  // predicted complex, pdbId -> RCSB mmCIF
  uniprotId?: string
  alphaFoldComplexId?: string
  pdbId?: string
  // id of the LinearGenomeView this structure maps residues<->codons against
  connectedViewId?: string
  // transcript feature driving the genome<->protein mapping
  feature?: SimpleFeatureSerialized
  // protein sequence to align against; '' means use the structure's own
  userProvidedTranscriptSequence?: string
  // Each selection field takes one range or an array of them.
  // 0-based half-open structure-residue ranges lit on load, as if clicked
  initialSelection?: ResidueRanges
  // the same selection named by author residue numbers, inclusive, the way a
  // paper cites a site (R248 is { start: 248, end: 248 }); resolved through the
  // structure's own numbering once it loads
  initialResidues?: ResidueRanges
  // the same selection as 1-based inclusive residues of the transcript's own
  // translation, resolved through the alignment; exact for any structure the
  // transcript aligns to, so a domain map needs no per-entry numbering
  initialTranscriptResidues?: ResidueRanges
  pairwiseAlignment?: PairwiseAlignment
  // whether pairwiseAlignment came from outside and is used exactly as given;
  // defaults to true when a pairwiseAlignment is present
  alignmentImported?: boolean
  // mmCIF entity id the transcript maps to; chosen by alignment when absent
  mappedEntityId?: string
  // drawn in Mol* or not; a hidden structure stays mapped and superposed
  hidden?: boolean
  // what Mol* builds: absent for the first biological assembly, an assembly id
  // ('2') for another, or 'deposited' for every chain the file holds
  assembly?: string
  // author chain ids to draw, the rest left out; absent draws every chain
  chains?: string[]
  // which residues of those chains to draw, as a list of field predicates on
  // `residue` (auth_seq_id) and `chain` (auth_asym_id). A residue draws only
  // where every predicate holds and `chains` keeps its chain; absent draws
  // every residue
  filter?: StructureFilter
}

/**
 * A whole ProteinView described declaratively. Mirrors the top-level model
 * properties: there is no separate `init` channel, matching how the launchers
 * and gene-explorer already build the snapshot.
 */
export interface ProteinViewSpec {
  structures: ProteinStructureSpec[]
  displayName?: string
  height?: number
  showControls?: boolean
  showAlignment?: boolean
  showHighlight?: boolean
  showProteinTracks?: boolean
  compactTracks?: boolean
  trackHeight?: number
  showAllFeatureTracks?: boolean
  zoomToBaseLevel?: boolean
  autoScrollAlignment?: boolean
  encoding?: { color?: ColorSlots }
  transform?: readonly LookupStep[]
  alignmentAlgorithm?: AlignmentAlgorithm
  camera?: SavedCamera
  surface?: ProteinSurface
  distances?: DistanceMeasurement[]
  marks?: ResidueMark[]
  silhouettes?: boolean
  occlusion?: boolean
}

/** The figure properties of a view, which applyFigure sets at runtime. */
export type ProteinFigure = Pick<ProteinViewSpec, (typeof FIGURE_KEYS)[number]>

/**
 * The name a view gets when its snapshot carries none: the transcript it maps
 * and each structure's label, so a session written by hand or by a page opens
 * as "Protein view - TP53 - 1TUP" rather than "Untitled view".
 */
export function defaultDisplayName(structures: ProteinStructureSpec[]) {
  const featureName = structures.find(s => s.feature)?.feature?.name
  return [
    'Protein view',
    typeof featureName === 'string' ? featureName : undefined,
    ...structures.map(
      s =>
        (s.data === undefined ? undefined : s.fileName) ??
        structureDisplayLabel({
          url: resolveStructureUrl(s),
          data: s.data,
          uniprotId: s.uniprotId,
          alphaFoldComplexId: s.alphaFoldComplexId,
        }),
    ),
  ]
    .filter(s => !!s)
    .join(' - ')
}

/**
 * The single source of truth for turning a ProteinViewSpec into the snapshot
 * handed to `session.addView('ProteinView', ...)`. Every launch path funnels
 * through here so they can't drift into different subsets of the same view.
 * Throws on a mark or distance the spec's own structures cannot carry, which a
 * saved session's snapshot would only drop.
 */
export function proteinViewSnapshot(spec: ProteinViewSpec) {
  const { structures, ...view } = spec
  checkedFigure({ marks: view.marks, distances: view.distances }, structures)
  return {
    type: 'ProteinView' as const,
    ...view,
    structures: structures.map(structure => ({
      ...structure,
      userProvidedTranscriptSequence:
        structure.userProvidedTranscriptSequence ?? '',
    })),
  }
}
