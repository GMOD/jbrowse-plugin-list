import { resolveStructureUrl, structureDisplayLabel } from 'p2s_mapper'

import { checkedFigure } from './markProblems'
import {
  filterPairLines,
  liftChains,
  transformPairLines,
} from './residueFilter'

import type { ColorChannel, LookupStep } from './color/setting'
import type { FIGURE_KEYS, FigurePart } from './markProblems'
import type { DistanceMeasurementInput } from './measurements'
import type { StructureFilter } from './residueFilter'
import type { ResidueMarkInput } from './residueMarks'
import type { SavedCamera } from './savedCamera'
import type { SuperposeOn } from './superposeOn'
import type { ProteinSurfaceInput } from './surface'
import type { SimpleFeatureSerialized } from '@jbrowse/core/util'
import type {
  AlignmentAlgorithm,
  PairwiseAlignment,
  ResidueRanges,
} from 'p2s_mapper'

/**
 * How the alignment panel spends its width: a letter per column, scrolling,
 * or the whole alignment fitted to the panel
 */
export type AlignmentZoom = 'residues' | 'fit'

/**
 * One structure in a ProteinView, described declaratively. Every field maps
 * directly onto a Structure model property, so a spec is exactly the snapshot
 * MST hydrates — no imperative post-creation setup.
 */
export interface ProteinStructureSpec {
  /** the structure file, mmCIF or PDB, sniffed from its content */
  url?: string
  /** the structure file's text, in place of a `url` */
  data?: string
  /** the name of the file `data` was read from, which labels the structure */
  fileName?: string
  /**
   * a UniProt accession, resolved to its AlphaFold model's `url` when neither
   * `url` nor `data` is set
   */
  uniprotId?: string
  /**
   * an AlphaFold DB predicted complex, resolved to its `url` when neither
   * `url` nor `data` is set
   */
  alphaFoldComplexId?: string
  /** a PDB entry, resolved to its RCSB mmCIF `url` when neither `url` nor
   * `data` is set */
  pdbId?: string
  /** id of the LinearGenomeView this structure maps residues and codons
   * against */
  connectedViewId?: string
  /** the transcript feature the genome-to-protein mapping follows */
  feature?: SimpleFeatureSerialized
  /**
   * the protein sequence to align against; '' aligns the structure's own, as
   * absent does in a snapshot, where in a launch absent takes the translation of
   * the structure's own `feature`, else the launch's
   */
  userProvidedTranscriptSequence?: string
  /**
   * residues selected on load as if clicked, as 0-based half-open
   * structure-residue ranges `{ start, end }`, one or a list
   */
  initialSelection?: ResidueRanges
  /**
   * residues selected on load, named by author residue numbers, inclusive, as
   * a paper cites a site: R248 is `{ start: 248, end: 248 }`; resolved through
   * the structure's own numbering once it loads
   */
  initialResidues?: ResidueRanges
  /**
   * residues selected on load, as 1-based inclusive positions of the
   * transcript's own translation, resolved through the alignment: exact for
   * any structure the transcript aligns to, so a domain map needs no per-entry
   * numbering
   */
  initialTranscriptResidues?: ResidueRanges
  /**
   * the transcript-to-structure alignment; absent, computed once the structure
   * loads against the transcript
   */
  pairwiseAlignment?: PairwiseAlignment
  /**
   * `pairwiseAlignment` came from outside and is used exactly as given;
   * true by default when a pairwiseAlignment is present
   */
  alignmentImported?: boolean
  /** the mmCIF entity the transcript maps to; chosen by alignment when absent */
  mappedEntityId?: string
  /**
   * drawn in Mol* or not, as `surface.show` is; a structure left out stays
   * mapped and superposed. Absent draws it
   */
  show?: boolean
  /**
   * what Mol* builds: absent for the first biological assembly, an assembly id
   * ('2') for another, or 'deposited' for every chain the file holds
   */
  assembly?: string
  /**
   * author chain ids to draw, the rest left out; absent draws every chain. A
   * shorthand the view stores as `{ field: 'chain', oneOf: chains }` in front
   * of `filter`
   */
  chains?: string[]
  /**
   * which residues of those chains to draw, as field predicates over the
   * residue table: `residue` (auth_seq_id), `chain` (auth_asym_id), the
   * residue's own properties and the lookup columns. A residue draws only where
   * every predicate holds and `chains` keeps its chain; absent draws every
   * residue
   */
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
  alignmentZoom?: 'residues' | 'fit'
  encoding?: { color?: ColorChannel }
  transform?: readonly LookupStep[]
  alignmentAlgorithm?: AlignmentAlgorithm
  camera?: SavedCamera
  surface?: ProteinSurfaceInput
  distances?: DistanceMeasurementInput[]
  marks?: ResidueMarkInput[]
  silhouettes?: FigurePart | boolean
  occlusion?: FigurePart | boolean
  superposeOn?: SuperposeOn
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
 * Throws on a mark or distance the spec's own structures cannot carry, and on
 * a predicate's `equal` beside `oneOf`, which a saved session draws with a
 * notice.
 */
export function proteinViewSnapshot(spec: ProteinViewSpec) {
  const { structures, ...view } = spec
  return {
    type: 'ProteinView' as const,
    ...checkedFigure(view, structures.map(liftChains), {}, [
      ...filterPairLines(structures, 'structures'),
      ...transformPairLines(view.transform),
    ]),
    structures: structures.map(structure => ({
      ...structure,
      userProvidedTranscriptSequence:
        structure.userProvidedTranscriptSequence ?? '',
    })),
  }
}
