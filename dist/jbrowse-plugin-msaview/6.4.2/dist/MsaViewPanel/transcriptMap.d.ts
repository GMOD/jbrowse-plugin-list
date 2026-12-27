import { genomeToTranscriptSeqMapping } from 'g2p_mapper';
export declare const MAX_CODING_BASES = 1000000;
export type TranscriptMap = ReturnType<typeof genomeToTranscriptSeqMapping> & {
    codingPositions: number[];
};
/**
 * The genome mapping of the linked transcript, or why there is none. The
 * reason reaches the view's notices: a transcript that does not map leaves
 * every genome link dead with nothing else to say so.
 */
export declare function transcriptMapping(feature: unknown): {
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
/**
 * The transcript residues whose codons have a base in a genome range. A
 * ribosome that slips back reads a base in two codons, and `g2p` keeps the
 * later. A range holding all of one of them names that one alone, since the
 * codon a structure publishes spans the other's base too.
 */
export declare function proteinPositionsInRange(map: Pick<TranscriptMap, 'g2p' | 'p2gCodon' | 'codingPositions'>, start: number, end: number): Set<number>;
