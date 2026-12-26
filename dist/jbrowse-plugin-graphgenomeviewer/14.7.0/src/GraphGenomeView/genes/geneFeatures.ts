import {
  mergeOverlappingByName,
  mergedIntervals,
} from '@jbrowse/bandage-core/genes/geneFiles'
import { hydrateTrackConfig, readConfObject } from '@jbrowse/core/configuration'
import SerializableFilterChain from '@jbrowse/core/pluggableElementTypes/renderers/util/serializableFilterChain'
import { isGeneLikeType } from '@jbrowse/core/util'
import {
  colorConfigSchema,
  colorSnapshotOf,
} from '@jbrowse/display-kit/colorConfigSchema'
import { getType, isStateTreeNode } from '@jbrowse/mobx-state-tree'

import { REPEAT_TRACK_HINT } from '../repeats/repeatFeatures'
import { namedTrack, ownField, trackLabel } from '../trackFeatures'

import type { FeatureLike, TrackChoice } from '../trackFeatures'
import type { GeneModel } from '@jbrowse/bandage-core/genes/genePins'
import type PluginManager from '@jbrowse/core/PluginManager'
import type {
  AnyConfigurationModel,
  AnyTrackConfig,
} from '@jbrowse/core/configuration'
import type { Feature } from '@jbrowse/core/util'
import type { FieldPredicate } from '@jbrowse/core/util/fieldPredicate'
import type { JexlInstance } from '@jbrowse/core/util/jexlStrings'
import type { ColorSetting } from '@jbrowse/display-kit/colorConfigSchema'
import type { Instance } from '@jbrowse/mobx-state-tree'

// The adapters whose tracks hold gene models, in the order the session's
// tracks are searched when no track is named.
export const GENE_ADAPTER_TYPES = new Set([
  'Gff3TabixAdapter',
  'Gff3Adapter',
  'BedTabixAdapter',
  'BedAdapter',
  'GtfTabixAdapter',
  'GtfAdapter',
  'BigBedAdapter',
  'NCListAdapter',
])

const GENE_TRACK_HINT = /gene|refseq|gencode|ensembl|annotation/i

// A BED track is as often peaks or repeats as genes, so one counts only where
// its name says it is annotation
const BED_ADAPTER_TYPES = new Set(['BedTabixAdapter', 'BedAdapter'])

// Which of the session's tracks to read genes from: the named one while the
// assembly has it (a saved pick can name a track since removed), else the
// first gene-bearing track on the assembly whose name says it is annotation,
// else the first non-BED gene-bearing track. A track whose name says repeats is
// never picked unnamed, as "RepeatMasker annotation" would be.
export function pickGeneTrack<T extends TrackChoice>(
  tracks: T[],
  named: string,
) {
  const chosen = named ? namedTrack(tracks, named) : undefined
  if (chosen) {
    return chosen
  }
  const candidates = tracks.filter(
    t =>
      GENE_ADAPTER_TYPES.has(t.adapterType) &&
      !REPEAT_TRACK_HINT.test(trackLabel(t)),
  )
  return (
    candidates.find(t => GENE_TRACK_HINT.test(trackLabel(t))) ??
    candidates.find(t => !BED_ADAPTER_TYPES.has(t.adapterType))
  )
}

const TE_TRACK_HINT = /\bTEs?\b|transpos/i

// What a walk row's boxes are, for the key: TEs where the annotation track's
// name says so, else genes
export function annotationNoun(track: TrackChoice | undefined) {
  return track && TE_TRACK_HINT.test(trackLabel(track)) ? 'TE' : 'gene'
}

type FeatureColor = Instance<typeof colorConfigSchema>

interface LaneView {
  tracks?: readonly {
    configuration: AnyConfigurationModel
    displays: readonly { configuration: AnyConfigurationModel }[]
  }[]
}

