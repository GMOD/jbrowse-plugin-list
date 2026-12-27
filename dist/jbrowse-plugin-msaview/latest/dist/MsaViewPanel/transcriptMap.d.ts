import { genomeToTranscriptSeqMapping } from 'g2p_mapper';
export declare const MAX_CODING_BASES = 1000000;
export type TranscriptMap = GenomeMapping & {
    codingPositions: number[];
};
/**
 * What one position of the query row is: a residue, read from a codon, or one
 * base of the coding sequence, as in an alignment of CDS nucleotides.
 */
export type RowUnit = 'residue' | 'base';
/**
 * What the query row counts. Its letters alone do not say: a short peptide can
 * spell itself in the nucleotide codes, as MKAS does. A row holding more
 * letters than the transcript has codons cannot be its protein, so a
 * nucleotide row that long is its coding sequence.
 */
export declare function rowUnitOf(feature: unknown, row: {
    nucleotide: boolean;
    letters: number;
}): RowUnit;
/**
 * The genome mapping of the linked transcript, or why there is none. The
 * reason reaches the view's notices: a transcript that does not map leaves
 * every genome link dead with nothing else to say so.
 *
 * `unit` is what the query row counts. With `base` the map's positions are
 * coding bases and `p2gCodon` holds one genome base per position, so every
 * reader of the map lights a base.
 */
export declare function transcriptMapping(feature: unknown, unit?: RowUnit): {
    reason: string;
} | {
    map: {
        g2p: Record<number, number>;
        p2g: Record<number, number>;
        p2gCodon: Record<number, number[]>;
        refName: string;
        strand: number;
        codingPositions: number[];
    };
};
type GenomeMapping = ReturnType<typeof genomeToTranscriptSeqMapping>;
/**
 * The transcript residues whose codons have a base in a genome range. A
 * ribosome that slips back reads a base in two codons, and `g2p` keeps the
 * later. A range holding all of one of them names that one alone, since the
 * codon a structure publishes spans the other's base too.
 */
export declare function proteinPositionsInRange(map: Pick<TranscriptMap, 'g2p' | 'p2gCodon' | 'codingPositions'>, start: number, end: number): Set<number>;
export {};
