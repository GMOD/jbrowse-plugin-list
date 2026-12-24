import { SimpleFeature } from '@jbrowse/core/util'
import { getGeneticCode } from '@jbrowse/core/util/geneticCodes'
import { describe, expect, it } from 'vitest'

import { genomeToTranscriptSeqMapping } from '../mappings'
import {
  codingTranscripts,
  hasInternalStop,
  isCodingFeature,
  translationCautions,
  uncodedTranscript,
} from './codingFeature'
import { translateTranscripts } from './utils/translateTranscripts'

import type { SimpleFeatureSerialized } from '@jbrowse/core/util'

function feature(type: string, subfeatures: SimpleFeature[] = []) {
  return new SimpleFeature({
    uniqueId: `${type}-${Math.random()}`,
    refName: 'chr1',
    start: 0,
    end: 100,
    type,
    subfeatures: subfeatures.map(s => s.toJSON()),
  })
}

describe('translationCautions', () => {
  const tagged = (tag: unknown) =>
    new SimpleFeature({
      uniqueId: 't',
      refName: 'chr1',
      start: 0,
      end: 100,
      type: 'mRNA',
      tag,
    })

  it('flags a stop inside the translation, not the one ending it', () => {
    expect(translationCautions(undefined, 'MKT*')).toEqual([])
    expect(translationCautions(undefined, 'MK*TL*')).toEqual(['internal stop'])
  })

  it("reads a GENCODE selenoprotein's interior stop as selenocysteine", () => {
    expect(
      translationCautions(tagged('basic,seleno,MANE_Select'), 'MCAAR*LAA*'),
    ).toEqual([])
    expect(hasInternalStop('MCAAR*LAA*', tagged(['seleno']))).toBe(false)
  })

  it("flags GENCODE's incomplete-CDS tags in either spelling of the tag list", () => {
    expect(translationCautions(tagged('basic,cds_start_NF'))).toEqual([
      'incomplete CDS',
    ])
    expect(translationCautions(tagged(['cds_end_NF']), 'M*K')).toEqual([
      'internal stop',
      'incomplete CDS',
    ])
    expect(translationCautions(tagged('MANE_Select'), 'MK')).toEqual([])
  })
})

describe('isCodingFeature', () => {
  it('finds a CDS anywhere below the feature', () => {
    const gene = feature('gene', [
      feature('mRNA', [feature('exon'), feature('CDS')]),
    ])
    expect(isCodingFeature(gene)).toBe(true)
  })

  it('is false for a transcript with exons only', () => {
    const lnc = feature('lnc_RNA', [feature('exon'), feature('exon')])
    expect(isCodingFeature(lnc)).toBe(false)
  })

  it('is true for a CDS with no gene above it, as Prokka writes', () => {
    expect(isCodingFeature(feature('CDS'))).toBe(true)
  })
})

describe('codingTranscripts', () => {
  it('lists the gene-like children that carry CDS records', () => {
    const coding = feature('mRNA', [feature('CDS')])
    const retained = feature('transcript', [feature('exon')])
    const gene = feature('gene', [coding, retained])
    expect(codingTranscripts(gene).map(f => f.get('type'))).toEqual(['mRNA'])
  })

  it('is the feature itself when its CDS records hang directly off it', () => {
    const mrna = feature('mRNA', [feature('cds')])
    expect(codingTranscripts(mrna)).toEqual([mrna])
  })

  it('reaches a V_gene_segment the way it reaches an mRNA', () => {
    const gene = feature('gene', [feature('V_gene_segment', [feature('CDS')])])
    expect(codingTranscripts(gene)).toHaveLength(1)
  })
})

describe('uncodedTranscript', () => {
  const coding = feature('mRNA', [feature('CDS')])
  const retained = feature('transcript', [feature('exon')])
  const gene = feature('gene', [coding, retained])

  it('is the right-clicked transcript when it has no CDS', () => {
    expect(uncodedTranscript(gene, retained.id())?.id()).toBe(retained.id())
  })

  it('is nothing for a coding transcript, or with none right-clicked', () => {
    expect(uncodedTranscript(gene, coding.id())).toBeUndefined()
    expect(uncodedTranscript(gene)).toBeUndefined()
  })

  it("is nothing for a bacterial gene's own CDS", () => {
    const cds = feature('CDS')
    expect(uncodedTranscript(feature('gene', [cds]), cds.id())).toBeUndefined()
  })
})

