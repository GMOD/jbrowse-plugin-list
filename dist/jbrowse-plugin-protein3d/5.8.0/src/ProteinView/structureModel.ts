import { SimpleFeature, getSession, getTrackName } from '@jbrowse/core/util'
import {
  type Instance,
  addDisposer,
  getParent,
  isAlive,
  types,
} from '@jbrowse/mobx-state-tree'
import { autorun, when } from 'mobx'
import {
  alignmentCol,
  alignmentLength,
  alignmentQuality,
  entityAlignedTo,
  entityLabel,
  fusionPartnerPositions,
  getAlphaFoldComplexId,
  getPdbIdFromUrl,
  getUniprotIdFromAlphaFoldTarget,
  locateStructureResidue,
  locateTranscriptResidue,
  makeCoordinateMapper,
  makeLabelSeqIdIndex,
  mappedStructureIdentity,
  positionRangeRuns,
  rangeList,
  rangeToLabelSeqIds,
  residueInsertionCode,
  residueLabel,
  residueNumber,
  residueRuns,
  resolveStructureUrl,
  stripStopCodon,
  structureDisplayLabel,
  structurePos,
  toLabelSeqIds,
  transcriptPos,
  transcriptRuns,
  unmapStructurePositions,
} from 'p2s_mapper'

import { genomeToTranscriptSeqMapping } from '../mappings'
import { loadPdbEntry } from '../pdbEntryCache'
import {
  connectedAlignmentDomains,
  msaColumnStatus,
  domainRows,
} from './alignmentDomains'
import {
  colorColumn,
  givenValues,
  isKeyedBySite,
  lookupColumns,
  valuesByPosition,
  valuesBySite,
} from './color/setting'
import { connectedHoverTranscriptPos } from './connectedHover'
import {
  CHAR_WIDTH,
  MINOR_FEATURE_TYPES,
  trackGapOf,
  trackHeightOf,
} from './constants'
import {
  exonLabel,
  exonStatus,
  exonsByTranscriptPosition,
  transcriptExons,
  withExon,
} from './exons'
import { complexMembersLabel, fileUniProtMappings } from './fileUniProt'
import { frameResidues } from './frameSelection'
import {
  codonLocus,
  hoverReadout,
  partnerName,
  partnerReadout,
} from './hoverReadout'
import {
  clickProteinToGenome,
  navigateToResidues,
  structureRangesToGenomeRegions,
} from './proteinToGenomeMapping'
import {
  filterColumns,
  isPlacedField,
  liftChains,
  tablePredicates,
} from './residueFilter'
import { colorFieldOf, markColumns, textFieldOf } from './residueMarks'
import { residueSites } from './residueSites'
import { confidenceCells, hydrophobicityCells, rowScale } from './residueTracks'
import {
  residueValuesStatus,
  siteValuesStatus,
  transcriptPositionStatus,
} from './residueValuesStatus'
import {
  sessionHighlightResidues,
  withoutLabelledResidues,
} from './sessionHighlights'
import { makeStructureAligner } from './structureAligner'
import { DEPOSITED_MODEL } from './structurePipeline'
import { structureReport } from './structureReport'
import { structureUniProt } from './structureUniProt'
import { type MolstarLocationInfo } from './subscribeMolstarInteraction'
import { assemblyNaming, errorMessage } from './util'
import { makeVariantEffectLoader } from './variantEffectLoader'
import {
  clinVarAsk,
  fetchVariantEffects,
  genomeTrackAsk,
  uniProtSourceAsk,
} from './variantEffectSource'
import { variantEffectStatus } from './variantEffectStatus'
import { givesValue, saysNoValue } from './variantEffects'

