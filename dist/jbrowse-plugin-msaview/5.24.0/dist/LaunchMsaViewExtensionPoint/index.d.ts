import type { BlastParams, OrthologParams } from '../MsaViewPanel/model';
import type { MsaViewPlacement } from '../utils/workspaces';
import type PluginManager from '@jbrowse/core/PluginManager';
import type { AbstractSessionModel } from '@jbrowse/core/util';
import type { Branches, Clade, ColumnTrackShorthand, FacetSpec, FeatureEncodingSpec, HighlightShorthand, Labels, Nodes, Overview, RegionShorthand, ResidueMapping, Residues, RowPanelSpec, Rows } from 'react-msaview';
interface LaunchMsaViewArgs {
    session: AbstractSessionModel;
    /**
     * Shorthand, see react-msaview's docs/layers.md: `msa` and `tree` take a
     * url or the text itself, and `query` names the row the spec is about, the
     * `querySeqName` and the `row` of every highlight, region and column track
     * that names none
     */
    msa?: string;
    tree?: string;
    query?: string;
    data?: {
        msa: string;
        tree?: string;
    };
    msaFileLocation?: {
        uri: string;
    };
    msaIndexedLocation?: {
        uri: string;
    };
    msaName?: string;
    treeFileLocation?: {
        uri: string;
    };
    connectedViewId?: string;
    connectedFeature?: Record<string, unknown>;
    /**
     * The short form of `connectedFeature`: a transcript id looked up in the
     * connected genome view's open tracks at launch, and translated to become
     * the query row of a `searchParams` or `orthologParams` launch that names
     * no `proteinSequence` of its own.
     */
    connectedTranscript?: string;
    /**
     * Add the query row's domains to the connected genome view as a track, once
     * they have loaded
     */
    domainsOnGenome?: boolean;
    displayName?: string;
    residues?: Residues;
    colWidth?: number;
    rowHeight?: number;
    treeAreaWidth?: number;
    treeWidth?: number;
    nodes?: Nodes;
    labels?: Labels;
    branches?: Branches;
    overview?: Overview;
    querySeqName?: string;
    /**
     * Transcript residues before the query row's first residue, for a row that
     * carries only part of the protein -- what BLAST reports when it trims the
     * query to the aligned region. Genome navigation is off by this much without
     * it.
     */
    querySeqOffset?: number;
    highlightColumns?: number[];
    /**
     * Labeled highlights in 1-based inclusive coordinates: `{row, start, end}`
     * for residues of that row, `{start, end}` for alignment columns, `{rows}`
     * for whole rows. Prefer this over `highlightColumns`: a residue range stays
     * put when `allowedGappyness` changes the visible columns.
     */
    highlights?: HighlightShorthand[];
    /** per-column tracks supplied as data, see react-msaview's docs/layers.md */
    columnTracks?: ColumnTrackShorthand[];
    /**
     * Where the view opens, in `highlights` coordinates: `{row, start, end}`
     * zooms onto residues of that row, `{start, end}` onto alignment columns.
     * Applied once the alignment has loaded, then dropped from the session.
     */
    region?: RegionShorthand;
    /**
     * Passed through untouched as react-msaview snapshot properties; see its
     * docs/layers.md. A bare `{ uri }` is enough for the two filehandles.
     */
    clades?: Clade[];
    encoding?: FeatureEncodingSpec;
    rows?: Rows;
    facet?: FacetSpec;
    rowPanels?: RowPanelSpec[];
    relativeTo?: string;
    residueMappings?: ResidueMapping[];
    tracks?: Record<string, {
        show?: boolean;
        height?: number;
    }>;
    turnedOffFeatures?: Record<string, boolean>;
    gffFilehandle?: {
        uri: string;
    };
    treeMetadataFilehandle?: {
        uri: string;
    };
    /**
     * Build the alignment from NCBI orthologs at launch time instead of naming a
     * file: `{ taxId, geneCandidates }` is enough, and `taxa` and
     * `proteinSequence` both default (see OrthologParams). This is the launch
     * dialog's Orthologs tab, reachable from a session spec — so a link can say
     * "NLRP1 across species" and the view builds it.
     */
    orthologParams?: OrthologParams;
    /**
     * Search for the alignment at launch: the dialog's BLAST tab reached
     * declaratively. `{ searchProgram: 'phmmer', blastDatabase: 'rp15',
     * accession: 'P04637' }` is a whole request. The query comes from
     * `proteinSequence`, else fetched for `accession`, else translated from the
     * view's `connectedTranscript`. Stored on the model as `blastParams`, the
     * name the dialog has always used.
     */
    searchParams?: BlastParams;
    /**
     * Hide any column gappier than this percentage, 100 being "hide nothing".
     * A native react-msaview property, named here because it is the one setting
     * that decides WHICH columns a freshly launched view opens on: proteins that
     * differ in length put one row's private N-terminal extension at column 0,
     * and everything else is gap there. Anything else react-msaview takes as a
     * snapshot property passes through the same way.
     */
    allowedGappyness?: number;
    /**
     * Where the view lands: `stack` (default), `splitRight` or `newTab`. The
     * declarative half of the launch — a link states the arrangement it wants
     * instead of the reader dragging the view into place.
     *
     * The default is `stack` and has to stay `stack`: it is what every link
     * written before this key existed already does, and the only thing an
     * embedded session can do. The launch DIALOG defaults to `splitRight`
     * instead (see `DEFAULT_LAUNCH_PLACEMENT`), because a launch from a gene
     * feature is a connected pair and reads as a split.
     *
     * A spec that arranges more than these two views should use the host's own
     * `layout` key instead, which states the whole tree and is applied after
     * every view in the spec has launched. Both may be given; `layout` wins,
     * being the later and more specific statement.
     */
    placement?: MsaViewPlacement;
}
/** what a session spec's `MsaView` entry may write */
export type MsaViewSessionSpec = Omit<LaunchMsaViewArgs, 'session'>;
export default function LaunchMsaViewExtensionPointF(pluginManager: PluginManager): void;
export {};
