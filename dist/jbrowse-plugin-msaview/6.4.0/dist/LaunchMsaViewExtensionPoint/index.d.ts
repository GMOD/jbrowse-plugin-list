import type { BlastParams, JBrowsePluginMsaViewStateModel } from '../MsaViewPanel/model';
import type { MsaViewPlacement } from '../utils/workspaces';
import type PluginManager from '@jbrowse/core/PluginManager';
import type { SnapshotIn } from '@jbrowse/mobx-state-tree';
import type { FacetSpec, MsaSpec } from 'react-msaview';
/**
 * The members a session spec's `MsaView` entry writes that the view's snapshot
 * does not hold, or holds in another type. Every other snapshot member passes
 * through as written. Each source has one spelling: `msa`, `tree`,
 * `blastParams` and `connectedTranscript`; the long forms below are read with
 * a notice, and two spellings of one source naming different values refuse
 * the launch.
 */
interface LaunchMembers {
    /**
     * The alignment: a url, which goes through the plugin's format sniffing, or
     * the alignment text itself when it spans more than one line
     */
    msa?: string;
    /** The tree: a url, or a newick string when it starts with "(" */
    tree?: string;
    /**
     * The row the spec is about: the query row, `relativeTo`, and the `row` of
     * every highlight, region and column track that names none
     */
    query?: string;
    /** A bgzip-indexed FASTA of many alignments, `msaName` naming the one to open */
    msaIndexedLocation?: {
        uri: string;
    };
    msaName?: string;
    /**
     * Labeled highlights in 1-based inclusive coordinates: `{row, start, end}`
     * for residues of that row, `{start, end}` for alignment columns, `{rows}`
     * for whole rows, or react-msaview's string and number short forms
     */
    highlights?: MsaSpec['highlights'];
    /** per-column tracks supplied as data, see react-msaview's docs/layers.md */
    columnTracks?: MsaSpec['columnTracks'];
    /**
     * Where the view opens, in `highlights` coordinates: `{row, start, end}`
     * zooms onto residues of that row, `{start, end}` onto alignment columns.
     * Applied once the alignment has loaded, then dropped from the session.
     */
    region?: MsaSpec['region'];
    /** bands of rows by a `rowData` field, or the field name alone */
    facet?: FacetSpec;
    /** a bare `{ uri }` is enough */
    gffFilehandle?: {
        uri: string;
    };
    /** a bare `{ uri }` is enough */
    treeMetadataFilehandle?: {
        uri: string;
    };
    /**
     * Where the view lands: `stack` (default), `splitRight` or `newTab`. The
     * default stays `stack`: it is what every link written before this key
     * existed does, and the only thing an embedded session can do. A spec
     * arranging more than two views uses the host's own `layout`, which wins.
     */
    placement?: MsaViewPlacement;
    /** @deprecated the long form of `msa`: write the url there */
    msaFileLocation?: {
        uri: string;
    };
    /** @deprecated the long form of `tree`: write the url there */
    treeFileLocation?: {
        uri: string;
    };
    /** @deprecated the spec's old name for `blastParams`: write that */
    searchParams?: BlastParams;
    /**
     * @deprecated visible column indices, read as alignment columns in
     * `highlights`: write those
     */
    highlightColumns?: number[];
    /**
     * @deprecated the long form of `connectedTranscript`, the transcript's exon
     * model: write the transcript id there
     */
    connectedFeature?: Record<string, unknown>;
}
/** what a session spec's `MsaView` entry may write */
export type MsaViewSessionSpec = LaunchMembers & Omit<SnapshotIn<JBrowsePluginMsaViewStateModel>, keyof LaunchMembers | 'type'>;
export default function LaunchMsaViewExtensionPointF(pluginManager: PluginManager): void;
export {};