import type { FieldPresets } from '../vendor/jbrowse-color/colorScale'
import type { ConnectedDomains, DomainRow } from './alignmentDomains'
import type { ColorSetting } from './color/setting'
import type { ResidueIdsByEntity } from './drawnResidueIds'
import type { ExonStatus, ResidueExon, TranscriptExons } from './exons'
import type { FieldPredicate } from './fieldPredicates'
import type {
  EntityConfidence,
  StructureAssembly,
  StructureData,
} from './loadStructureData'
import type { AlignmentZoom, ProteinStructureSpec } from './proteinViewSpec'
import type { StructureFilter } from './residueFilter'
import type { FilterMark, MarkTable } from './residueMarks'
import type { SelectionTarget } from './residueRanges'
import type { ResidueTable } from './residueSelection'
import type { ResidueSites } from './residueSites'
import type { ResidueMark } from './sessionHighlights'
import type { SuperpositionOutcome } from './superpositionOutcome'
import type {
  VariantEffectAsk,
  VariantEffectState,
} from './variantEffectLoader'
import type { StatusSeverity, VariantEffectStatus } from './variantEffectStatus'
import type { ColumnValues } from './variantEffects'
import type { SimpleFeatureSerialized } from '@jbrowse/core/util'
import type { Region as IRegion } from '@jbrowse/core/util/types'
import type { LinearGenomeViewModel } from '@jbrowse/plugin-linear-genome-view'
import type { Structure as MolstarStructure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'
import type {
  AlignmentAlgorithm,
  CoordinateMapper,
  Entity,
  EntitySelection,
  PairwiseAlignment,
  ResidueLocation,
  ResidueMapping,
  ResidueRange,
  ResidueRanges,
  ScoredAlignment,
  UniProtStructureMapping,
} from 'p2s_mapper'

type LGV = LinearGenomeViewModel
// `connectedViewId` comes from a spec, which can name any view of the session
function isGenomeView(view: { id: string }): view is LGV {
  return 'assemblyNames' in view
}
type MaybePairwiseAlignment = PairwiseAlignment | undefined

/** Alignment columns, both ends inclusive */
interface ColumnRange {
  start: number
  end: number
}

interface PartnerResidue {
  entity: Entity
  structureSeqPos: number
  chain: string
}

function chainAgainstItself(seq: string): PairwiseAlignment {
  const row = { id: 'structure', seq }
  return { consensus: '|'.repeat(seq.length), alns: [row, row] }
}

interface StructureStatus {
  message: string
  severity: StatusSeverity
}

function note(
  message: string | undefined,
  severity: StatusSeverity = 'info',
): StructureStatus | undefined {
  return message === undefined ? undefined : { message, severity }
}

interface ColumnStatus {
  pending: boolean
  placed?: ColumnValues<number | string>
  message?: string
  severity?: StatusSeverity
  /** why a placed field cannot be read, for a line that names it otherwise */
  reason?: string
  /** empty as a matter of course, which a mark draws nothing for unremarked */
  quiet?: boolean
}

function failed(name: string, reason: string): ColumnStatus {
  return {
    pending: false,
    reason,
    message: `The filter on ${name} draws nothing: ${reason}`,
  }
}

function filterColumnStatus(
  name: string,
  read: ColumnStatus,
  entityMapped: boolean,
): ColumnStatus {
  const waiting =
    read.pending || (!read.placed && !read.message && !entityMapped)
  return waiting || givesValue(read.placed)
    ? { ...read, pending: waiting }
    : { ...read, ...failed(name, read.message ?? 'no residue has a value') }
}

export interface ParentProteinView {
  zoomToBaseLevel: boolean
  alignmentZoom: AlignmentZoom
  autoScrollAlignment: boolean
  showHighlight: boolean
  showProteinTracks: boolean
  compactTracks: boolean
  trackHeight: number | undefined
  showAllFeatureTracks: boolean
  alignmentAlgorithm: AlignmentAlgorithm
  colorSetting: ColorSetting
  colorPresets: FieldPresets
  molstarPluginContext: PluginContext | undefined
  settled: boolean
  addNotice: (notice: unknown) => void
  resizeTracks: (distance: number) => void
  clearSelection: () => void
  filterMarksOn: (structure: unknown) => readonly FilterMark[]
  indexOfStructure: (structure: unknown) => number
}

// one instance, so a residue change under a genome or MSA hover leaves
// hoverGenomeHighlights' consumers alone
const NO_REGIONS: IRegion[] = []

const NO_RESIDUES: ResidueIdsByEntity = new Map()

const NO_RESIDUE_KEYS: ReadonlyMap<
  MolstarStructure,
  ReadonlySet<number>
> = new Map()

const NO_VARIANT_EFFECTS: Readonly<Record<string, VariantEffectState>> = {}

let structuresMade = 0

function nextStructureId() {
  structuresMade++
  return `structure-${structuresMade}`
}

/**
 * #stateModel ProteinStructure
 * One structure of a ProteinView, an entry of its `structures`: the file it
 * loads, the transcript it maps to and the residues lit on load
 */
const Structure = types
  .model({
    /**
     * #property
     */
    url: types.maybe(types.string),
    /**
     * #property
     */
    data: types.maybe(types.string),
    /**
     * #property
     * The name of the file `data` was read from, which labels the structure
     */
    fileName: types.maybe(types.string),
    /**
     * #property
     * UniProt accession of the structure: the one a `{ uniprotId }` shorthand
     * asked for, or the one an AlphaFold url names. With no url the structure
     * loader asks AlphaFold DB which of the accession's models to open and
     * fills in `url` — the files an accession has are the API's answer, not a
     * filename this plugin can spell.
     */
    uniprotId: types.maybe(types.string),
    /**
     * #property
     * AlphaFold DB's id for a predicted complex, `AF-0000000066211449`: the
     * one an `{ alphaFoldComplexId }` shorthand asked for. With no url the
     * structure loader asks AlphaFold DB for the model's file and fills in
     * `url`, as it does for a `uniprotId`.
     */
    alphaFoldComplexId: types.maybe(types.string),
    /**
     * #property
     */
    connectedViewId: types.maybe(types.string),
    /**
     * #property
     * Transcript row first, structure row second, each spelling its whole
     * sequence. Once the entities load, an imported one moves
     * `mappedEntityId` to the chain it spells (see entityAlignedTo); one that
     * spells no chain is recomputed, against the stored chain when that is a
     * protein.
     */
    pairwiseAlignment: types.frozen<MaybePairwiseAlignment>(),
    /**
     * #property
     */
    feature: types.frozen<SimpleFeatureSerialized | undefined>(),
    /**
     * #property
     * Optional so a hand-authored `structures: [{ url }]` snapshot hydrates
     * without this field; empty means "use the structure's own sequence".
     */
    userProvidedTranscriptSequence: types.optional(types.string, ''),
    /**
     * #property
     * Declarative seed for the persistent selection: 0-based, half-open
     * structure-residue ranges `{ start, end }`, one or an array of them, lit
     * on load as if clicked — magenta in the 3D structure, a band per run on
     * the connected genome view, and the ranges in the alignment.
     */
    initialSelection: types.frozen<ResidueRanges | undefined>(),
    /**
     * #property
     * The same seed named by author residue numbers, inclusive, as a paper
     * cites a site: `{ start: 248, end: 248 }` for p53's R248 whichever
     * fragment the crystal holds. Resolved through the mapped entity's
     * numbering once the structure loads; selects only residues numbered in
     * range, so a fusion partner numbered apart stays unselected.
     */
    initialResidues: types.frozen<ResidueRanges | undefined>(),
    /**
     * #property
     * The seed named by 1-based inclusive residues of the transcript's own
     * translation, the numbering a UniProt feature or a domain map counts in.
     * Resolved through the alignment once it exists, selecting the runs of
     * structure residues the transcript pairs with, so it lands on the right
     * residues of any structure the transcript aligns to.
     */
    initialTranscriptResidues: types.frozen<ResidueRanges | undefined>(),
    /**
     * #property
     * mmCIF entity the transcript maps to. Chosen by alignment when the
     * structure loads (see chooseMappedEntity), or by the user through the
     * chain picker. Persisted beside `pairwiseAlignment` because that
     * alignment is against this entity's sequence: restoring one without the
     * other would light chain A's residues with chain C's alignment.
     */
    mappedEntityId: types.maybe(types.string),
    /**
     * #property
     * Whether `pairwiseAlignment` came from outside, pasted in the manual
     * import or written into a spec, rather than computed here. An imported
     * alignment is used exactly as given, fusion partners included.
     */
    alignmentImported: types.optional(types.boolean, false),
    /**
     * #property
     * Drawn in the 3D canvas, as `surface.show` is; `false` leaves it out, and
     * mapping, superposition and the header row carry on, so showing it again
     * needs no reload.
     */
    show: types.optional(types.boolean, true),
    /**
     * #property
     * What Mol* builds from the file: absent for the entry's first biological
     * assembly (Mol*'s default), an assembly id such as `'2'` for another, or
     * `'deposited'` for the deposited model, every chain the file holds. An
     * NMR ensemble builds each model whole whatever this says.
     */
    assembly: types.maybe(types.string),
    /**
     * #property
     * Which residues are drawn, as field predicates over the residue table
     * the color reads too (see residueFilter): one rung of a filament is
     * `[{ field: 'chain', oneOf: ['A'] }]`, which a spec's `chains` lifts to,
     * CCR5's Δ32 allele `[{ field: 'residue', lte: 184 }]`, an AlphaFold
     * model without its low-confidence residues
     * `[{ field: 'plddt', gte: 70 }]`. The rest stay loaded, mapped and
     * highlighted but are not drawn. Absent draws every residue.
     */
    filter: types.frozen<StructureFilter | undefined>(),
  })
  .volatile(() => ({
    /**
     * #volatile
     * The id the `structure` color keys this structure by, which neither a
     * reorder nor another structure's removal changes
     */
    structureId: nextStructureId(),
    /**
     * #volatile
     * The persistent selection as sorted, disjoint 0-based half-open
     * structure-position runs, empty when nothing is selected. A click sets
     * one; a spec or focusResidues may set several.
     */
    clickedStructureRanges: [] as readonly ResidueRange[],
    /**
     * #volatile
     * Whether the selection is a spec's seed the user has not since replaced
     * or put down, which is what the camera frames on load.
     */
    seedLit: false,
    /**
     * #volatile
     * Whether the user has set or cleared the selection, after which a seed
     * that resolves late is dropped rather than overruling them.
     */
    selectionTouched: false,

    /**
     * #volatile
     * Where the hover came from: the 3D structure (or this view's alignment
     * panel), the connected genome view, or a connected MSA view.
     * hoverGenomeHighlights draws only the first, since the other two mark
     * their own pointer on the genome.
     */
    hoverPosition: undefined as
      | {
          structureSeqPos?: number
          chain?: string
          source: 'structure' | 'genome' | 'msa'
        }
      | undefined,
    /**
     * #volatile
     * The hovered residue of a chain other than the mapped one, such as a
     * heterodimer's partner, which the header names; see partnerPosition
     */
    partnerHover: undefined as PartnerResidue | undefined,
    /**
     * #volatile
     * The partner chain last clicked, whose gene, which only an AlphaFold DB
     * complex's file names, the header offers to go to
     */
    clickedPartner: undefined as Entity | undefined,
    /**
     * #volatile
     */
    entities: undefined as Entity[] | undefined,
    /**
     * #volatile
     * Per-entity B-factor / pLDDT keyed by label_seq_id. Drives the
     * confidence feature track.
     */
    structureConfidence: undefined as EntityConfidence[] | undefined,
    /**
     * #volatile
     */
    isMouseInAlignment: false,
    /**
     * #volatile
     * Width of the alignment panel's scrolling area, px, which a fitted
     * alignment divides among its columns
     */
    panelWidth: 0,
    /**
     * #volatile
     * Why no alignment could be computed, when the structure has sequences but
     * none was alignable: every protein chain over the DP ceiling, or no
     * protein chain at all. Without it the header shows "Loading pairwise
     * alignment" forever and the ready signal never fires.
     */
    alignmentSkipped: undefined as string | undefined,
    /**
     * #volatile
     * Whether `mappedEntityId` has been chosen by alignment or checked
     * against an imported alignment since the entities loaded
     */
    entityChosen: false,
    /**
     * #volatile
     * An alignment is running in the RPC worker. Not one state with
     * entityChosen and alignmentSkipped: a chain pick aligns after the entity
     * is chosen, and a skipped structure keeps its reason until a pick lands.
     */
    aligning: false,
    /**
     * #volatile
     * The chain the user picked whose alignment is still running
     */
    pendingEntityId: undefined as string | undefined,
    /**
     * #volatile
     * The Mol* structures this model's load produced, one per model of the
     * file, captured from the loader rather than looked up by position in
     * `hierarchy.current.structures` — that array is ordered by load
     * completion, so with two structures in flight index N can be another
     * model's geometry. Empty until the load lands in the current plugin: a
     * load that builds none throws.
     */
    molstarStructures: new Array<MolstarStructure>(),
    /**
     * #volatile
     * The residues the load's representations draw, by entity
     */
    drawnResidueIds: NO_RESIDUES,
    /**
     * #volatile
     * Mol*'s residue indices of the residues the filter passes, by Mol*
     * structure, once the fields it reads per residue are known; highlights
     * and the alignment sites keep to them
     */
    filterResidueKeys: NO_RESIDUE_KEYS,
    /**
     * #volatile
     * The biological assemblies the loaded entry lists
     */
    assemblies: new Array<StructureAssembly>(),
    /**
     * #volatile
     * The `assembly` the current load was built with; the loader rebuilds the
     * structure when it differs from `assembly`.
     */
    loadedAssembly: undefined as string | undefined,
    /**
     * #volatile
     * How the last superposition placed this structure on the view's first,
     * undefined for that one and while it is the only one loaded
     */
    superposition: undefined as SuperpositionOutcome | undefined,
    /**
     * #volatile
     * The alignment columns a hovered feature bar covers, inclusive runs: one
     * for most, and a bond's two ends
     */
    alignmentHoverRanges: [] as readonly ColumnRange[],
    /**
     * #volatile
     * The uniqueId of the currently selected protein feature (for persistent highlight)
     */
    selectedFeatureId: undefined as string | undefined,
    /**
     * #volatile
     * Set of feature track types that are hidden
     */
    hiddenFeatureTypes: new Set<string>(),
    /**
     * #volatile
     * Set of feature track types expanded to show every overlapping feature on
     * its own lane (collapsed types draw all features on a single row)
     */
    expandedFeatureTypes: new Set<string>(),
    /**
     * #volatile
     * SIFTS' UniProt segments for an RCSB entry, undefined until fetched and
     * for any other structure. Drives the UniProt feature tracks and keeps a
     * fusion partner's residues out of the mapping (see `alignment`).
     */
    uniProtMappings: undefined as UniProtStructureMapping[] | undefined,
    /**
     * #volatile
     */
    uniProtMappingsError: undefined as unknown,
    /**
     * #volatile
     * The key of what each source the view reads asked for this structure,
     * and the values once they arrive, by the name of the field or lookup
     * column that reads the source
     */
    variantEffects: NO_VARIANT_EFFECTS,
    /**
     * #volatile
     * Why this structure could not be shown: a failed download, an unparseable
     * file, an alignment that threw. Per structure rather than a view-wide
     * banner, because with several open "Failed to fetch" names none of them.
     * Named `error` because that is what reads it from outside: jb2hubs'
     * `scripts/checkProteinLaunches.ts` asks each structure of a live session
     * whether it failed.
     */
    error: undefined as unknown,
    /**
     * #volatile
     * Whether `error` is the load's, which Retry loads again, rather than an
     * alignment's
     */
    loadFailed: false,
    /**
     * #volatile
     * Bumped by retryLoad; the loader leaves a failed load alone until it
     * changes or the plugin does
     */
    loadAttempt: 0,
    /**
     * #volatile
     * Bumped by retrySifts; a failed SIFTS request stands until it changes
     */
    siftsAttempt: 0,
    /**
     * #volatile
     * The AlphaFold file an attempt is loading, kept as `url` only once it
     * loads, so a 404 is asked about again rather than saved
     */
    resolvedUrl: undefined as string | undefined,
  }))
  .actions(self => ({
    /**
     * #action
     */
    retryLoad() {
      self.loadAttempt += 1
    },
    /**
     * #action
     */
    retrySifts() {
      self.siftsAttempt += 1
    },
    /**
     * #action
     * The file the accession's structure lives in, once the loader has asked
     * AlphaFold DB for it. Stored, so a saved session reopens the same model.
     */
    setUrl(url: string) {
      self.url = url
      self.resolvedUrl = undefined
    },
    /**
     * #action
     */
    setResolvedUrl(url: string | undefined) {
      self.resolvedUrl = url
    },
    /**
     * #action
     */
    setError(error: unknown) {
      self.error = error
      self.loadFailed = false
    },
    /**
     * #action
     */
    setLoadError(error: unknown) {
      self.error = error
      self.loadFailed = true
    },
    setUniProtMappings(mappings?: UniProtStructureMapping[], error?: unknown) {
      self.uniProtMappings = mappings
      self.uniProtMappingsError = error
    },
    setVariantEffects(slot: string, state: VariantEffectState | undefined) {
      self.variantEffects = state
        ? { ...self.variantEffects, [slot]: state }
        : Object.fromEntries(
            Object.entries(self.variantEffects).filter(([key]) => key !== slot),
          )
    },
    setDrawnResidueIds(ids: ResidueIdsByEntity) {
      self.drawnResidueIds = ids
    },
    setFilterResidueKeys(
      keys: ReadonlyMap<MolstarStructure, ReadonlySet<number>>,
    ) {
      self.filterResidueKeys = keys
    },
    setStructureData(data: StructureData) {
      self.entities = data.entities
      self.structureConfidence = data.confidence
      self.molstarStructures = data.molstarStructures ?? []
      self.drawnResidueIds = data.drawnResidueIds ?? NO_RESIDUES
      self.assemblies = data.assemblies ?? []
      self.loadedAssembly = data.assembly
    },
    /**
     * #action
     */
    hideFeatureType(type: string) {
      self.hiddenFeatureTypes = new Set([...self.hiddenFeatureTypes, type])
    },
    /**
     * #action
     */
    showAllFeatureTypes() {
      self.hiddenFeatureTypes = new Set()
    },
    /**
     * #action
     */
    toggleFeatureTypeExpanded(type: string) {
      const next = new Set(self.expandedFeatureTypes)
      if (next.has(type)) {
        next.delete(type)
      } else {
        next.add(type)
      }
      self.expandedFeatureTypes = next
    },
    /**
     * #action
     * Drops the handles, which belong to the plugin the structure was
     * unloaded from, so the loader loads it again.
     */
    clearMolstarStructures() {
      self.molstarStructures = []
      self.drawnResidueIds = NO_RESIDUES
    },
  }))
  .views(self => ({
    /**
     * #getter
     */
    get loadedToMolstar() {
      return self.molstarStructures.length > 0
    },
    /**
     * #getter
     * Ids of every Mol* model the load produced, all of an ensemble's models
     * included; see interactionPosition.
     */
    get molstarModelIds() {
      return self.molstarStructures.flatMap(s =>
        s.models.map((m): string => m.id),
      )
    },
    /**
     * #getter
     * The load's first model, which stands for the whole load where Mol*
     * takes one structure: framing, focus, and removal, which goes by the
     * trajectory and so takes every model with it.
     */
    get molstarStructure(): MolstarStructure | undefined {
      return self.molstarStructures[0]
    },
    /**
     * #getter
     * The residues of every model the load produced, which values keyed by
     * site are placed on; undefined until it lands
     */
    get residueSites(): ResidueSites | undefined {
      return self.molstarStructures.length > 0
        ? residueSites(self.molstarStructures)
        : undefined
    },
    /**
     * #getter
     */
    get connectedView() {
      const { views } = getSession(self)
      return views.filter(isGenomeView).find(f => f.id === self.connectedViewId)
    },
  }))
  .actions(self => ({
    /**
     * #action
     */
    setClickedStructureRanges(ranges: readonly ResidueRange[]) {
      self.clickedStructureRanges = ranges
      self.selectionTouched = true
      self.seedLit = false
    },
    /**
     * #action
     * Lights a resolved seed, unless the user got to the selection first.
     */
    applySeed(ranges: readonly ResidueRange[]) {
      if (!self.selectionTouched) {
        self.clickedStructureRanges = ranges
        self.seedLit = ranges.length > 0
      }
    },
    /**
     * #action
     */
    setAlignmentHoverRanges(ranges: readonly ColumnRange[]) {
      self.alignmentHoverRanges = ranges
      if (ranges.length > 0) {
        self.hoverPosition = undefined
      }
    },
    /**
     * #action
     */
    setSelectedFeatureId(uniqueId?: string) {
      self.selectedFeatureId = uniqueId
    },
    /**
     * #action
     */
    setHoveredPosition(arg?: { structureSeqPos?: number; chain?: string }) {
      const current = self.hoverPosition
      // the pointer reports every pixel of a residue, and each write re-renders
      // the header and the connected view's highlight
      if (
        arg === undefined
          ? current !== undefined
          : current?.source !== 'structure' ||
            current.structureSeqPos !== arg.structureSeqPos ||
            current.chain !== arg.chain
      ) {
        self.hoverPosition = arg ? { ...arg, source: 'structure' } : undefined
      }
    },
    /**
     * #action
     * Records a hover from the connected genome view or alignment. Drives the
     * 3D structure and feature-track highlight, but is excluded from
     * hoverGenomeHighlights: that view already marks its own pointer.
     *
     * The genome view publishes a new hover on every mouse move, many per
     * base, so an unchanged residue writes nothing: each write re-renders the
     * header and every consumer of hoverGenomeHighlights.
     */
    setConnectedHoveredPosition(
      structureSeqPos?: number,
      source: 'genome' | 'msa' = 'genome',
    ) {
      const next =
        structureSeqPos === undefined ? undefined : { structureSeqPos, source }
      const current = self.hoverPosition
      if (
        next?.structureSeqPos !== current?.structureSeqPos ||
        next?.source !== current?.source
      ) {
        self.hoverPosition = next
      }
    },
    /**
     * #action
     */
    setAlignment(r?: PairwiseAlignment, imported = false) {
      self.pairwiseAlignment = r
      self.alignmentImported = imported
      self.alignmentSkipped = undefined
      if (r && !self.loadFailed) {
        self.error = undefined
      }
    },
    setAlignmentSkipped(reason?: string) {
      self.alignmentSkipped = reason
    },
    setEntityChosen() {
      self.entityChosen = true
    },
    setAligning(aligning: boolean, pendingEntityId?: string) {
      self.aligning = aligning
      self.pendingEntityId = pendingEntityId
    },
    /**
     * #action
     * Clear the running flag and take the answer in one action, so no
     * reaction sees the structure settled on the alignment it replaces.
     */
    settleAlignment(apply: () => void) {
      self.aligning = false
      self.pendingEntityId = undefined
      apply()
    },
    /**
     * #action
     */
    setShow(show: boolean) {
      self.show = show
    },
    /**
     * #action
     * Rebuilds the structure from another assembly or the deposited model.
     * The default, the first assembly, is stored as absent.
     */
    setAssembly(assembly: string) {
      const first = self.assemblies[0]?.id ?? DEPOSITED_MODEL
      self.assembly = assembly === first ? undefined : assembly
    },
    /**
     * #action
     */
    setMappedEntityId(id?: string) {
      self.mappedEntityId = id
    },
    /**
     * #action
     */
    setSuperposition(outcome: SuperpositionOutcome | undefined) {
      self.superposition = outcome
    },
    /**
     * #action
     */
    setPanelWidth(width: number) {
      self.panelWidth = width
    },
    setIsMouseInAlignment(val: boolean) {
      self.isMouseInAlignment = val
    },
    /**
     * #action
     */
    leaveAlignment() {
      self.hoverPosition = undefined
      self.isMouseInAlignment = false
    },
  }))
  .views(self => ({
    /**
     * #getter
     * The entity that maps to the transcript: the chosen one when
     * `mappedEntityId` is set, else the first protein chain, so a standalone
     * structure with no transcript still has a chain to read hovers from.
     */
    get mappedEntity() {
      const { entities, mappedEntityId } = self
      return (
        entities?.find(e => e.entityId === mappedEntityId) ??
        entities?.find(e => !e.nucleicAcid) ??
        entities?.[0]
      )
    },
    /**
     * #getter
     */
    get mappedStructureSeq() {
      return this.mappedEntity?.seq
    },
    /**
     * #getter
     * What `assembly` may be set to, with the entry's assemblies first and
     * the deposited model last unless an assembly already is it. Empty for an
     * ensemble, which ignores `assembly`.
     */
    get assemblyChoices() {
      const { assemblies, molstarStructures } = self
      if (molstarStructures.length !== 1) {
        return []
      }
      const current = self.assembly ?? assemblies[0]?.id ?? DEPOSITED_MODEL
      const choices = assemblies.map(({ id, oligomericDetails }) => ({
        value: id,
        label: `Assembly ${id}${oligomericDetails ? ` (${oligomericDetails})` : ''}`,
      }))
      if (!assemblies.some(a => a.wholeModel)) {
        choices.push({
          value: DEPOSITED_MODEL,
          label: 'Deposited model (every chain)',
        })
      }
      return choices.map(c => ({ ...c, checked: c.value === current }))
    },
    /**
     * #getter
     * The structure's name in the UI: PDB id, AlphaFold accession, else file
     * name. Heads its row in the view header, which also carries its hover
     * readout and marks whose alignment panel is open.
     */
    get label() {
      const members = this.complexId
        ? complexMembersLabel(self.entities)
        : undefined
      return members
        ? `AlphaFold complex ${members}`
        : ((self.data === undefined ? undefined : self.fileName) ??
            structureDisplayLabel(self))
    },
    /**
     * #getter
     * AlphaFold DB's id for a predicted complex, from the shorthand or the
     * file url
     */
    get complexId() {
      return (
        self.alphaFoldComplexId ??
        (self.url ? getAlphaFoldComplexId(self.url) : undefined)
      )
    },
    /**
     * #getter
     * The RCSB entry id, for a structure loaded from the PDB archive
     */
    get pdbId() {
      const { url } = self
      return url && !getUniprotIdFromAlphaFoldTarget(url)
        ? getPdbIdFromUrl(url)
        : undefined
    },
    /**
     * #getter
     * The UniProt entry the feature tracks annotate and how its positions
     * land on this structure's residues; see structureUniProt.
     */
    get uniProtEntry() {
      const { pdbId, complexId } = this
      // A complex's chains are different proteins, so its file names each
      // one and outranks any single accession beside it
      const fromFile = !pdbId && (!!complexId || !self.uniprotId)
      return structureUniProt({
        uniprotId: complexId ? undefined : self.uniprotId,
        pdbId,
        modelAccession: self.url
          ? getUniprotIdFromAlphaFoldTarget(self.url)
          : undefined,
        uniProtMappings: fromFile
          ? fileUniProtMappings(self.entities)
          : self.uniProtMappings,
        uniProtMappingsError: self.uniProtMappingsError,
        mappedEntity: this.mappedEntity,
      })
    },
    /**
     * #getter
     * The alignment every map, highlight and the panel read: the stored one,
     * minus any residue SIFTS assigns to a protein fused to the transcript's
     * (see fusionPartnerPositions). Until SIFTS answers, without it, or for
     * an imported alignment, the stored alignment as is.
     */
    get alignment(): MaybePairwiseAlignment {
      const pa = self.pairwiseAlignment
      if (!pa || !self.uniProtMappings || self.alignmentImported) {
        return pa
      }
      return unmapStructurePositions(
        pa,
        fusionPartnerPositions(
          self.uniProtMappings,
          this.mappedEntity,
          mappedStructureIdentity(pa),
        ),
      )
    },
    /**
     * #getter
     * All structure/transcript/alignment coordinate conversions, built once
     * from the alignment (see p2s_mapper's coordinates.ts). Use its typed
     * methods to convert a position, and its `maps` only to walk a whole
     * map.
     */
    get coordinateMapper(): CoordinateMapper | undefined {
      const { alignment } = this
      return alignment ? makeCoordinateMapper(alignment) : undefined
    },
    /**
     * #getter
     * The columns the sequence panel draws: the transcript alignment, or for
     * a structure with no transcript its mapped protein chain against itself,
     * so the chain's sequence, ruler and tracks still show. Only the panel
     * reads it; whatever means the transcript reads `alignment`.
     */
    get panelAlignment(): MaybePairwiseAlignment {
      const entity = this.mappedEntity
      return (
        this.alignment ??
        (!self.userProvidedTranscriptSequence &&
        entity?.seq &&
        !entity.nucleicAcid
          ? chainAgainstItself(entity.seq)
          : undefined)
      )
    },
    /**
     * #getter
     * The panel's column conversions: `coordinateMapper` whenever there is a
     * transcript alignment
     */
    get panelMapper(): CoordinateMapper | undefined {
      const { coordinateMapper, panelAlignment } = this
      return (
        coordinateMapper ??
        (panelAlignment ? makeCoordinateMapper(panelAlignment) : undefined)
      )
    },
    /**
     * #getter
     * The hovered residue's codon as a 1-based locString, so the header can
     * name where in the genome a residue sits without a click.
     */
    get hoverGenomeLocus() {
      const pos = this.structureSeqHoverPos
      return codonLocus(
        this.genomeToTranscriptSeqMapping,
        pos === undefined
          ? undefined
          : this.coordinateMapper?.structureToTranscript(structurePos(pos)),
      )
    },
    /**
     * #getter
     */
    get genomeToTranscriptSeqMapping() {
      return self.feature
        ? genomeToTranscriptSeqMapping(new SimpleFeature(self.feature))
        : undefined
    },
    /**
     * #getter
     */
    get structureSeqHoverPos() {
      return self.hoverPosition?.structureSeqPos
    },

    /**
     * #getter
     */
    get alignmentHoverPos() {
      const pos = this.structureSeqHoverPos
      return pos === undefined
        ? undefined
        : this.panelMapper?.structureToAlignment(structurePos(pos))
    },

    /**
     * #getter
     * The current hover as 0-based half-open structure ranges: the columns of
     * a feature bar (alignmentHoverRanges), else the single residue under the
     * pointer (structureSeqHoverPos). Drives both the molstar 3D highlight and
     * the genome highlight.
     */
    get hoverHighlightRanges(): ResidueRange[] {
      const pos = this.structureSeqHoverPos
      const mapper = this.panelMapper
      return self.alignmentHoverRanges.length > 0 && mapper
        ? self.alignmentHoverRanges.flatMap(range => {
            const start = mapper.alignmentToStructure(alignmentCol(range.start))
            const last = mapper.alignmentToStructure(alignmentCol(range.end))
            return start === undefined || last === undefined
              ? []
              : [{ start, end: last + 1 }]
          })
        : pos === undefined
          ? []
          : [{ start: pos, end: pos + 1 }]
    },

    /**
     * #getter
     * molstar's label_seq_id -> 0-based structure position for the mapped
     * entity. Computed once per entity rather than per hover event.
     */
    get labelSeqIdIndex() {
      return makeLabelSeqIdIndex(this.mappedEntity)
    },

    /**
     * #getter
     * The selected residues as label_seq_ids, without the whole-alignment
     * fallback selectLabelSeqIds lights when nothing is selected: what the
     * camera frames.
     */
    get clickedLabelSeqIds() {
      const entity = this.mappedEntity
      return self.clickedStructureRanges.flatMap(range =>
        rangeToLabelSeqIds(entity, range),
      )
    },
    /**
     * #getter
     * Whether a spec declares a selection. An empty array declares none.
     */
    get seededSelection() {
      return [
        self.initialSelection,
        self.initialResidues,
        self.initialTranscriptResidues,
      ].some(ranges => rangeList(ranges).length > 0)
    },
    /**
     * #getter
     * The residues the molstar 'highlight' (hover) channel should light.
     */
    get hoverLabelSeqIds() {
      const entity = this.mappedEntity
      return this.hoverHighlightRanges.flatMap(range =>
        rangeToLabelSeqIds(entity, range),
      )
    },

    /**
     * #getter
     * The persistent selection in alignment columns, inclusive, one range per
     * run of clickedStructureRanges.
     */
    get clickAlignmentRanges() {
      const mapper = this.panelMapper
      return mapper
        ? self.clickedStructureRanges.flatMap(range => {
            const start = mapper.structureToAlignment(structurePos(range.start))
            const end = mapper.structureToAlignment(structurePos(range.end - 1))
            return start === undefined || end === undefined
              ? []
              : [{ start, end }]
          })
        : []
    },

    /**
     * #getter
     */
    get alignmentMatchSet() {
      const con = this.alignment?.consensus
      if (!con) {
        return undefined
      }
      const matchSet = new Set<number>()
      for (let i = 0; i < con.length; i++) {
        if (con[i] === '|' || con[i] === ':') {
          matchSet.add(i)
        }
      }
      return matchSet
    },

    /**
     * #getter
     * True while an alignment is running, or can still be produced but hasn't
     * been started (both the transcript and structure sequences are present).
     * A standalone structure with no connected transcript has no sequence to
     * align against, so this stays false — the header shows no loader rather
     * than a perpetual "Loading pairwise alignment".
     */
    get alignmentPending() {
      return (
        self.aligning ||
        (!self.pairwiseAlignment &&
          !self.alignmentSkipped &&
          !!self.userProvidedTranscriptSequence &&
          !!self.entities?.length)
      )
    },
    /**
     * #getter
     * Still changing what it shows: not yet in Mol*, aligning, or waiting on
     * the SIFTS answer that unmaps a fusion partner and places UniProt tracks.
     */
    get loading() {
      if (self.error !== undefined) {
        // A structure that failed is finished, not pending: without this the
        // ready marker never appears and every wait runs to its timeout.
        // Settled is not the same as shown, so anything gating on
        // `protein-view-ready` has to read `error` alongside it — a view whose
        // every structure failed is as ready as it will ever be.
        return false
      }
      return (
        !self.loadedToMolstar ||
        this.alignmentPending ||
        (!!this.pdbId &&
          self.uniProtMappings === undefined &&
          self.uniProtMappingsError === undefined)
      )
    },
    /**
     * #getter
     * Which of those steps is running, named for the overlay on the canvas. A
     * structure fetch, a parse, an alignment and a SIFTS lookup run for seconds
     * behind what would otherwise be an empty grey rectangle.
     */
    get loadingMessage() {
      if (!this.loading) {
        return undefined
      }
      if (!self.loadedToMolstar) {
        const unresolved =
          self.url === undefined &&
          self.data === undefined &&
          self.resolvedUrl === undefined
        return unresolved && self.alphaFoldComplexId
          ? `Resolving AlphaFold complex ${self.alphaFoldComplexId}`
          : unresolved && self.uniprotId
            ? `Resolving AlphaFold model for ${self.uniprotId}`
            : `Loading ${this.label}`
      }
      if (this.alignmentPending) {
        const name = self.feature?.name
        return typeof name === 'string'
          ? `Aligning ${this.label} to ${name}`
          : `Aligning ${this.label}`
      }
      return `Mapping ${this.label} to UniProt`
    },
    /**
     * #getter
     * Identity and coverage of the pairwise alignment, for the header readout
     * and the low-similarity warning. See p2s_mapper's alignmentQuality.ts.
     */
    get alignmentQuality() {
      const { alignment } = this
      return alignment ? alignmentQuality(alignment) : undefined
    },

    /**
     * #getter
     * Whether the mapped chain spells the transcript's translation exactly.
     * Nothing in this repo reads it; jb2hubs' `scripts/checkProteinLaunches.ts`
     * does, off the live model, to assert a launch that should map as an
     * identity did. It stays for that.
     */
    get exactMatch() {
      const r1 = stripStopCodon(self.userProvidedTranscriptSequence)
      const r2 = this.mappedStructureSeq
        ? stripStopCodon(this.mappedStructureSeq)
        : undefined
      return r1 === r2
    },

    get parentView(): ParentProteinView {
      return getParent<ParentProteinView>(self, 2)
    },
    get zoomToBaseLevel(): boolean {
      return this.parentView.zoomToBaseLevel
    },
    get autoScrollAlignment(): boolean {
      return this.parentView.autoScrollAlignment
    },
    get showHighlight(): boolean {
      return this.parentView.showHighlight
    },
    get showProteinTracks(): boolean {
      return this.parentView.showProteinTracks
    },
    get showAllFeatureTracks(): boolean {
      return this.parentView.showAllFeatureTracks
    },
    /**
     * #getter
     * The feature types left undrawn: the ones hidden by hand, and the minor
     * ones unless every track is shown.
     */
    get omittedFeatureTypes(): Set<string> {
      return this.showAllFeatureTracks
        ? self.hiddenFeatureTypes
        : new Set([...MINOR_FEATURE_TYPES, ...self.hiddenFeatureTypes])
    },
    /**
     * #getter
     * Whether the panel fits the whole alignment to its width (see the view's
     * alignmentZoom)
     */
    get fitsPanel() {
      return this.parentView.alignmentZoom === 'fit'
    },
    /**
     * #getter
     * Pixels per alignment column: the x scale every row of the panel draws
     * with and every pointer position is read back through. One letter's
     * width, or under `alignmentZoom: 'fit'` the panel's width shared among
     * the columns, never wider than a letter
     */
    get columnWidth(): number {
      const { panelWidth } = self
      const columns = this.panelAlignment
        ? alignmentLength(this.panelAlignment)
        : 0
      return this.fitsPanel && panelWidth > 0 && columns > 0
        ? Math.min(CHAR_WIDTH, panelWidth / columns)
        : CHAR_WIDTH
    },
    /**
     * #getter
     * Whether a column is wide enough for its residue's letter
     */
    get lettersFit() {
      return this.columnWidth >= CHAR_WIDTH
    },
    get trackHeight(): number {
      return trackHeightOf(this.parentView)
    },
    get trackGap(): number {
      return trackGapOf(this.trackHeight)
    },
    /**
     * #getter
     * What one lane of the feature tracks takes, bar and gap
     */
    get laneHeight(): number {
      return this.trackHeight + this.trackGap
    },
    get alignmentAlgorithm(): AlignmentAlgorithm {
      return this.parentView.alignmentAlgorithm
    },
    get molstarPluginContext(): PluginContext | undefined {
      return this.parentView.molstarPluginContext
    },
  }))
  .views(self => ({
    /**
     * #method
     * What the mapped entity's residue at a 0-based position is called: its
     * author number where the file has one (R248 of p53 in 1TUP, where the
     * position is 154), so the ruler and hover read like the literature.
     */
    residueNumber(pos: number) {
      return residueNumber(self.mappedEntity, pos)
    },
    /**
     * #method
     * The residue's number with its insertion code, "100A" where an antibody's
     * Kabat numbering calls three residues 100; plain "248" for most.
     */
    residueLabel(pos: number) {
      return residueLabel(self.mappedEntity, pos)
    },
    /**
     * #method
     * Whether the residue at a 0-based position carries an insertion code, as
     * 100A does, which the ruler leaves unlabelled.
     */
    residueInserted(pos: number) {
      return residueInsertionCode(self.mappedEntity, pos) !== ''
    },
    /**
     * #method
     * The 0-based position a Mol* hover or click names on this structure, or
     * undefined when it landed on another structure of the view, on a chain
     * other than the mapped one, or on a residue the entity lacks. The
     * position comes from the entity's own label_seq_ids rather than `- 1`, so
     * a PDB numbered from its author residues maps to the right residue.
     */
    interactionPosition(info: MolstarLocationInfo) {
      return self.molstarModelIds.includes(info.modelId) &&
        info.entityId === self.mappedEntity?.entityId
        ? self.labelSeqIdIndex.get(info.labelSeqId)
        : undefined
    },
    /**
     * #method
     * The residue a Mol* hover or click names on a chain of this structure
     * other than the mapped one, such as a heterodimer's partner, or
     * undefined when it landed on the mapped chain, another structure, or no
     * polymer. A homodimer's copies are one entity, so they map instead.
     */
    partnerPosition(info: MolstarLocationInfo): PartnerResidue | undefined {
      const entity =
        self.molstarModelIds.includes(info.modelId) &&
        info.entityId !== self.mappedEntity?.entityId
          ? self.entities?.find(e => e.entityId === info.entityId)
          : undefined
      const structureSeqPos = entity?.seqIds.indexOf(info.labelSeqId) ?? -1
      return entity && structureSeqPos >= 0
        ? { entity, structureSeqPos, chain: info.chain }
        : undefined
    },
    /**
     * #method
     * The genome regions structure-residue ranges cover, one per stretch of
     * contiguous coding bases.
     */
    structureRangesToGenomeHighlight(
      ranges: readonly ResidueRange[],
    ): IRegion[] {
      return structureRangesToGenomeRegions({
        ranges,
        assemblyName: self.connectedView?.assemblyNames[0],
        model: {
          genomeToTranscriptSeqMapping: self.genomeToTranscriptSeqMapping,
          coordinateMapper: self.coordinateMapper,
        },
      })
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Genome regions to highlight in the LGV from the current hover, for a
     * hover in this view only: the genome view and a connected MSA already
     * mark their own pointer there, and echoing it doubles the band.
     */
    get hoverGenomeHighlights(): IRegion[] {
      const source = self.hoverPosition?.source
      return source === 'genome' || source === 'msa'
        ? NO_REGIONS
        : self.structureRangesToGenomeHighlight(self.hoverHighlightRanges)
    },
    /**
     * #getter
     * Genome regions to highlight in the LGV from the persistent click
     * selection, one per run of coding bases across every selected range.
     */
    get clickGenomeHighlights(): IRegion[] {
      return self.structureRangesToGenomeHighlight(self.clickedStructureRanges)
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Per-residue pLDDT of the mapped entity on alignment columns; see
     * confidenceCells
     */
    get confidenceCells() {
      return confidenceCells(
        self.mappedEntity,
        self.structureConfidence,
        self.panelMapper?.structureToAlignment,
      )
    },
    /**
     * #getter
     * Per-residue Kyte-Doolittle hydrophobicity on alignment columns
     */
    get hydrophobicityCells() {
      return hydrophobicityCells(
        self.mappedEntity,
        self.panelMapper?.structureToAlignment,
      )
    },
    /**
     * #getter
     * The hydrophobicity row's color; see rowScale
     */
    get hydrophobicityScale() {
      const { colorSetting, colorPresets } = self.parentView
      return rowScale(colorSetting, colorPresets, 'hydrophobicity')
    },
    /**
     * #getter
     * The pLDDT row's color; see rowScale
     */
    get plddtScale() {
      const { colorSetting, colorPresets } = self.parentView
      return rowScale(colorSetting, colorPresets, 'plddt')
    },
    /**
     * #getter
     * The lookup columns the view reads of this structure's residues: the
     * color's, each one this structure's filter tests, and each one a filter
     * mark drawn on it tests or colors by
     */
    get readColumns() {
      const { colorSetting } = self.parentView
      const tested = [
        ...filterColumns(self.filter),
        ...self.parentView.filterMarksOn(self).flatMap(markColumns),
      ]
      return [
        ...new Set([colorColumn(colorSetting)?.name, ...tested].filter(n => n)),
      ].flatMap(name =>
        lookupColumns(colorSetting.transform).filter(c => c.name === name),
      )
    },
  }))
  .views(self => ({
    /**
     * #getter
     * What this structure can ask each source the view reads for, by the
     * name of the lookup column that reads it, empty while the view colors
     * by none and its filter tests none. ClinVar reads the genome on the
     * connected view's assembly.
     */
    get variantEffectAsks() {
      const session = getSession(self)
      const assemblyName = self.connectedView?.assemblyNames[0]
      const assembly = assemblyName
        ? session.assemblyManager.get(assemblyName)
        : undefined
      const asks: Record<string, VariantEffectAsk> = {}
      for (const column of self.readColumns) {
        if (column.kind === 'track') {
          const conf = session.getTrackById(column.step.from.trackId)
          asks[column.name] = genomeTrackAsk({
            trackId: column.step.from.trackId,
            trackName: conf ? getTrackName(conf, session) : undefined,
            stat: column.aggregate.op,
            scoreField: column.aggregate.field,
            filter: column.step.from.filter,
            feature: self.feature,
            assemblyName,
          })
        } else if (column.kind === 'source') {
          const read = {
            aggregate: column.aggregate,
            filter: column.step.from.filter,
          }
          const { source } = column.step.from
          asks[column.name] =
            source === 'uniprot'
              ? uniProtSourceAsk('uniprot', self.uniProtEntry, read)
              : source === 'alphaMissense'
                ? uniProtSourceAsk('alphamissense', self.uniProtEntry, read)
                : clinVarAsk(
                    {
                      feature: self.feature,
                      assemblyName,
                      assemblyNames: [
                        ...(assemblyName ? [assemblyName] : []),
                        ...(assembly
                          ? [assembly.name, ...assembly.aliases]
                          : []),
                      ],
                    },
                    read,
                  )
        }
      }
      return asks
    },
  }))
  .views(self => ({
    /**
     * #getter
     * The transcript's exons, numbered as the gene's are when the feature
     * names its exons or UTRs; see transcriptExons
     */
    get transcriptExons(): TranscriptExons | undefined {
      return self.feature ? transcriptExons(self.feature) : undefined
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Each 0-based transcript residue's exon, through its codon
     */
    get residueExons(): ReadonlyMap<number, ResidueExon> {
      const exons = self.transcriptExons
      const mapping = self.genomeToTranscriptSeqMapping
      return exons && mapping
        ? exonsByTranscriptPosition(exons, mapping.p2gCodon)
        : new Map()
    },
    /**
     * #getter
     * Each loader request's standing and its values placed on the mapped
     * entity, by the name of what reads it; see variantEffectStatus
     */
    get loaderStatuses() {
      return Object.fromEntries(
        Object.entries(self.variantEffectAsks).map(([slot, ask]) => [
          slot,
          variantEffectStatus({
            ask,
            state: self.variantEffects[slot],
            entity: self.mappedEntity,
            pdbId: self.pdbId,
            mapUniProtPosition: self.uniProtEntry.mapUniProtPosition,
            transcriptToStructure: self.coordinateMapper?.transcriptToStructure,
          }),
        ]),
      )
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Why no alignment is coming, which a session's values wait on: the
     * structure failed, its alignment was skipped, or it has loaded its
     * entities and has no transcript sequence to align them to
     */
    get alignmentFailure() {
      return self.error !== undefined
        ? errorMessage(self.error)
        : (self.alignmentSkipped ??
            (self.entities && !self.userProvidedTranscriptSequence
              ? 'there is no transcript sequence to align this structure to'
              : undefined))
    },
  }))
  .views(self => ({
    /**
     * #getter
     * The connected genome view's assembly naming, for comparing a genome
     * region's refName with the transcript's
     */
    get genomeNaming() {
      return assemblyNaming(
        getSession(self).assemblyManager,
        self.connectedView?.assemblyNames[0],
      )
    },
    /**
     * #getter
     * The connected alignment's features, its color object and its marks'
     * field colors, whatever the view colors by; see alignmentDomains
     */
    get alignmentDomains(): ConnectedDomains | undefined {
      return connectedAlignmentDomains(
        getSession(self).views,
        self.connectedViewId,
      ).domains
    },
  }))
  .views(self => ({
    /**
     * #method
     * A located residue with its exon, numbered as the exon color is
     */
    withResidueExon(location: ResidueLocation | undefined) {
      const exons = self.transcriptExons
      return exons
        ? withExon(location, self.residueExons, exons.numbering)
        : location
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Each request the view reads, the loader's and each `msa` lookup
     * column's, read live off the connected alignment (msaColumnStatus), by
     * the name of what reads it
     */
    get variantEffectStatuses(): Record<string, VariantEffectStatus> {
      return {
        ...self.loaderStatuses,
        ...Object.fromEntries(
          self.readColumns.flatMap(column =>
            column.kind === 'msa'
              ? [
                  [
                    column.name,
                    msaColumnStatus({
                      views: getSession(self).views,
                      connectedViewId: self.connectedViewId,
                      mapping: self.genomeToTranscriptSeqMapping,
                      naming: self.genomeNaming,
                      entity: self.mappedEntity,
                      transcriptToStructure:
                        self.coordinateMapper?.transcriptToStructure,
                      alignmentFailure: self.alignmentFailure,
                      step: column.step,
                      aggregate: column.aggregate,
                    }),
                  ],
                ]
              : [],
          ),
        ),
      }
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Why a pLDDT color shows no confidence on an experimental entry. Mol*'s
     * theme takes an entry as experimental only by a field RCSB's files leave
     * out, so it paints a crystal's B-factors as pLDDT bands; the load reads
     * the method and keeps no confidence for one
     */
    get plddtMissing() {
      return self.parentView.colorSetting.encoding.color?.field === 'plddt' &&
        self.entities &&
        !self.structureConfidence
        ? 'This structure is experimental and has no pLDDT, so the pLDDT color shows no confidence on it'
        : undefined
    },
    /**
     * #getter
     * Each mapped residue's 1-based position on the transcript's protein,
     * placed on the mapped entity, which a filter and a mark read whatever
     * the view colors by
     */
    get transcriptPositions() {
      return transcriptPositionStatus({
        alignmentFailure: self.alignmentFailure,
        entity: self.mappedEntity,
        mapper: self.coordinateMapper,
      })
    },
    /**
     * #getter
     * The exon numbers placed on the mapped entity, whatever the view colors
     * by
     */
    get exonPlacement(): ExonStatus {
      return exonStatus({
        exons: self.transcriptExons,
        byPosition: self.residueExons,
        entity: self.mappedEntity,
        transcriptToStructure: self.coordinateMapper?.transcriptToStructure,
      })
    },
    /**
     * #getter
     * The hovered residue, read out for the header, with its exon while the
     * view colors by exon; see hoverReadout. A partner chain's residue is
     * read out by the protein it belongs to; see partnerReadout
     */
    get hoverString() {
      const hover = self.hoverPosition
      const pos = hover?.structureSeqPos
      const transcriptPosition =
        pos === undefined
          ? undefined
          : self.coordinateMapper?.structureToTranscript(structurePos(pos))
      const exons = self.transcriptExons
      const exon =
        self.parentView.colorSetting.encoding.color?.field === 'exon' &&
        transcriptPosition !== undefined
          ? self.residueExons.get(transcriptPosition)
          : undefined
      const partner = self.partnerHover
      return hover
        ? hoverReadout({
            hover,
            entity: self.mappedEntity,
            structureToTranscript: self.coordinateMapper?.structureToTranscript,
            transcript: self.userProvidedTranscriptSequence,
            locus: self.hoverGenomeLocus,
            exon: exon && exons ? exonLabel(exon, exons.numbering) : undefined,
          })
        : partner
          ? partnerReadout({
              ...partner,
              name: partnerName(partner.entity, self.uniProtMappings),
            })
          : ''
    },
    /**
     * #getter
     * The session's highlights on the mapped entity, each with the residues
     * its genome region codes for; see sessionHighlights
     */
    get sessionHighlightMarks(): ResidueMark[] {
      const session = getSession(self)
      const { genomeToTranscriptSeqMapping: mapping, mappedEntity: entity } =
        self
      const transcriptToStructure = self.coordinateMapper?.transcriptToStructure
      return session.highlightsVisible &&
        mapping &&
        entity &&
        transcriptToStructure
        ? sessionHighlightResidues({
            highlights: session.highlights,
            mapping,
            naming: self.genomeNaming,
            entity,
            transcriptToStructure,
            labels:
              !('highlightLabelsVisible' in session) ||
              session.highlightLabelsVisible,
          })
        : []
    },
    /**
     * #getter
     * The overview's "From the alignment" rows, one per accession, whatever
     * the view colors by
     */
    get domainRows(): DomainRow[] {
      const {
        alignmentDomains: domains,
        genomeToTranscriptSeqMapping: mapping,
        coordinateMapper: mapper,
      } = self
      return domains && mapping && mapper
        ? domainRows({
            domains,
            mapping,
            naming: self.genomeNaming,
            transcriptToStructure: mapper.transcriptToStructure,
            structureToAlignment: mapper.structureToAlignment,
          })
        : []
    },
  }))
  .views(self => ({
    /**
     * #getter
     * The residues the molstar 'select' channel should light, as label_seq_ids:
     * a clicked/declarative domain range takes priority, else the whole
     * alignment-covered set when showHighlight is on, else nothing. A seed
     * skips the residues a labelled session highlight draws.
     */
    get selectLabelSeqIds() {
      const entity = self.mappedEntity
      if (self.clickedStructureRanges.length) {
        return self.seedLit
          ? withoutLabelledResidues(
              self.clickedLabelSeqIds,
              self.sessionHighlightMarks,
            )
          : self.clickedLabelSeqIds
      }
      const covered =
        self.coordinateMapper?.maps.structureSeqToTranscriptSeqPosition
      return self.showHighlight && covered
        ? toLabelSeqIds(entity, Object.keys(covered).map(Number))
        : []
    },
  }))
  .views(self => ({
    /**
     * #method
     * Where a field placed on the residues stands, whatever reads it: an exon,
     * a transcript position or a lookup column, each waiting for its values
     * and then holding them or saying why it has none. All are placed on the
     * mapped entity through the alignment but the values a session keys by
     * site, which name residues of any chain. Undefined for any other field.
     */
    fieldPlacement(name: string): ColumnStatus | undefined {
      const column = lookupColumns(self.parentView.colorSetting.transform).find(
        c => c.name === name,
      )
      const exon = name === 'exon' ? self.exonPlacement : undefined
      const placement =
        name === 'position'
          ? self.transcriptPositions
          : column?.kind !== 'values'
            ? undefined
            : isKeyedBySite(column.step)
              ? siteValuesStatus({
                  values: valuesBySite(
                    column.step,
                    name,
                    self.parentView.indexOfStructure(self),
                  ),
                  fallback: column.step.default,
                  given: givenValues(column.step, name).length > 0,
                  sites: self.residueSites,
                })
              : residueValuesStatus({
                  values: valuesByPosition(column.step, name),
                  fallback: column.step.default,
                  alignmentFailure: self.alignmentFailure,
                  entity: self.mappedEntity,
                  transcriptToStructure:
                    self.coordinateMapper?.transcriptToStructure,
                })
      return exon
        ? {
            pending: !exon.placed && !exon.message && !self.alignmentFailure,
            placed: exon.placed,
            message: exon.message ?? self.alignmentFailure,
          }
        : placement
          ? {
              pending: !placement.placed && !placement.message,
              placed: placement.placed,
              message: placement.message,
              ...('quiet' in placement && placement.quiet
                ? { quiet: true }
                : {}),
            }
          : column
            ? (self.variantEffectStatuses[name] ?? { pending: false })
            : undefined
    },
  }))
  .views(self => ({
    /**
     * #getter
     * Where the field the view colors by stands on this structure, when it
     * is one placed through the alignment; see fieldPlacement
     */
    get colorPlacement() {
      const field = self.parentView.colorSetting.encoding.color?.field
      return field === undefined ? undefined : self.fieldPlacement(field)
    },
    /**
     * #method
     * Where a field of the residue table stands for a filter that reads it
     * per residue, with the values a placed field puts on the mapped entity
     * (fieldPlacement), each failing closed with its `reason` once its
     * values are ruled out. pLDDT waits for the load and fails closed on an
     * experimental structure, and mappedChain waits for the mapped chain. A
     * field of the residue itself waits only for the structure.
     */
    tableFieldStatus(name: string): ColumnStatus {
      const placement = self.fieldPlacement(name)
      return placement
        ? filterColumnStatus(name, placement, self.mappedEntity !== undefined)
        : name === 'plddt'
          ? self.entities && !self.structureConfidence
            ? failed(name, 'this structure is experimental and has no pLDDT')
            : { pending: !self.entities }
          : name === 'mappedChain'
            ? {
                pending:
                  !self.entities ||
                  (!self.entityChosen && self.alignmentFailure === undefined),
              }
            : isPlacedField(name)
              ? failed(name, `no lookup gives ${name}`)
              : { pending: false }
    },
    /**
     * #method
     * tableFieldStatus of the field a filter's predicate tests. `valid: false`
     * passes the residues of a column that says each has no value
     * (saysNoValue), so there it is no failure.
     */
    predicateStatus({
      field,
      valid,
    }: Pick<FieldPredicate, 'field' | 'valid'>): [string, ColumnStatus] {
      const status = this.tableFieldStatus(field)
      return [
        field,
        valid === false && saysNoValue(status.placed)
          ? { pending: false, placed: status.placed }
          : status,
      ]
    },
    /**
     * #method
     * The residue table over fields whose statuses are known
     */
    tableOf(statuses: readonly (readonly [string, ColumnStatus])[]) {
      return {
        entityId: self.mappedEntity?.entityId ?? '',
        confidence: !!self.structureConfidence,
        structureId: self.structureId,
        placed: Object.fromEntries(
          statuses.map(([name, status]) => [name, status.placed]),
        ),
      }
    },
  }))
  .views(self => ({
    /**
     * #getter
     * What the view's placed-value field colors this structure's residues by
     */
    get placedValues(): ColumnValues<number | string> | undefined {
      return self.colorPlacement?.placed
    },
    /**
     * #getter
     * Where each field this structure's filter reads per residue stands; see
     * tableFieldStatus
     */
    get filterFieldStatuses(): Record<string, ColumnStatus> {
      return Object.fromEntries(
        tablePredicates(self.filter).map(p => self.predicateStatus(p)),
      )
    },
  }))
  .views(self => ({
    /**
     * #getter
     * What the fields this structure's filter reads per residue read beside
     * the structure, undefined while it reads none or one is on its way
     */
    get residueTable(): ResidueTable | undefined {
      const statuses = Object.entries(self.filterFieldStatuses)
      return statuses.length === 0 ||
        statuses.some(([, status]) => status.pending)
        ? undefined
        : self.tableOf(statuses)
    },
    /**
     * #method
     * What a filter mark reads on this structure: the residue table over its
     * fields, its color field's and this structure's filter's, once each is
     * known, or why a field its filter tests cannot be read, which draws the
     * mark nothing here. A field empty as a matter of course, such as an
     * alignment's sites where it shows none, is no failure: the mark names it
     * in `quietFields` and draws what passes.
     */
    markTable(mark: FilterMark): MarkTable {
      // a text mark's field is the text it writes, so one that cannot be
      // read fails the mark as a field its filter tests does
      const written = textFieldOf(mark)
      const predicates = tablePredicates(mark.filter)
      const tested = [
        ...predicates.map(p => p.field),
        ...(written === undefined ? [] : [written]),
      ]
      const color = colorFieldOf(mark)
      const statuses = [
        ...new Map([
          ...[written, color].flatMap(field =>
            field === undefined ? [] : [self.predicateStatus({ field })],
          ),
          ...[...tablePredicates(self.filter), ...predicates].map(p =>
            self.predicateStatus(p),
          ),
        ]),
      ]
      const quietFields = statuses
        .filter(([name, status]) => tested.includes(name) && status.quiet)
        .map(([name]) => name)
      const failure = statuses.find(
        ([name, status]) =>
          tested.includes(name) && status.reason !== undefined && !status.quiet,
      )?.[1].reason
      const colorStatus =
        color === undefined || tested.includes(color)
          ? undefined
          : statuses.find(([name]) => name === color)?.[1]
      const colorFailure = colorStatus?.quiet ? undefined : colorStatus?.reason
      return failure !== undefined
        ? { pending: false, failure }
        : statuses.some(([, status]) => status.pending)
          ? { pending: true }
          : {
              pending: false,
              ...(quietFields.length > 0 ? { quietFields } : {}),
              ...(colorFailure === undefined ? {} : { colorFailure }),
              table: self.tableOf(statuses),
            }
    },
    /**
     * #getter
     * Whether the values the view's color or this structure's filter read
     * are still on their way: the view's ready marker waits for them
     * (showLoading.ts), a structure's `loading` does not
     */
    get variantEffectsPending() {
      return Object.values(self.variantEffectStatuses).some(s => s.pending)
    },
  }))
  .views(self => ({
    /**
     * #getter
     * What went wrong with this structure, for the line beside its label in
     * the header: a failed load, a structure with no chain the transcript
     * can be aligned to, or a color field that leaves it grey. One line per
     * structure, rather than a view-wide banner that names neither which
     * structure nor what it was doing. Its severity says whether something
     * failed, a load or a fetch, or the line only notes a fact.
     */
    get status(): StructureStatus | undefined {
      const { error, colorPlacement: color } = self
      const filtered = Object.values(self.filterFieldStatuses).find(
        c => c.message !== undefined,
      )
      // a SIFTS failure leads the notes, so the Retry beside it is its own
      return error === undefined
        ? (note(
            self.uniProtMappingsError === undefined
              ? undefined
              : `SIFTS did not answer, so the chain's UniProt entry is unknown: ${errorMessage(self.uniProtMappingsError)}`,
            'error',
          ) ??
            note(filtered?.message, filtered?.severity) ??
            note(self.alignmentSkipped) ??
            note(self.plddtMissing) ??
            note(color?.message, color?.severity))
        : { message: errorMessage(error), severity: 'error' }
    },
    /**
     * #getter
     * What the header's Retry asks again for: the structure after a failed
     * load, else SIFTS after a failed request when no other error shows
     */
    get retryTarget(): 'load' | 'sifts' | undefined {
      return self.loadFailed
        ? 'load'
        : self.error === undefined && self.uniProtMappingsError !== undefined
          ? 'sifts'
          : undefined
    },
  }))
  .views(self => ({
    /**
     * #getter
     */
    get statusMessage() {
      return self.status?.message
    },
    /**
     * #getter
     * An alignment computed here that SIFTS has yet to answer for, and so may
     * still lose a fusion partner's residues (see `alignment`)
     */
    get alignmentAwaitingSifts() {
      return (
        !!self.pdbId &&
        !!self.pairwiseAlignment &&
        !self.alignmentImported &&
        self.uniProtMappings === undefined &&
        self.uniProtMappingsError === undefined
      )
    },
  }))
  .views(self => ({
    /**
     * #method
     * The position runs a selection target names on this structure, or
     * undefined until the structure has what resolving it needs: the mapped
     * entity for author numbers, the settled alignment for transcript
     * residues. Before the entity is chosen or checked, mappedEntity may be
     * entities[0] or a stored id, which in 1TUP is a DNA strand; for a fusion
     * the alignment also waits on SIFTS.
     */
    resolveSelection({
      positions,
      residues,
      transcriptResidues,
    }: SelectionTarget): ResidueRange[] | undefined {
      const entityChosen =
        !!self.entities &&
        (self.entityChosen || !self.userProvidedTranscriptSequence)
      const mapper = self.coordinateMapper
      if (residues && !entityChosen) {
        return undefined
      }
      // a failed structure is not loading, and a Retry or a chain pick may
      // still give it the alignment
      if (transcriptResidues && (self.loading || self.error !== undefined)) {
        return undefined
      }
      return positionRangeRuns([
        ...positionRangeRuns(positions ?? []),
        ...(residues ? residueRuns(self.mappedEntity, residues) : []),
        ...(mapper && transcriptResidues
          ? transcriptRuns(mapper, transcriptResidues)
          : []),
      ])
    },
  }))
  .views(self => ({
    /**
     * #getter
     * What this structure resolved to, as data a script reads instead of the
     * header; see structureReport
     */
    get report() {
      return structureReport(self)
    },
    /**
     * #getter
     * What the locate methods read: the mapped entity, its alignment to the
     * transcript, and the transcript's genome mapping
     */
    get residueMapping(): ResidueMapping {
      return {
        entity: self.mappedEntity,
        mapper: self.coordinateMapper,
        transcript: self.userProvidedTranscriptSequence,
        genome: self.genomeToTranscriptSeqMapping,
      }
    },
  }))
  .views(self => ({
    /**
     * #method
     * Each residue a selection target names, in the structure's, the
     * transcript's and the genome's numberings: `{ residues: { start: 248,
     * end: 248 } }` names it as a paper does. Undefined while the structure
     * is loading, since its chain, alignment and fusion unmapping can still
     * change the answer.
     */
    locateResidues(target: SelectionTarget) {
      const mapping = self.residueMapping
      return self.loading
        ? undefined
        : self
            .resolveSelection(target)
            ?.flatMap(({ start, end }) =>
              Array.from({ length: end - start }, (_, i) =>
                self.withResidueExon(
                  locateStructureResidue(mapping, start + i),
                ),
              ),
            )
            .filter(location => location !== undefined)
    },
    /**
     * #method
     * Each transcript residue whose codon overlaps a 0-based half-open genome
     * region, in transcript order, with its structure residue where the
     * structure holds one, or undefined while the structure is loading. The
     * refName may be any alias the connected genome view's assembly knows.
     */
    locateGenomeRegion({
      refName,
      start,
      end,
    }: {
      refName: string
      start: number
      end: number
    }) {
      const mapping = self.residueMapping
      const { genome } = mapping
      const { canonicalRefName } = self.genomeNaming
      return self.loading
        ? undefined
        : genome &&
            canonicalRefName(refName) === canonicalRefName(genome.refName)
          ? Object.entries(genome.p2gCodon)
              .filter(([, bases]) => bases.some(b => b >= start && b < end))
              .map(([pos]) =>
                self.withResidueExon(
                  locateTranscriptResidue(mapping, Number(pos)),
                ),
              )
              .filter(location => location !== undefined)
          : []
    },
  }))
  .actions(self => ({
    /**
     * #action
     * Take the chain `chooseMappedEntity` picked, or say why there is none:
     * no protein chain, or every one over the DP ceiling. Without a reason
     * the header loads forever.
     */
    applyEntitySelection(selection: EntitySelection | undefined) {
      const entities = self.entities ?? []
      if (!selection) {
        const proteins = entities.filter(
          e => !e.nucleicAcid && e.seq.length > 0,
        )
        self.setAlignmentSkipped(
          proteins.length
            ? `No chain could be aligned: ${proteins
                .map(e => entityLabel(e))
                .join(', ')} exceed the alignment size limit against this ${
                stripStopCodon(self.userProvidedTranscriptSequence).length
              } aa transcript`
            : 'This structure has no protein chain to align the transcript to',
        )
      } else {
        self.setMappedEntityId(entities[selection.index]?.entityId)
        self.setAlignment(selection.alignment)
      }
      self.setEntityChosen()
    },
    /**
     * #action
     */
    applyRealignment(realigned: ScoredAlignment | undefined) {
      self.setAlignment(realigned?.alignment)
      if (realigned) {
        self.setEntityChosen()
      }
    },
    /**
     * #action
     */
    switchEntity(entityId: string) {
      self.setMappedEntityId(entityId)
      self.setClickedStructureRanges([])
      self.setAlignmentHoverRanges([])
      self.setSelectedFeatureId(undefined)
      self.setHoveredPosition(undefined)
      self.partnerHover = undefined
      self.clickedPartner = undefined
    },
    /**
     * #action
     * Records a Mol* hover that landed on a partner chain of this structure,
     * or clears it; unchanged residues write nothing, as setHoveredPosition
     */
    setPartnerHover(info?: MolstarLocationInfo) {
      const next = info && self.partnerPosition(info)
      const current = self.partnerHover
      if (
        next?.entity !== current?.entity ||
        next?.structureSeqPos !== current?.structureSeqPos ||
        next?.chain !== current?.chain
      ) {
        self.partnerHover = next
      }
    },
    /**
     * #action
     * Records which partner chain a Mol* click landed on, or none
     */
    setClickedPartner(info?: MolstarLocationInfo) {
      self.clickedPartner = info && self.partnerPosition(info)?.entity
    },
  }))
  .actions(self => ({
    /**
     * #action
     */
    applyChosenEntity(entityId: string, alignment: PairwiseAlignment) {
      self.switchEntity(entityId)
      self.setAlignment(alignment)
    },
  }))
  .actions(self => ({
    /**
     * #action
     */
    resizeTracks(distance: number) {
      self.parentView.resizeTracks(distance)
    },
    /**
     * #action
     */
    hoverAlignmentPosition(alignmentPos: number) {
      if (self.alignmentHoverRanges.length === 0) {
        const structureSeqPos = self.panelMapper?.alignmentToStructure(
          alignmentCol(alignmentPos),
        )
        self.setHoveredPosition(
          structureSeqPos !== undefined ? { structureSeqPos } : undefined,
        )
      }
    },
    /**
     * #action
     * A click in the alignment panel: one selection for the whole view, as a
     * click in Mol* is, so every other structure's selection goes down.
     */
    selectResidues(ranges: readonly ResidueRange[]) {
      self.parentView.clearSelection()
      clickProteinToGenome({ model: self, ranges }).catch((e: unknown) => {
        console.error(e)
        self.parentView.addNotice(e)
      })
    },
  }))
  .actions(self => ({
    /**
     * #action
     * A gap puts the whole view's selection down, as Mol*'s background does.
     */
    clickAlignmentPosition(alignmentPos: number) {
      const structureSeqPos = self.panelMapper?.alignmentToStructure(
        alignmentCol(alignmentPos),
      )
      if (structureSeqPos === undefined) {
        self.parentView.clearSelection()
      } else {
        self.selectResidues([
          { start: structureSeqPos, end: structureSeqPos + 1 },
        ])
      }
    },
    /**
     * #action
     * A click on an overview row from the alignment: selects every residue of
     * the row's accession, a site's scattered ones included, or puts the
     * selection down when the row already holds it.
     */
    toggleDomainRow(row: DomainRow) {
      const id = `alignment:${row.accession}`
      if (self.selectedFeatureId === id) {
        self.setSelectedFeatureId(undefined)
        self.setClickedStructureRanges([])
      } else {
        self.parentView.clearSelection()
        self.setClickedStructureRanges(
          row.bars.map(b => ({ start: b.structureStart, end: b.structureEnd })),
        )
        self.setSelectedFeatureId(id)
      }
    },
  }))
  .actions(self => ({
    /**
     * #action
     * Select residues and bring them into view: the camera frames them, as it
     * does a spec's seed, and the connected genome view moves to them, as it
     * does on a click. Every other structure's selection goes down, as with a
     * click in Mol*. For whatever drives the view from outside, an agent
     * saying "show me R248" among them.
     *
     * Waits until the view has settled, as the seed's framing does: the
     * transcript's entity chosen, the alignment made and, with several
     * structures, superposition done, so neither the numbering nor the camera
     * is read before it means anything. Rejects if that takes longer than
     * `timeout` ms, or at once if the structure failed. A target naming no
     * residue of the structure selects nothing and leaves the camera where it
     * is.
     */
    async focusResidues(target: SelectionTarget, { timeout = 120_000 } = {}) {
      const ready = () =>
        (self.entityChosen || !self.userProvidedTranscriptSequence) &&
        self.parentView.settled &&
        self.resolveSelection(target) !== undefined
      try {
        await when(
          () => !isAlive(self) || self.error !== undefined || ready(),
          { timeout },
        )
      } catch {
        throw new Error(`${self.label} did not finish loading`)
      }
      if (!isAlive(self)) {
        return []
      }
      if (self.error !== undefined) {
        throw new Error(`${self.label} failed`, { cause: self.error })
      }
      const runs = self.resolveSelection(target) ?? []
      self.parentView.clearSelection()
      self.setClickedStructureRanges(runs)
      self.setShow(true)
      const plugin = self.molstarPluginContext
      const structure = self.molstarStructure
      const labelSeqIds = self.clickedLabelSeqIds
      if (plugin && structure && labelSeqIds.length) {
        frameResidues(
          plugin,
          [{ structure, entityId: self.mappedEntity?.entityId, labelSeqIds }],
          () => self.molstarPluginContext === plugin,
        ).catch((e: unknown) => {
          console.error(e)
        })
      }
      navigateToResidues({ model: self, ranges: runs }).catch((e: unknown) => {
        console.error(e)
        self.parentView.addNotice(e)
      })
      return runs
    },
  }))
  .actions(self => ({
    afterAttach() {
      const { pdbId } = self
      const loaders = new Map<string, ReturnType<typeof loaderOf>>()
      function loaderOf(slot: string) {
        return makeVariantEffectLoader(
          {
            get variantEffectAsk() {
              return self.variantEffectAsks[slot]
            },
            get variantEffects() {
              return self.variantEffects[slot]
            },
            setVariantEffects(state) {
              self.setVariantEffects(slot, state)
            },
          },
          () => isAlive(self),
          (request, signal) =>
            fetchVariantEffects(request, getSession(self), signal),
        )
      }
      addDisposer(
        self,
        autorun(() => {
          const slots = new Set([
            ...Object.keys(self.variantEffectAsks),
            ...Object.keys(self.variantEffects),
          ])
          for (const slot of slots) {
            const loader = loaders.get(slot) ?? loaderOf(slot)
            loaders.set(slot, loader)
            loader()
          }
        }),
      )
      addDisposer(self, () => {
        for (const loader of loaders.values()) {
          loader.cancel()
        }
      })
      // SIFTS for a PDB entry. Retry (siftsAttempt) asks again after a failure,
      // which otherwise stood for the session and left the chain's UniProt
      // entry, its fusion unmapping and AlphaMissense unresolved
      if (pdbId) {
        addDisposer(
          self,
          autorun(() => {
            const attempt = self.siftsAttempt
            if (self.uniProtMappings !== undefined) {
              return
            }
            const current = () => isAlive(self) && self.siftsAttempt === attempt
            self.setUniProtMappings(undefined, undefined)
            loadPdbEntry(pdbId).then(
              entry => {
                if (current()) {
                  self.setUniProtMappings(entry.mappings)
                }
              },
              (e: unknown) => {
                if (current()) {
                  self.setUniProtMappings(undefined, e)
                }
              },
            )
          }),
        )
      }
      // Resolves once, when the structure has what the seed's numbering needs,
      // unless the user has set or cleared the selection by then. A seed of
      // positions alone resolves here and now.
      const seed: SelectionTarget = {
        positions: self.initialSelection,
        residues: self.initialResidues,
        transcriptResidues: self.initialTranscriptResidues,
      }
      if (self.seededSelection) {
        addDisposer(
          self,
          when(
            () =>
              self.selectionTouched ||
              self.resolveSelection(seed) !== undefined,
            () => {
              self.applySeed(self.resolveSelection(seed) ?? [])
            },
          ),
        )
      }

      addDisposer(
        self,
        autorun(() => {
          const { hovered, views } = getSession(self)
          const hover = connectedHoverTranscriptPos({
            hovered,
            views,
            mapping: self.genomeToTranscriptSeqMapping,
            connectedViewId: self.connectedViewId,
            genomeViewReady: !!self.connectedView?.initialized,
            naming: self.genomeNaming,
          })
          if (hover) {
            self.setConnectedHoveredPosition(
              self.coordinateMapper?.transcriptToStructure(
                transcriptPos(hover.transcriptPos),
              ),
              hover.source,
            )
          } else if (self.hoverPosition?.source !== 'structure') {
            // a hover from the 3D structure is cleared by Mol*'s leave event
            self.setConnectedHoveredPosition(undefined)
          }
        }),
      )
    },
  }))
  .extend(self => {
    const aligner = makeStructureAligner(self)
    return {
      actions: {
        supersedeAlignment: aligner.supersede,
        /**
         * #action
         * Applies an identical sequence's free alignment at once, superseding
         * whatever is still running, and sends any other to the worker.
         */
        runAlignment: aligner.runAlignment,
        /**
         * #action
         * The user's override of which chain the transcript maps to. The
         * alignment is recomputed against that entity's sequence, and every
         * highlight that derived from the old one is dropped, since its
         * positions meant residues of another chain.
         */
        chooseEntity: aligner.chooseEntity,
        afterAttach() {
          addDisposer(self, autorun(aligner.decide))
        },
      },
    }
  })
  .actions(self => ({
    /**
     * #action
     * A user's own alignment, which no answer still running in the worker
     * may replace. One spelling another chain switches to it as a pick would,
     * so the old chain's selection does not land on the new chain's residues.
     */
    importAlignment(alignment: PairwiseAlignment) {
      const { entities, mappedEntityId } = self
      const fit = entities
        ? entityAlignedTo(
            alignment,
            self.userProvidedTranscriptSequence,
            entities,
            mappedEntityId,
          )
        : undefined
      if (fit && 'entityId' in fit && fit.entityId !== mappedEntityId) {
        self.switchEntity(fit.entityId)
      }
      self.supersedeAlignment()
      self.setAlignment(alignment, true)
    },
  }))

// Shorthand: a `{ pdbId }` snapshot resolves to a concrete `url` at
// hydration, so a hand-authored snapshot loads without the caller knowing
// RCSB's URL format. A `{ uniprotId }` keeps the accession instead and the
// loader resolves the file. An explicit url/data always wins, and an
// AlphaFold url fills in the accession it names. Idempotent: a re-snapshot
// carries an already-set url, so it passes through unchanged.
//
// A given accession outranks the one the url spells, because they differ
// exactly when it matters. `{ gene: 'TP53', transcriptId: 'NM_001126118.2',
// uniprotId: 'P04637' }` opens the isoform file AF-P04637-4-F1 its transcript
// was folded from, as the launch dialog does for an isoform, and the loader
// opens an isoform file such as AF-P11532-2-F1 for an accession AlphaFold DB
// folded as isoforms alone. Reading the accession back off that url would
// save the isoform's, which UniProt's GFF endpoint does not serve, so a
// reopened session lost its entry link. The entry's features are numbered for
// the entry, not the isoform file, so `structureUniProt` withholds them.
//
// A snapshot carrying an alignment but no alignmentImported predates the
// flag or was written by hand; either way the alignment is used as given.
// `chains` lifts to the `chain` predicate it is (liftChains).
//
// A node's own type is the inner model, so applySnapshot on a structure node
// or getType(node).create() skips this; apply specs through the view's array.
const StructureFromSpec = types.snapshotProcessor(Structure, {
  preProcessor(spec: ProteinStructureSpec) {
    const { pdbId, uniprotId, show, ...rest } = liftChains(spec)
    const url = resolveStructureUrl({ ...rest, uniprotId, pdbId })
    return {
      ...rest,
      url,
      uniprotId:
        uniprotId ?? (url ? getUniprotIdFromAlphaFoldTarget(url) : undefined),
      alignmentImported:
        rest.alignmentImported ?? rest.pairwiseAlignment !== undefined,
      show: show ?? true,
    }
  },
  postProcessor({ show, ...snapshot }) {
    return show ? snapshot : { ...snapshot, show }
  },
})

export default StructureFromSpec

export type JBrowsePluginProteinStructureStateModel = typeof StructureFromSpec
export type JBrowsePluginProteinStructureModel =
  Instance<JBrowsePluginProteinStructureStateModel>
