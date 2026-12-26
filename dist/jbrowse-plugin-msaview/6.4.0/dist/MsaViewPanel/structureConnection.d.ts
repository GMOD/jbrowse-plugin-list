interface GenomeHighlight {
    refName?: string;
    start: number;
    end: number;
}
export interface ProteinViewStructure {
    url?: string;
    connectedViewId?: string;
    uniprotId?: string;
    structureSequences?: string[];
    /** the residue under the pointer, transient */
    hoverGenomeHighlights?: GenomeHighlight[];
    /** the clicked domain, persistent; also what `initialSelection` lights */
    clickGenomeHighlights?: GenomeHighlight[];
}
export interface ProteinView {
    type: 'ProteinView';
    id: string;
    displayName?: string;
    structures: ProteinViewStructure[];
}
export declare function isProteinView(view: unknown): view is ProteinView;
/**
 * Extract all ProteinView instances from a session's views array.
 */
export declare function getProteinViews(views: {
    type: string;
}[]): ProteinView[];
export {};