// Features as @gmod/gff-nostream hands them over, on a contig of 60 bases
const CONTIG = 'ATGAAACGTTTAGCTTCTGGTCATGAAACTTGGTAACCGTTACATAGCATGTTTCATTAA'
const COMPLEMENT: Record<string, string> = { A: 'T', C: 'G', G: 'C', T: 'A' }

let made = 0
function row(
  type: string,
  start: number,
  end: number,
  attributes: Record<string, unknown> = {},
  subfeatures: SimpleFeatureSerialized[] = [],
): SimpleFeatureSerialized {
  return {
    uniqueId: `row-${made++}`,
    refName: 'NC_1',
    strand: 1,
    phase: type === 'CDS' ? 0 : undefined,
    type,
    start,
    end,
    ...attributes,
    subfeatures,
  }
}

/** Each protein of a gene, checked codon by codon: the bases the mapping gives
 * a residue spell the letter the translation has there */
async function proteinsOf(gene: SimpleFeatureSerialized) {
  const translated = await translateTranscripts({
    transcripts: codingTranscripts(new SimpleFeature(gene)),
    fetchSpan: ({ start, end }) =>
      Promise.resolve({ seq: CONTIG.slice(start, end) }),
  })
  const { codonTable } = getGeneticCode()
  return translated.map(({ feature: transcript, seq = '' }) => {
    const { p2gCodon, strand } = genomeToTranscriptSeqMapping(transcript)
    const read = Object.values(p2gCodon).map(
      bases =>
        codonTable[
          bases
            .map(b => (strand === 1 ? CONTIG[b]! : COMPLEMENT[CONTIG[b]!]!))
            .join('')
        ],
    )
    expect(read.join('')).toBe(seq)
    return { name: transcript.get('name'), seq }
  })
}

