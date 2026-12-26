import { SimpleFeature, isGeneLikeType } from '@jbrowse/core/util'
import { stripStopCodon } from 'p2s_mapper'

import type { Feature } from '@jbrowse/core/util'

function isCDS(feature: Feature) {
  return feature.get('type')?.toLowerCase() === 'cds'
}

function cdsRows(feature: Feature) {
  return feature.get('subfeatures')?.filter(isCDS) ?? []
}

/** Rows of one protein as the transcript they are, for a file that writes none:
 * the first row's attributes, among them its accession, over all their bases */
function transcriptOfRows(rows: readonly Feature[]) {
  const [first] = rows
  return first
    ? [
        new SimpleFeature({
          ...first.toJSON(),
          start: Math.min(...rows.map(r => r.get('start'))),
          end: Math.max(...rows.map(r => r.get('end'))),
          subfeatures: rows.map((r, i) => ({
            ...r.toJSON(),
            uniqueId: `${r.id()}-${i}`,
          })),
        }),
      ]
    : []
}

/** bases a ribosome slips back over, which one protein's rows then share */
const SLIP = 2

/** bases two rows share, none or fewer where they are apart */
function shared(a: Feature, b: Feature) {
  return (
    Math.min(a.get('end'), b.get('end')) -
    Math.max(a.get('start'), b.get('start'))
  )
}

function sameSpan(a: Feature, b: Feature) {
  return a.get('start') === b.get('start') && a.get('end') === b.get('end')
}

/**
 * CDS rows by the protein they code for. A `protein_id` says which; without
 * one an ID does, but only where rows of two IDs overlap, as no protein's own
 * exons do: some files give every exon's row an ID of its own. In such a file,
 * where no ID has two rows, a slip or a row listed twice is an overlap too.
 */
function rowsByProtein(rows: readonly Feature[]) {
  const by = (attribute: string) =>
    // an attribute with two values is an array of its own on each row
    Map.groupBy(rows, r => String(r.get(attribute)))
  if (rows.every(r => r.get('protein_id') !== undefined)) {
    return [...by('protein_id').values()]
  }
  const groups = [...by('id').values()]
  const idPerRow = groups.every(g => g.length === 1)
  const clash = (x: Feature, y: Feature) =>
    idPerRow ? shared(x, y) > SLIP && !sameSpan(x, y) : shared(x, y) > 0
  const apart = groups.every((a, i) =>
    groups.slice(i + 1).every(b => !a.some(x => b.some(y => clash(x, y)))),
  )
  return apart ? [[...rows]] : groups
}

/**
 * The transcript of each protein the CDS rows directly under `feature` code
 * for: itself when they code for one, as an mRNA's or a bacterial gene's do.
 * NCBI hangs several proteins off one viral or bacterial gene, and a CDS it
 * lists cleavage products for arrives with its segments nested under it when
 * the ribosome slips between them, as in HIV's gag-pol.
 */
function transcriptsUnder(feature: Feature) {
  const rows = cdsRows(feature)
  const nested = rows.filter(r => cdsRows(r).length > 0)
  const groups = rowsByProtein(rows.filter(r => !nested.includes(r)))
  return nested.length === 0 && groups.length <= 1
    ? rows.length > 0
      ? [feature]
      : []
    : [...nested, ...groups.flatMap(transcriptOfRows)]
}

function findCodingTranscripts(feature: Feature) {
  const own = transcriptsUnder(feature)
  return own.length > 0
    ? own
    : isCDS(feature)
      ? transcriptOfRows([feature])
      : (feature.get('subfeatures') ?? [])
          .filter(f => isGeneLikeType(f.get('type')))
          .flatMap(transcriptsUnder)
}

const found = new WeakMap<Feature, Feature[]>()

/**
 * The transcripts the translator can read, each holding the CDS rows of one
 * protein directly: the feature's own (see transcriptsUnder), else its
 * gene-like children's. A CDS with no gene above it, as Prokka and Prodigal
 * write, is its own. One definition serves the menu gate, the isoform picker,
 * the translator and the codon mapping, so the menu never promises a protein
 * the dialog cannot compute. The same feature answers with the same objects.
 */
export function codingTranscripts(feature: Feature) {
  const transcripts = found.get(feature) ?? findCodingTranscripts(feature)
  found.set(feature, transcripts)
  return transcripts
}

/** Whether the type can lead to a protein, all a click on the canvas says */
export function mayCode(type: string | undefined) {
  return isGeneLikeType(type) || type?.toLowerCase() === 'cds'
}

export function isCodingFeature(feature: Feature) {
  return codingTranscripts(feature).length > 0
}

function holds(feature: Feature, id: string): boolean {
  return !!feature.get('subfeatures')?.some(f => f.id() === id || holds(f, id))
}

/** The transcript a click inside a feature means: the one clicked, or the one
 * whose cleavage product was */
export function clickedTranscriptId(feature: Feature, clickedId?: string) {
  return clickedId === undefined
    ? undefined
    : (codingTranscripts(feature)
        .find(t => holds(t, clickedId))
        ?.id() ?? clickedId)
}

/** The right-clicked transcript when it has no CDS, so the dialog maps
 * another of the gene's transcripts in its place */
export function uncodedTranscript(feature: Feature, transcriptId?: string) {
  return transcriptId &&
    !codingTranscripts(feature).some(t => t.id() === transcriptId)
    ? feature
        .get('subfeatures')
        ?.find(f => f.id() === transcriptId && !isCDS(f))
    : undefined
}

// GENCODE tags the transcript row; NCBI's RefSeq GFF carries no such tag and
// keeps Select status in separate tracks.
const REPRESENTATIVE_TAGS = ['MANE_Select', 'Ensembl_canonical']

function tagsOf(feature: Feature): unknown[] {
  const tag: unknown = feature.get('tag')
  return Array.isArray(tag)
    ? tag
    : typeof tag === 'string'
      ? tag.split(',')
      : []
}

/**
 * A stop codon inside the translation. A trailing one is its ordinary end, and
 * a selenoprotein's is selenocysteine: GENCODE tags its transcript `seleno` and
 * the translation keeps the `*`, while RefSeq's `transl_except` is translated
 * as U and leaves none.
 */
export function hasInternalStop(seq: string, transcript?: Feature) {
  return (
    stripStopCodon(seq).includes('*') &&
    !(transcript && tagsOf(transcript).includes('seleno'))
  )
}

/**
 * What a transcript's translation should be read with: a stop inside it, or a
 * CDS GENCODE tags as running past its annotated start or end.
 */
export function translationCautions(transcript?: Feature, seq?: string) {
  return [
    seq !== undefined && hasInternalStop(seq, transcript) && 'internal stop',
    transcript &&
      tagsOf(transcript).some(
        t => t === 'cds_start_NF' || t === 'cds_end_NF',
      ) &&
      'incomplete CDS',
  ].filter(caution => typeof caution === 'string')
}

/** The transcript its annotation flags as the gene's representative. */
export function flaggedTranscriptId(transcripts: Feature[]) {
  for (const tag of REPRESENTATIVE_TAGS) {
    const flagged = transcripts.find(t => tagsOf(t).includes(tag))
    if (flagged) {
      return flagged.id()
    }
  }
  return undefined
}
