import type { GenomeRegion, SeqPosModel } from './msaCoordToGenomeCoord';
import type { AlignmentMark, Annotation, ColorChannel, FeatureEncodingSpec, SharedScale } from 'react-msaview';
export type DomainKind = 'domain' | 'site';
/** One accession the alignment draws on the query row. */
export interface ConnectedDomain {
    /** the label the alignment's legend shows for the accession */
    name: string;
    accession: string;
    /**
     * `site` for a set of functional residues (a CDD Site, a GFF `*_site`),
     * `domain` for anything else
     */
    kind: DomainKind;
    /**
     * 0-based half-open, ascending, contiguous bases merged: one region per exon
     * piece of a domain, or per run of a site's scattered residues, in the
     * transcript's refName spelling
     */
    regions: GenomeRegion[];
    /**
     * the value its first feature gives each field an alignment mark reads,
     * such as `type`; absent where it gives none
     */
    fields?: Record<string, string>;
}
/**
 * A field's colors as the alignment dealt them on the query row, spelt as a
 * JBrowse display's `encoding.color`: each value in `scale.domain`, its fill
 * in `scale.range` and its legend name in `scale.names`
 */
export interface ConnectedColor {
    field: string;
    scale: {
        type: 'ordinal';
        domain: string[];
        range: string[];
        names: string[];
    };
    legend: {
        title: string;
    };
}
export interface ConnectedDomains {
    /** largest first by residues covered */
    features: ConnectedDomain[];
    /** `accession`'s color object, and one per field an alignment mark colors by */
    colors: {
        accession: ConnectedColor;
        [field: string]: ConnectedColor;
    };
}
export declare function annotationKind(featureType: string | undefined): DomainKind;
export interface DomainSource extends SeqPosModel {
    showDomains: boolean;
    querySeqName: string;
    annotationsByRow: Record<string, Annotation[]>;
    annotationTypes: Map<string, Annotation>;
    /** the features each alignment mark draws, whatever columns are shown */
    markFeatures: readonly (readonly Annotation[])[];
    /** each mark's fill per feature, in `markFeatures`' order */
    markStyles: readonly {
        colors: ReadonlyMap<Annotation, {
            fill: string;
        }>;
    }[];
    /** the alignment's marks, in drawing order */
    alignmentMarks: readonly Pick<AlignmentMark, 'filter' | 'encoding'>[];
    /** the color a mark naming none paints through */
    encoding?: FeatureEncodingSpec;
    /** the scale a mark's field color resolves to, shared with its legend */
    scaleOf: (channel: ColorChannel, table: 'features') => SharedScale;
}
/**
 * The genome regions under the query row's residues `positions`, 0-based
 * ungapped.
 */
export declare function residuesToGenomeRegions(model: SeqPosModel, positions: Iterable<number>): GenomeRegion[];
/**
 * The query row's domains as the alignment draws them, one per accession, so
 * a CDD site's scattered residues are one feature, in the fill of the first
 * one drawn. Empty while the domain overlay is off.
 */
export declare function connectedDomains(model: DomainSource): ConnectedDomains;