// The config of the gene track's lane in the view the graph is drawn in. None
// where the view shows no such lane, or has no tracks, as a graph genome view
// of its own.
const laneConfig = (view: object, trackId: string | undefined) =>
  (view as LaneView).tracks?.find(
    t => readConfObject(t.configuration, 'trackId') === trackId,
  )?.displays[0]?.configuration

// "Only genes" on a feature lane tests a field the lane works out of each
// feature's type, and no file has
const GENE_LIKE_FIELD = 'geneLike'

// What passes the filter of the gene track's lane, so the chips name what the
// lane draws, or undefined where it has none. `geneLike` is tested apart from
// the rest, as the lane does, with the types its config counts as genes.
export function laneFilterOf(
  view: object,
  trackId: string | undefined,
  jexl: JexlInstance,
) {
  const lane = laneConfig(view, trackId)
  const listed = <T>(slot: string) =>
    (lane && (readConfObject(lane, slot) as T[] | undefined)) ?? []
  const filters = listed<string | FieldPredicate>('filter')
  if (filters.length === 0) {
    return undefined
  }
  const geneTypes = new Set(
    [
      ...listed<string>('transcriptTypes'),
      ...listed<string>('containerTypes'),
      'CDS',
    ].map(type => type.toLowerCase()),
  )
  const testsType = (filter: string | FieldPredicate) =>
    typeof filter !== 'string' && filter.field === GENE_LIKE_FIELD
  const byType = new SerializableFilterChain({
    filters: filters.filter(testsType),
    jexl,
  })
  const rest = new SerializableFilterChain({
    filters: filters.filter(filter => !testsType(filter)),
    jexl,
  })
  return (f: Feature) => {
    const type = (ownField(f, 'type') as string | undefined) ?? ''
    const geneLike = isGeneLikeType(type) || geneTypes.has(type.toLowerCase())
    return byType.passes({ get: () => geneLike }) && rest.passes(f)
  }
}

const isFeatureColor = (color: unknown): color is FeatureColor =>
  isStateTreeNode(color) && getType(color).name === colorConfigSchema.name

// The gene track's `encoding.color`, off its lane in `view`, which may show a
// display other than the one its config opens on. A display with a colour
// object of another kind paints by rules of its own, so it gives none
export function trackColorSetting(
  view: object | undefined,
  track: AnyTrackConfig,
  pluginManager: PluginManager,
): ColorSetting | undefined {
  const config = isStateTreeNode(track)
    ? track
    : hydrateTrackConfig(pluginManager, track)
  const { displays } = (config ?? {}) as {
    displays?: readonly AnyConfigurationModel[]
  }
  const display = (view && laneConfig(view, track.trackId)) ?? displays?.[0]
  const color = (display as { encoding?: { color?: unknown } } | undefined)
    ?.encoding?.color
  return isFeatureColor(color) ? colorSnapshotOf(color) : undefined
}

// Records spanning a whole sequence, the types the GFF3 adapter declines to
// widen a fetch for. RefSeq opens every molecule with a `region` named
// ANONYMOUS.
const WHOLE_SEQUENCE_TYPES = new Set([
  'chromosome',
  'region',
  'contig',
  'supercontig',
  'scaffold',
])

// JBrowse's BED parser splits a coding BED12 block into CDS and UTR parts and
// keeps `exon` for non-coding ones, so all of them are exon
const EXON_PARTS = new Set([
  'exon',
  'CDS',
  'five_prime_UTR',
  'three_prime_UTR',
  'UTR',
])

const childrenOf = (f: FeatureLike) =>
  (ownField(f, 'subfeatures') as FeatureLike[] | undefined) ?? []

function exonsOf(f: FeatureLike, into: { start: number; end: number }[]) {
  const type = ownField(f, 'type')
  if (typeof type === 'string' && EXON_PARTS.has(type)) {
    into.push({
      start: ownField(f, 'start') as number,
      end: ownField(f, 'end') as number,
    })
  }
  for (const child of childrenOf(f)) {
    exonsOf(child, into)
  }
}