describe('the proteins of a viral or bacterial gene', () => {
  // HIV gag-pol: the ribosome slips back a base, which both segments then hold,
  // and the CDS's cleavage products nest its segments under a CDS of its own
  it('reads a slipping polyprotein in frame on both sides of the slip', async () => {
    const protein = { name: 'gag-pol', protein_id: 'NP_1' }
    const gene = row('gene', 0, 26, { name: 'gag-pol gene' }, [
      row('CDS', 0, 26, protein, [
        row('CDS', 0, 12, protein),
        row('CDS', 11, 26, protein),
        row('mature_protein_region_of_CDS', 14, 26),
      ]),
    ])
    expect(await proteinsOf(gene)).toEqual([
      { name: 'gag-pol', seq: 'MKRLSFWS*' },
    ])
  })

  // E. coli's mrcB: a second protein from a start codon inside the first
  it('lists each protein of one gene, not their rows run together', async () => {
    const gene = row('gene', 0, 36, { name: 'mrcB' }, [
      row('CDS', 0, 36, { name: 'long', protein_id: 'NP_1' }),
      row('CDS', 3, 36, { name: 'short', protein_id: 'NP_2' }),
    ])
    expect(await proteinsOf(gene)).toEqual([
      { name: 'long', seq: 'MKRLASGHETW*' },
      { name: 'short', seq: 'KRLASGHETW*' },
    ])
  })

  // E. coli's copA: on the reverse strand, and one of the two slips
  it('keeps two overlapping proteins of the reverse strand apart', async () => {
    const minus = { strand: -1 }
    const gene = row('gene', 36, 60, { ...minus, name: 'copA' }, [
      row('CDS', 36, 60, { ...minus, name: 'whole', protein_id: 'NP_1' }),
      row('CDS', 51, 60, { ...minus, name: 'slip', protein_id: 'NP_2' }),
      row('CDS', 43, 52, { ...minus, name: 'slip', protein_id: 'NP_2' }),
    ])
    expect((await proteinsOf(gene)).map(p => p.name)).toEqual(['whole', 'slip'])
  })

  it('tells proteins apart by ID where the file names no protein', async () => {
    const gene = row('gene', 0, 36, {}, [
      row('CDS', 0, 36, { id: 'cds-1', name: 'long' }),
      row('CDS', 3, 36, { id: 'cds-2', name: 'short' }),
    ])
    expect((await proteinsOf(gene)).map(p => p.name)).toEqual(['long', 'short'])
  })

  it("joins one protein's exons though each row has an ID of its own", async () => {
    const gene = row('gene', 0, 36, { name: 'spliced' }, [
      row('CDS', 0, 6, { id: 'cds-1.1' }),
      row('CDS', 9, 36, { id: 'cds-1.2' }),
    ])
    expect(await proteinsOf(gene)).toEqual([
      { name: 'spliced', seq: 'MKLASGHETW*' },
    ])
  })

  it('keeps one protein whole across a slip, a row listed twice and a protein_id of two values', () => {
    for (const rows of [
      [
        row('CDS', 0, 12, { id: 'cds-1.1' }),
        row('CDS', 11, 26, { id: 'cds-1.2' }),
      ],
      [
        row('CDS', 0, 6, { id: 'cds-1.1' }),
        row('CDS', 0, 6, { id: 'cds-1.1b' }),
        row('CDS', 9, 36, { id: 'cds-1.2' }),
      ],
      [
        row('CDS', 0, 6, { protein_id: ['NP_1', 'P1'] }),
        row('CDS', 9, 36, { protein_id: ['NP_1', 'P1'] }),
      ],
    ]) {
      const mrna = new SimpleFeature(row('mRNA', 0, 36, {}, rows))
      expect(codingTranscripts(mrna)).toEqual([mrna])
    }
  })

  // an ID with several rows is a protein's, so an exon two share is not one row
  // listed twice, nor a shared base a slip
  it('keeps isoforms apart that share whole exons, or a base', () => {
    const ids = (rows: SimpleFeatureSerialized[]) =>
      codingTranscripts(new SimpleFeature(row('gene', 0, 60, {}, rows))).map(
        t => t.get('id'),
      )
    expect(
      ids([
        row('CDS', 0, 9, { id: 'a' }),
        row('CDS', 20, 29, { id: 'a' }),
        row('CDS', 40, 49, { id: 'a' }),
        row('CDS', 0, 9, { id: 'b' }),
        row('CDS', 40, 49, { id: 'b' }),
      ]),
    ).toEqual(['a', 'b'])
    expect(
      ids([
        row('CDS', 0, 9, { id: 'a' }),
        row('CDS', 20, 30, { id: 'a' }),
        row('CDS', 29, 59, { id: 'b' }),
      ]),
    ).toEqual(['a', 'b'])
  })

  // the GFF3 specification's own example, EDEN.3
  it('lists both proteins of an mRNA translated from two starts', () => {
    const mrna = new SimpleFeature(
      row('mRNA', 1049, 9000, { name: 'EDEN.3' }, [
        row('CDS', 3300, 3902, { id: 'cds00003' }),
        row('CDS', 4999, 5500, { id: 'cds00003' }),
        row('CDS', 3390, 3902, { id: 'cds00004' }),
        row('CDS', 4999, 5500, { id: 'cds00004' }),
      ]),
    )
    expect(codingTranscripts(mrna).map(t => t.get('id'))).toEqual([
      'cds00003',
      'cds00004',
    ])
  })

  it('maps a CDS with no gene above it, and one with no strand', async () => {
    expect(await proteinsOf(row('CDS', 0, 36, { name: 'dnaA' }))).toEqual([
      { name: 'dnaA', seq: 'MKRLASGHETW*' },
    ])
    expect(
      await proteinsOf(row('cds', 0, 36, { name: 'orf', strand: undefined })),
    ).toEqual([{ name: 'orf', seq: 'MKRLASGHETW*' }])
  })

  it('answers with the same transcripts each time it is asked', () => {
    const gene = new SimpleFeature(
      row('gene', 0, 36, {}, [
        row('CDS', 0, 36, { protein_id: 'NP_1' }),
        row('CDS', 3, 36, { protein_id: 'NP_2' }),
      ]),
    )
    expect(codingTranscripts(gene)[1]).toBe(codingTranscripts(gene)[1])
  })
})
