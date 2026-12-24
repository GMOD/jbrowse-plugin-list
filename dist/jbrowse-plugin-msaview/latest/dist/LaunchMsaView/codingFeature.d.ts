import type { Feature } from '@jbrowse/core/util';
export declare function isCDS(feature: Feature): boolean;
export declare function isCodingFeature(feature: Feature): boolean;
/**
 * The transcript of each protein the CDS rows directly under `feature` code
 * for: itself when they code for one, as an mRNA's or a bacterial gene's do.
 * NCBI hangs several proteins off one viral or bacterial gene, and a CDS it
 * lists cleavage products for arrives with its segments nested under it when
 * the ribosome slips between them, as in HIV's gag-pol. The same rule as
 * jbrowse-plugin-protein3d's codingFeature.ts.
 */
export declare function transcriptsUnder(feature: Feature): Feature[];