// A gene and the track's features it was made of, a BED track's transcripts
export interface TrackGene extends GeneModel {
  features: readonly Feature[]
}

// A GFF3 attribute with commas in it arrives as a list: an annotation carried
// over to an assembly names a gene spanning three of the reference's
// `Name=AT5G17930,AT5G17950,AT5G17960`
function nameOf(f: FeatureLike) {
  const name =
    ownField(f, 'gene_name') ??
    ownField(f, 'name') ??
    ownField(f, 'gene') ??
    ownField(f, 'gene_id')
  return Array.isArray(name) ? name.join(', ') : (name as string | undefined)
}

const isGene = (f: FeatureLike) =>
  /gene(_segment)?$/i.test((ownField(f, 'type') as string | undefined) ?? '')

const isOrHoldsGene = (f: FeatureLike): boolean =>
  isGene(f) || childrenOf(f).some(isOrHoldsGene)

// The genes of a row that is none and holds some, as a GFF3 operon does, as
// JBrowse draws them (groupedGenes.ts in plugins/features); else the row
function rowsOf(f: FeatureLike): FeatureLike[] {
  const genes = isGene(f) ? [] : childrenOf(f).filter(isOrHoldsGene)
  return genes.length > 0 ? genes.flatMap(rowsOf) : [f]
}

// Genes from a track's features: every top-level feature but a whole-sequence
// record, an operon's genes each as their own, that `admits` passes. A gene is
// named by the first of gene_name, name, gene and gene_id it carries, and the
// exons found anywhere under it are merged. A feature with no exons is one
// exon, its whole span. A BED track gives one feature per transcript, so a
// name's overlapping features merge, while its copies down the contig stay
// apart. UCSC's ncbiRefSeq.gff gene records carry their symbol only as gene_id.
// A feature with none of those names is left out: its raw ID, RefSeq's
// `id-NC_000913.3:1978503..1979270`, only restates where it is.
export function geneModelsFrom(
  features: FeatureLike[],
  admits: (f: Feature) => boolean = () => true,
): TrackGene[] {
  const genes: TrackGene[] = []
  for (const f of features
    .flatMap(rowsOf)
    .filter(row => admits(row as Feature))) {
    const name = nameOf(f)
    const start = ownField(f, 'start') as number
    const end = ownField(f, 'end') as number
    if (
      !name ||
      !(end > start) ||
      WHOLE_SEQUENCE_TYPES.has(ownField(f, 'type') as string)
    ) {
      continue
    }
    const exons: { start: number; end: number }[] = []
    exonsOf(f, exons)
    genes.push({
      name,
      refName: ownField(f, 'refName') as string,
      start,
      end,
      strand: (ownField(f, 'strand') as number | undefined) ?? 0,
      exons: exons.length ? mergedIntervals(exons) : [{ start, end }],
      features: [f as Feature],
    })
  }
  const byName = Map.groupBy(genes, g => g.name)
  return mergeOverlappingByName(genes).map(gene => ({
    ...gene,
    features: (byName.get(gene.name) ?? [])
      .filter(
        g =>
          g.refName === gene.refName &&
          g.strand === gene.strand &&
          g.start < gene.end &&
          g.end > gene.start,
      )
      .flatMap(g => g.features),
  }))
}

function codingOf(f: FeatureLike, into: { start: number; end: number }[]) {
  if (ownField(f, 'type') === 'CDS') {
    into.push({
      start: ownField(f, 'start') as number,
      end: ownField(f, 'end') as number,
    })
  }
  for (const child of childrenOf(f)) {
    codingOf(child, into)
  }
}

// A gene with what of its exons its features say is coding sequence
export function withCoding(gene: TrackGene): TrackGene {
  const coding: { start: number; end: number }[] = []
  for (const f of gene.features) {
    codingOf(f, coding)
  }
  return coding.length > 0 ? { ...gene, coding: mergedIntervals(coding) } : gene
}
