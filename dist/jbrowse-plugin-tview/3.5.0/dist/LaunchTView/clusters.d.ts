import type { ArrayBlock } from './alleles';
import type { ReadLayout } from './readLayout';
export declare const REFERENCE_ALLELE = "Reference";
export declare const insertionEvent: (pos: number) => string;
export declare const arrayEvent: (array: ArrayBlock) => string;
/**
 * Each read's group within its sample by row name, `A` the first, and what the
 * group has at the heaviest site its sample's groups differ at. A sample whose
 * reads agree has no groups, and is named for what most of them have at the
 * heaviest site the samples together differ at. A read spanning none of its
 * sample's sites is in no group. Each allele also has the event it is named
 * for and a colour, the reference grey and the others in the order met.
 */
export declare function clusterAlleles(reads: ReadLayout[], arrays: ArrayBlock[], window: {
    start: number;
    end: number;
}, referenceName?: string): {
    clusters: Map<string, string>;
    alleles: Map<string, string>;
    alleleEvents: Map<string, string>;
    alleleColors: Map<string, string>;
};
export declare function clusterReads(reads: ReadLayout[], arrays: ArrayBlock[], window: {
    start: number;
    end: number;
}, referenceName?: string): Map<string, string>;
