import type { TviewPlanResult } from '../LaunchTView/TviewGetPlanRpc/TviewGetPlan';
import type { FetchRegion, TviewSource } from '../LaunchTView/fetchTviewPlan';
import type { TviewModifications } from '../LaunchTView/modifications';
import type { TviewInit } from './init';
import type { ModificationSummary } from './modifications';
import type { MenuItem } from '@jbrowse/core/ui';
import type { Instance } from '@jbrowse/mobx-state-tree';
import type { LinearGenomeViewModel } from '@jbrowse/plugin-linear-genome-view';
import type { Highlight, Residues, RowPanelSpec } from 'react-msaview';
export type { IKeyValueMap } from 'mobx';
type MaybeLGV = LinearGenomeViewModel | undefined;
export interface IRegion {
    refName: string;
    start: number;
    end: number;
}
export type { TviewInit } from './init';
/** the load the view last started, and the `init` it was started for */
export type LoadState = {
    key: string;
} & ({
    status: 'loading';
} | {
    status: 'loaded';
} | {
    status: 'failed';
    error: unknown;
});
/** what the panel shows in place of the alignment, or that it shows it */
export type TViewState = {
    kind: 'alignment';
} | {
    kind: 'loading';
    message: string;
} | {
    kind: 'notice';
    message: string;
} | {
    kind: 'error';
    error: unknown;
    retry: boolean;
};
/**
 * #stateModel TViewPlugin
 * extends
 * - MSAModel from https://github.com/GMOD/react-msaview
 */
export default function stateModelFactory(): import("@jbrowse/mobx-state-tree").IModelType<Omit<Omit<{
    id: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<string>, [undefined]>;
    displayName: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    minimized: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
}, "region" | "facet" | "features" | "type" | "tracks" | "selection" | "scrollZoom" | "highlights" | "id" | "rows" | "height" | "legend" | "residues" | "marks" | "data" | "encoding" | "colWidth" | "rowHeight" | "consensusInGaps" | "gapsAsLines" | "keepReferenceColumns" | "overview" | "treeAreaWidth" | "treeWidth" | "msaFormat" | "showColumnStats" | "allowedGappyness" | "branches" | "clades" | "cladesSeeded" | "collapsed" | "columnTracks" | "currentAlignment" | "embeddedMode" | "gffFilehandle" | "hiddenCategories" | "hideGaps" | "labels" | "msaFilehandle" | "nodes" | "relativeTo" | "residueMappings" | "rotated" | "rowCoordinates" | "rowPanels" | "scrollX" | "scrollY" | "showDomains" | "showOnly" | "snapshotInput" | "treeFilehandle" | "treeMetadataFilehandle" | "trimToSelection" | "turnedOffFeatures"> & Omit<Omit<Omit<{}, "overview" | "treeAreaWidth" | "treeWidth"> & {
    treeAreaWidth: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>;
    treeWidth: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>;
    overview: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Overview | undefined, import("react-msaview").Overview | undefined, import("react-msaview").Overview | undefined>;
}, "residues" | "msaFormat" | "showColumnStats"> & {
    residues: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IType<Residues, Residues, Residues>, [undefined]>;
    showColumnStats: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    msaFormat: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<import("react-msaview").MSAFormat>>;
}, "region" | "facet" | "features" | "type" | "tracks" | "selection" | "scrollZoom" | "highlights" | "id" | "rows" | "height" | "legend" | "marks" | "data" | "encoding" | "colWidth" | "rowHeight" | "consensusInGaps" | "gapsAsLines" | "keepReferenceColumns" | "allowedGappyness" | "branches" | "clades" | "cladesSeeded" | "collapsed" | "columnTracks" | "currentAlignment" | "embeddedMode" | "gffFilehandle" | "hiddenCategories" | "hideGaps" | "labels" | "msaFilehandle" | "nodes" | "relativeTo" | "residueMappings" | "rotated" | "rowCoordinates" | "rowPanels" | "scrollX" | "scrollY" | "showDomains" | "showOnly" | "snapshotInput" | "treeFilehandle" | "treeMetadataFilehandle" | "trimToSelection" | "turnedOffFeatures"> & {
    id: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<string>, [undefined]>;
    showDomains: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    legend: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Legend | undefined, import("react-msaview").Legend | undefined, import("react-msaview").Legend | undefined>;
    hideGaps: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    trimToSelection: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    allowedGappyness: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    type: import("@jbrowse/mobx-state-tree").ILiteralType<"MsaView">;
    embeddedMode: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    scrollZoom: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ITypeUnion<"both" | "horizontal" | "vertical" | false, "both" | "horizontal" | "vertical" | false, "both" | "horizontal" | "vertical" | false>, [undefined]>;
    height: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    rowHeight: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    scrollY: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    scrollX: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    colWidth: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    treeFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    msaFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    treeMetadataFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    gffFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    currentAlignment: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    collapsed: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISimpleType<string>>, [undefined]>;
    rotated: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISimpleType<string>>, [undefined]>;
    showOnly: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    cladesSeeded: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    tracks: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMapType<import("@jbrowse/mobx-state-tree").IModelType<{
        show: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>>, [undefined]>;
        height: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>, [undefined]>;
    }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    columnTracks: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").ColumnTrackSpec, import("react-msaview").ColumnTrackSpec, import("react-msaview").ColumnTrackSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    residueMappings: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").ResidueMapping, import("react-msaview").ResidueMapping, import("react-msaview").ResidueMapping>>, [undefined]>;
    rowCoordinates: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").RowCoordinates, import("react-msaview").RowCoordinates, import("react-msaview").RowCoordinates>>, [undefined]>;
    data: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IModelType<{
        tree: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        msa: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        treeMetadata: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        gff: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    }, {
        setTree(tree?: string): void;
        setMSA(msa?: string): void;
        setTreeMetadata(treeMetadata?: string): void;
        setGFF(gff?: string): void;
    }, import("@jbrowse/mobx-state-tree")._NotCustomized, {
        [k: string]: string | undefined;
    }>, [undefined]>;
    turnedOffFeatures: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMapType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>>, [undefined]>;
    relativeTo: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    consensusInGaps: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    keepReferenceColumns: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    gapsAsLines: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    highlights: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<Highlight, Highlight, Highlight>>, [undefined]>;
    features: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Feature, import("react-msaview").Feature, import("react-msaview").Feature>>, [undefined]>;
    selection: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").MsaSelection | undefined, import("react-msaview").MsaSelection | undefined, import("react-msaview").MsaSelection | undefined>;
    region: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Region | undefined, import("react-msaview").Region | undefined, import("react-msaview").Region | undefined>;
    clades: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Clade, import("react-msaview").Clade, import("react-msaview").Clade>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    labels: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Labels | undefined, import("react-msaview").Labels | undefined, import("react-msaview").Labels | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    branches: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Branches | undefined, import("react-msaview").Branches | undefined, import("react-msaview").Branches | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    nodes: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Nodes | undefined, import("react-msaview").Nodes | undefined, import("react-msaview").Nodes | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    encoding: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").FeatureEncodingSpec | undefined, import("react-msaview").FeatureEncodingSpec | undefined, import("react-msaview").FeatureEncodingSpec | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    hiddenCategories: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").HiddenCategory, import("react-msaview").HiddenCategory, import("react-msaview").HiddenCategory>>, [undefined]>;
    rowPanels: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    rows: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Rows | undefined, import("react-msaview").Rows | undefined, import("react-msaview").Rows | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    facet: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").RowFacet | undefined, import("react-msaview").RowFacet | undefined, import("react-msaview").RowFacet | undefined>;
    marks: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").AlignmentFeaturesSpec[] | undefined, import("react-msaview").AlignmentFeaturesSpec[] | undefined, import("react-msaview").AlignmentFeaturesSpec[] | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    snapshotInput: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").SnapshotInput | undefined, import("react-msaview").SnapshotInput | undefined, import("react-msaview").SnapshotInput | undefined>;
}, "type" | "connectedViewId" | "init" | "embeddedMode" | "zoomToBaseLevel" | "markGenomeView"> & {
    type: import("@jbrowse/mobx-state-tree").ILiteralType<"TView">;
    /**
     * #property
     * LGV this pileup was launched from; drives highlights and click-to-nav
     */
    connectedViewId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    /**
     * #property
     * what the view is: a locus, an assembly and the alignment files to
     * read it from. Everything else here is derived from it — see
     * `./init.ts` for why this one is kept rather than cleared
     */
    init: import("@jbrowse/mobx-state-tree").IType<TviewInit | undefined, TviewInit | undefined, TviewInit | undefined>;
    /**
     * #property
     */
    zoomToBaseLevel: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    /**
     * #property
     * draws react-msaview's short toolbar of icons; a session spec sets it
     * false for the labeled one
     */
    embeddedMode: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    /**
     * #property
     * whether the connected genome view marks the insertions and repeats
     * whose brackets are coloured
     */
    markGenomeView: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
}, {
    width: number;
    problems: readonly import("@jbrowse/core/util").ViewProblem[];
    bodyMounted: boolean;
} & {
    readonly rendersDisplays: boolean;
    readonly effectiveBodyMounted: boolean;
    menuItems(): MenuItem[];
    readonly ownTracks: import("@jbrowse/core/util").AbstractTrackModel[];
    readonly ownViews: import("@jbrowse/core/util").AbstractViewModel[];
} & {
    addProblem(problem: import("@jbrowse/core/util").ViewProblem): void;
    setDisplayName(name: string): void;
    setWidth(newWidth: number): void;
    setBodyMounted(flag: boolean): void;
    setMinimized(flag: boolean): void;
} & {
    queueOfDialogs: [import("@jbrowse/core/util").DialogComponentType, Record<string, unknown>][];
} & {
    readonly DialogComponent: import("@jbrowse/core/util").DialogComponentType | undefined;
    readonly DialogProps: Record<string, unknown> | undefined;
} & {
    removeActiveDialog(): void;
    queueDialog<T extends import("@jbrowse/core/util").DialogComponentType>(cb: (doneCallback: () => void) => [T, import("react").ComponentProps<T>]): void;
} & {
    readonly overviewShown: boolean;
    readonly overviewHeight: number;
} & {
    setTreeAreaWidth(n: number | undefined): void;
    setTreeWidth(n: number | undefined): void;
    setOverviewShown(show: boolean): void;
} & {
    readonly defaultCellsFilledBy: import("react-msaview").CellsFilledBy;
} & {
    setResidues(residues: Residues): void;
    setShowColumnStats(arg: boolean): void;
    setMSAFormat(arg?: import("react-msaview").MSAFormat): void;
} & {
    text: import("react-msaview").TextStyle | undefined;
    fontLoads: number;
    trackLabelsShown: boolean;
    headerHeight: number;
    heldTrimSpan: {
        start: number;
        end: number;
    } | undefined;
    availableHeight: number | undefined;
    settingsOpen: boolean;
    zoomHeld: {
        col: number;
        row: number;
    };
    hideHeader: boolean;
    importForm: boolean;
    status: {
        msg: string;
        onCancel?: () => void;
    } | undefined;
    highResScaleFactor: number;
    zoomSnapshot: import("react-msaview").ZoomSnapshot | undefined;
    loadingMSA: boolean;
    loadingTree: boolean;
    volatileWidth: number | undefined;
    resizeHandleWidth: number;
    blockSize: number;
    mouseRow: number | undefined;
    mouseCol: number | undefined;
    hoveredHighlight: string | undefined;
    mouseClickRow: number | undefined;
    mouseClickCol: number | undefined;
    hoveredTreeNode: {
        nodeId: string;
        descendantNames: string[];
    } | undefined;
    highlightedColumns: number[] | undefined;
    transientHighlights: Record<string, Highlight[]>;
    minimapHeight: number;
    marginLeft: number;
    error: unknown;
    loadWarnings: string[];
    dismissedWarnings: string[];
    resetCount: number;
    hostCarriesData: boolean;
    annotations: import("react-msaview").Annotation[];
} & {
    countFontLoad(): void;
    drawRelativeTo(id: string | undefined): void;
    setConsensusInGaps(arg: boolean): void;
    setKeepReferenceColumns(arg: boolean): void;
    setGapsAsLines(arg: boolean): void;
    setHideGaps(arg: boolean): void;
    setTrimToSelection(arg: boolean): void;
    setAllowedGappyness(arg: number): void;
    setLoadingMSA(arg: boolean): void;
    setLoadingTree(arg: boolean): void;
    setWidth(arg: number): void;
    setSettingsOpen(arg: boolean): void;
    setHighResScaleFactor(arg: number): void;
    setHeight(height: number): void;
    setAvailableHeight(height?: number): void;
    setError(error?: unknown): void;
    addWarning(warning: string): void;
    setHostCarriesData(arg: boolean): void;
    setMousePos(col?: number, row?: number): void;
    setHoveredHighlight(key?: string): void;
    setHighlightedColumns(columns?: number[]): void;
    setRegion(region?: import("react-msaview").Region): void;
    setHighlights(highlights: Highlight[]): void;
    setFeatures(features: import("react-msaview").Feature[]): void;
    setSelection(selection?: import("react-msaview").MsaSelection): void;
    clearSelection(): void;
    setHeldTrimSpan(span?: {
        start: number;
        end: number;
    }): void;
    setClades(clades: import("react-msaview").Clade[]): void;
    applyHighlight(owner: string, highlights: Highlight[]): void;
    clearHighlight(owner: string): void;
    setShowDomains(arg: boolean): void;
    setCellsFilledBy(by: import("react-msaview").CellsFilledBy): void;
    setResidueScale(scale: import("react-msaview").ResidueScale): void;
    setLegendShown(show: boolean): void;
    setMouseClickPos(col?: number, row?: number): void;
    setRowHeight(n: number): void;
    setColWidth(n: number): void;
    setCurrentAlignment(n: number): void;
    toggleCollapsed(node: string): void;
    toggleRotated(node: string): void;
    clearRotated(): void;
    clearNodeState(): void;
    setTreeRoot(root?: import("react-msaview").TreeRoot): void;
    setTreeOrder(order: import("react-msaview").TreeOrder): void;
    setRowSort(sort?: import("react-msaview").RowSort[]): void;
    setRows(rows?: import("react-msaview").Rows): void;
    setShowOnly(node?: string): void;
    setData(data: {
        msa?: string;
        tree?: string;
        treeMetadata?: string;
        gff?: string;
    }): void;
    setMSAFilehandle(msaFilehandle?: import("@jbrowse/core/util").FileLocation): void;
    setTreeFilehandle(treeFilehandle?: import("@jbrowse/core/util").FileLocation): void;
    setTreeMetadataFilehandle(treeMetadataFilehandle?: import("@jbrowse/core/util").FileLocation): void;
    setGFFFilehandle(gffFilehandle?: import("@jbrowse/core/util").FileLocation): void;
    setMSA(result: string): void;
    setTree(result: string): void;
    setTreeMetadata(result: string): void;
    setGFF(result?: string): void;
} & {
    readonly fontFamily: string | undefined;
    readonly fontFace: {
        family: string;
        loads: number;
    };
    textSize(role: import("react-msaview").TextRole, legacy: number): number;
    measureText(text: string, fontSize: number): number;
    readonly lettersShown: boolean;
    readonly legendShown: boolean;
    readonly labelsShown: boolean;
    readonly labelsAlign: import("react-msaview").LabelAlign;
    readonly branchesShown: boolean;
    readonly branchLengths: boolean;
    readonly rowAxis: import("react-msaview").Rows;
} & {
    readonly treeOrder: import("react-msaview").TreeOrder;
    readonly treeRoot: import("react-msaview").TreeRoot | undefined;
    readonly rowColor: import("react-msaview").PartColor | undefined;
    readonly nodesShown: boolean;
    readonly nodeLabelsShown: boolean;
    readonly drawnRowPanels: {
        panel: (import("react-msaview").RowBarSpec & import("@jbrowse/mobx-state-tree").IStateTreeNode<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>) | (import("react-msaview").RowFeaturesSpec & import("@jbrowse/mobx-state-tree").IStateTreeNode<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>) | (import("react-msaview").RowPointSpec & import("@jbrowse/mobx-state-tree").IStateTreeNode<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>) | (import("react-msaview").RowRectSpec & import("@jbrowse/mobx-state-tree").IStateTreeNode<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>) | (import("react-msaview").RowTextSpec & import("@jbrowse/mobx-state-tree").IStateTreeNode<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>);
        index: number;
    }[];
} & {
    readonly alignmentMarks: import("react-msaview").AlignmentMark[];
    readonly markProblems: import("react-msaview").MarkProblem[];
    readonly colorRecords: import("react-msaview").ColorRecord[];
    readonly activeHiddenCategories: import("react-msaview").HiddenValues;
    annotationHidden(annotation: import("react-msaview").Annotation): boolean;
    readonly hostRestoresData: boolean;
    readonly viewInitialized: boolean;
    readonly width: number;
} & {
    readonly resolvedResidues: {
        fill: {
            field: "feature" | "letter";
            scheme: string;
            letters: {
                [k: string]: string;
            } | undefined;
            dynamic: string | undefined;
        } | undefined;
        color: {
            field: "feature" | "letter";
            scheme: string;
            letters: {
                [k: string]: string;
            } | undefined;
            dynamic: string | undefined;
        } | undefined;
    };
    readonly residueTables: {
        fill: Record<string, string> | undefined;
        color: Record<string, string> | undefined;
    };
    readonly colorScheme: Record<string, string>;
    readonly residueChannel: import("react-msaview").ResidueChannelName;
    readonly header: Record<string, unknown> | {
        info: string;
        version: string | undefined;
    } | {
        General: Record<string, string[]>;
        Accessions: {
            [k: string]: string | undefined;
        };
        Dbxref: {
            [k: string]: string;
        };
    };
    readonly alignmentNames: string[];
    readonly noTree: boolean;
    readonly noDomains: boolean;
    readonly unshareableData: import("react-msaview").UnshareableData[];
    menuItems(): never[];
    readonly rowData: Record<string, Record<string, string> | undefined>;
    rowDataOf(name: string): Record<string, string> | undefined;
    readonly labelField: string;
    labelOf(name: string): string;
    readonly rowFields: string[];
    readonly MSA: import("react-msaview").MSAParserType | null;
    readonly allAnnotations: import("react-msaview").Annotation[];
    readonly actuallyShowDomains: boolean;
    readonly numColumns: number;
    readonly selectionFileSpan: {
        start: number;
        end: number;
    } | undefined;
    readonly trimSpan: {
        start: number;
        end: number;
    } | undefined;
    readonly inputTree: import("react-msaview").NodeWithIds;
    readonly tree: import("react-msaview").NodeWithIds;
    readonly unreadRowFilters: {
        index: number;
        problem: string;
    }[];
    readonly filteredTree: import("react-msaview").NodeWithIds | undefined;
    readonly arrangedTree: import("react-msaview").NodeWithIds;
    readonly treeLeadRows: string[];
    readonly facetClades: import("react-msaview").Clade[];
    readonly facetBandsNotClades: string[];
    readonly arrangedHierarchy: import("react-msaview").HierarchyNode<import("react-msaview").NodeWithIds>;
    readonly rowNames: string[];
    readonly rowNamesSet: Map<string, number>;
    readonly resolvedClades: import("react-msaview").ResolvedClade[];
    readonly cladeGutterWidth: number;
    readonly treeDrawn: boolean;
    readonly treeTips: {
        names: string[];
        depth: number;
    };
    readonly hiddenTipIds: string[];
    readonly treeHierarchy: import("react-msaview").HierarchyNode<import("react-msaview").NodeWithIds>;
    readonly tipLabelIndex: import("react-msaview").LabelIndex;
    readonly maxTipLabelWidth: number;
    readonly labelColumnWidth: number;
    readonly shownTrackNames: string[];
    readonly trackLabelWidth: number;
    readonly fittedTreeAreaWidth: number;
    readonly effectiveHeight: number;
    readonly effectiveTreeAreaWidth: number;
    readonly effectiveTreeWidth: number;
    readonly showTreeText: boolean;
    readonly mouseOverRowName: string | undefined;
    readonly hoveredInsertion: {
        rowName: string;
        col: number;
        letters: string;
    } | undefined;
    readonly root: import("react-msaview").HierarchyNode<import("react-msaview").NodeWithIds>;
    readonly treeNewick: string;
    readonly treeOverviewHeight: number;
    readonly treeOverviewLayout: {
        root: import("react-msaview").LaidOutNode<import("react-msaview").NodeWithIds>;
        numTips: number;
        maxDepthToLeaf: number;
        showBranchLen: boolean;
    } | undefined;
    readonly treeOverviewClades: import("react-msaview").ResolvedClade[];
    readonly treeOverviewFocusRows: [number, number] | undefined;
    treeOverviewHit(y: number): {
        id: string;
        rows: [number, number];
    } | undefined;
    readonly rowPanelWidths: number[];
    readonly rowPanelsWidth: number;
    readonly rowPanelsHeaderHeight: number;
    readonly msaAreaWidth: number;
    readonly treeAreaWidthMinusMargin: number;
    readonly gappyColumns: number[];
    readonly blanks: number[];
    readonly insertionPositions: Map<string, {
        pos: number;
        letters: string;
    }[]>;
    readonly rowSequences: [string, string][];
    readonly numRows: number;
    seqPosIndex(rowName: string): Int32Array | undefined;
    rowSequence(name: string): string | undefined;
    readonly rowMap: Map<string, string>;
    readonly columns: Map<string, string>;
    readonly columns2d: string[];
    readonly fontSize: number;
    readonly fileColumnCounts: import("react-msaview").ColumnCounts;
    readonly colStats: import("react-msaview").ColumnCounts;
    readonly sequenceType: "dna" | "rna" | "amino";
    readonly colConsensus: {
        letter: string;
        color: string | undefined;
    }[];
    readonly gapConsensus: string[] | undefined;
    readonly colClustalX: Record<string, string>[];
    readonly colSimilarity: Record<string, string>[];
    readonly conservation: number[];
    readonly alphabetMaxBits: number;
    readonly propertyConservation: number[];
    readonly treeLayout: {
        root: import("react-msaview").LaidOutNode<import("react-msaview").NodeWithIds>;
        leaves: import("react-msaview").LaidOutNode<import("react-msaview").NodeWithIds>[];
        rootToTipLength: number;
    };
    readonly hierarchy: import("react-msaview").HierarchyNode;
    readonly totalHeight: number;
    readonly leaves: import("react-msaview").HierarchyNode[];
    readonly rootToTipLength: number;
    readonly pxPerBranchLength: number;
    readonly maxDepthToLeaf: number;
    readonly allBranchesLength0: boolean;
    readonly branchLengthsEffective: boolean;
} & {
    readonly totalWidth: number;
} & {
    readonly showMsaLetters: boolean;
} & {
    readonly columnTrackContent: Map<string, {
        values?: number[];
        raw?: (number | undefined)[];
        data?: string;
        arcs?: import("react-msaview").Arc[];
        spans?: import("react-msaview").ColumnSpan[];
    }>;
    trackHeight(kind: import("react-msaview").TrackKind, id: string, given?: number): number;
    columnTrackModel(track: import("react-msaview").ColumnTrackSpec): import("react-msaview").BasicTrack;
    readonly columnTrackModels: import("react-msaview").BasicTrack[];
} & {
    readonly secondaryStructureConsensus: string | undefined;
    readonly secondaryStructureArcs: import("react-msaview").Arc[] | undefined;
    readonly adapterTrackModels: import("react-msaview").BasicTrack[];
    readonly basePairTrackModels: import("react-msaview").BasicTrack[];
    readonly computedTrackModels: import("react-msaview").BasicTrack[];
    readonly referenceTrackModels: import("react-msaview").BasicTrack[];
    fillHighlightLabel(label: string, row?: string, start?: number): string;
    readonly resolvedHighlights: import("react-msaview").ResolvedHighlight[];
    readonly allTracks: import("react-msaview").BasicTrack[];
    readonly highlightTrackModels: import("react-msaview").BasicTrack[];
    readonly shownTracks: import("react-msaview").BasicTrack[];
    readonly showHorizontalScrollbar: boolean;
    visibleColToRowLetter(rowName: string, visibleCol: number): string | undefined;
    visibleColToSeqPos(rowName: string, visibleCol: number): number | undefined;
    visibleColToSeqPosOneBased(rowName: string, visibleCol: number): number | undefined;
    globalColToVisibleCol(globalCol: number): number | undefined;
    visibleColToGlobalCol(visibleCol: number): number;
    seqPosToGlobalCol(rowName: string, seqPos: number): number | undefined;
    seqEndToGlobalCol(rowName: string, seqPos: number): number | undefined;
    seqPosToVisibleCol(rowName: string, seqPos: number): number | undefined;
    visibleSpan({ row, start: rawStart, end: rawEnd }: import("react-msaview").Region): {
        startCol: number;
        endCol: number;
    } | undefined;
    readonly rowCoordinatesByRow: Map<string, import("react-msaview").RowCoordinates>;
    rowPositionLabel(rowName: string, residue: number): string;
    residueAtPosition(rowName: string, position: number): number;
    readonly coordinateRuler: {
        ticks: import("react-msaview").RulerTick[];
        labelWidth: number;
    } | undefined;
    readonly residueMappingProblems: import("react-msaview").ResidueMappingProblem[];
    readonly usableResidueMappings: import("react-msaview").ResidueMapping[];
    readonly mappedStructures: {
        row: string;
        structure: import("react-msaview").MappedStructure;
    }[];
    structureResidue(rowName: string, seqPos: number, structureId?: string): import("react-msaview").StructureResidue | undefined;
    rowResidue(structureId: string, position: number, asymId?: string): import("react-msaview").RowResidue | undefined;
} & {
    readonly treeScaleBar: {
        step: number;
        px: number;
        label: string;
    } | undefined;
    readonly topBandHeight: number;
    readonly msaAreaHeight: number;
    readonly totalTrackAreaHeight: number;
    readonly annotationTypes: Map<string, import("react-msaview").Annotation>;
    readonly defaultOffAccessions: Set<string>;
    featureOff(accession: string): boolean;
    readonly typeFilteredAnnotations: import("react-msaview").Annotation[];
    readonly filteredAnnotations: import("react-msaview").Annotation[];
    readonly markFeatures: import("react-msaview").Annotation[][];
    readonly requestedCellsFilledBy: import("react-msaview").CellsFilledBy;
    readonly cellsFilledBy: import("react-msaview").CellsFilledBy;
    readonly annotationsByRow: Record<string, import("react-msaview").Annotation[]>;
} & {
    readonly showVerticalScrollbar: boolean;
} & {
    readonly dataInitialized: boolean;
    readonly blocksX: number[];
    readonly blocksY: number[];
} & {
    readonly verticalScrollbarWidth: 0 | 20;
    readonly msaCanvasWidth: number;
    readonly maxScrollX: number;
    readonly blocks2d: (readonly [number, number])[];
    readonly wheelZooming: boolean;
    readonly isLoading: boolean;
    readonly liftedSpellings: import("react-msaview").LiftedSpelling[];
    readonly unreadSnapshotKeys: string[];
    readonly unknownTrackWarnings: string[];
    readonly marksOverPiles: {
        over: import("react-msaview").AlignmentMark;
        piled: import("react-msaview").AlignmentMark;
        rows: number;
    }[];
    readonly hiddenMarkWarnings: string[];
    readonly unmatchedAnnotationWarnings: string[];
    readonly dataWarnings: string[];
    readonly rowsWarnings: string[];
    readonly warnings: string[];
    readonly maxScrollY: number;
    readonly wheelZoomAxis: import("react-msaview").ScrollZoomAxis;
} & {
    setLettersShown(show: boolean): void;
    clearWarnings(): void;
    setScrollZoom(arg: import("react-msaview").ScrollZoom): void;
    setHoveredTreeNode(nodeId?: string): void;
    calculateNeighborJoiningTreeFromMSA(): void;
    rerootAt(nodeId: string): void;
    showHiddenRows(): void;
    seedCladeOps(): void;
    replaceTree(newick: string): void;
    resetZoom(): void;
    zoomAtCenter(scaleFactor: number, axis?: import("react-msaview").ScrollZoomAxis): void;
    zoomIn(): void;
    zoomOut(): void;
    zoomToPos(scaleFactor: number, offsetX: number, offsetY: number, axis?: import("react-msaview").ScrollZoomAxis): void;
    wheelZoomToPos(scaleFactor: number, offsetX: number, offsetY: number): void;
    endWheelZoom(): void;
    doScrollY(deltaY: number): void;
    setScrollY(n: number): void;
    setAnnotations(annotations: import("react-msaview").Annotation[]): void;
    applyGFFText(gffText: string): void;
    doScrollX(deltaX: number): void;
    setScrollX(n: number): void;
    setColumnTracks(tracks: import("react-msaview").ColumnTrackSpec[]): void;
    setRowData(rowData: import("react-msaview").RowDataInput): void;
    setLabels(labels?: import("react-msaview").Labels): void;
    setBranches(branches?: import("react-msaview").Branches): void;
    setBranchesShown(show: boolean): void;
    setBranchLengths(lengths: boolean): void;
    setLabelsShown(show: boolean): void;
    setLabelsAlign(align: import("react-msaview").LabelAlign): void;
    setNodes(nodes?: import("react-msaview").Nodes): void;
    setNodesShown(show: boolean): void;
    setNodeLabelsShown(show: boolean): void;
    setEncoding(encoding?: import("react-msaview").FeatureEncodingSpec): void;
    setRowPanels(panels: RowPanelSpec[]): void;
    setFacet(facet?: import("react-msaview").FacetSpec): void;
    setMarks(marks?: import("react-msaview").AlignmentMarkSpec[]): void;
    setResidueMappings(mappings: import("react-msaview").ResidueMapping[]): void;
    setRowCoordinates(records: import("react-msaview").RowCoordinates[]): void;
    toggleTrack(id: string): void;
    setTracksShown(ids: string[], shown: boolean): void;
    setStatus(status?: {
        msg: string;
        onCancel?: () => void;
    }): void;
} & {
    cellAt(visibleCol: number, rowIndex?: number): import("react-msaview").Cell;
    readonly hoveredCell: import("react-msaview").Cell | undefined;
    readonly clickedCell: import("react-msaview").Cell | undefined;
    readonly viewport: import("react-msaview").Viewport | undefined;
    readonly segmentDomainTypes: import("react-msaview").Annotation[];
    readonly domainLegendItems: import("react-msaview").LegendItem[];
    domainLegendItemsPassing(filters: (import("react-msaview").FeatureFilter[] | undefined)[]): import("react-msaview").LegendItem[];
    readonly markDomainLegendItems: import("react-msaview").LegendItem[];
    readonly categoricalDomainTypes: import("react-msaview").Annotation[];
    readonly fillPalette: {
        [x: string]: string;
    };
    readonly featureColorScale: import("react-msaview").ResolvedPartColor | undefined;
    readonly featureColors: Map<import("react-msaview").Annotation, {
        fill: string;
        stroke: string;
    }>;
    readonly featureLabels: Map<import("react-msaview").Annotation, string> | undefined;
    readonly segmentLabels: Map<string, string>;
    readonly visibleDomainTypes: import("react-msaview").Annotation[];
    readonly legends: import("react-msaview").LegendSection[];
    readonly categoryFields: Map<string, string[]>;
    readonly scaleProblems: import("react-msaview").RecordScaleProblem[];
    readonly scaleProblemNotes: Map<string, string>;
    readonly colorRecordProblems: {
        record: string;
        key: string;
        problems: import("react-msaview").ScaleProblem[];
    }[];
    readonly domainUnderline: boolean;
    readonly domainBands: Map<string, import("react-msaview").DomainBand[]>;
    readonly domainBandsByStart: Map<string, import("react-msaview").DomainBand[]>;
    readonly markedBands: Map<string, import("react-msaview").DomainBand[]>;
    readonly piledBands: Map<string, import("react-msaview").DomainBand[]>;
    readonly markBands: Map<string, import("react-msaview").DomainBand[]>[];
    readonly markBandsByStart: Map<string, import("react-msaview").DomainBand[]>[];
    readonly markStyles: {
        colors: Map<import("react-msaview").Annotation, {
            fill: string;
            stroke: string;
        }>;
        labels: Map<import("react-msaview").Annotation, string> | undefined;
    }[];
    readonly resolvedMarks: import("react-msaview").ResolvedMark[];
    readonly mouseOverDomains: import("react-msaview").Annotation[];
    readonly mouseOverHighlights: import("react-msaview").ResolvedHighlight[];
    readonly referenceRowIndex: number | undefined;
    readonly hoveredRowIndices: number[];
    readonly highlightedColumnRuns: {
        start: number;
        end: number;
    }[];
    readonly resolvedSelection: import("react-msaview").ResolvedSelection | undefined;
    readonly selectionSize: {
        columns: number;
        rows: number;
    } | undefined;
    readonly selectionFasta: string;
    columnStatsAt(col: number): import("react-msaview").ColumnStats | undefined;
    getRowData(name: string): {
        data: {
            name?: string;
            accession?: string;
            dbxref?: string;
        } | undefined;
        rowData: Record<string, string> | undefined;
    };
    partColorScale(color: import("react-msaview").PartColor | undefined, table: import("react-msaview").ScaleTable): import("react-msaview").ResolvedPartColor | undefined;
    readonly labelColorScale: import("react-msaview").ResolvedPartColor | undefined;
    readonly rowColorScale: import("react-msaview").ResolvedPartColor | undefined;
    readonly branchColorScale: import("react-msaview").ResolvedPartColor | undefined;
    readonly nodeColorScale: import("react-msaview").ResolvedPartColor | undefined;
    readonly resolvedScales: Map<string, import("react-msaview").SharedScale>;
    readonly rowTableKeys: Set<string>;
    readonly rowIndependentScales: Map<string, import("react-msaview").SharedScale>;
    scaleOf(channel: import("react-msaview").ColorChannel, table: import("react-msaview").ScaleTable): import("react-msaview").SharedScale;
    readonly rowPanelScales: ({
        field: string;
        legend: import("react-msaview").LegendItem[];
        header: string;
        mark: "rect";
        axis?: import("react-msaview").PanelAxis | undefined;
        colors: Map<string, string>;
        legendKey?: string | undefined;
        legendTitle?: string | undefined;
        legendNote?: string | undefined;
    } | {
        field?: string | undefined;
        legend: import("react-msaview").LegendItem[];
        header: string;
        mark: "features";
        axis?: import("react-msaview").PanelAxis | undefined;
        labels?: Map<import("react-msaview").Annotation, string> | undefined;
        colors: Map<import("react-msaview").Annotation, {
            fill: string;
            stroke: string;
        }>;
        legendKey?: string | undefined;
        legendTitle?: string | undefined;
        legendNote?: string | undefined;
        coordinates: import("react-msaview").FeatureCoordinates;
    } | (Omit<import("react-msaview").ResolvedValuePanel, "width" | "id" | "axis" | "offsetX"> & {
        valueScale: import("react-msaview").ValueScale;
    }) | {
        field: string;
        legend: import("react-msaview").LegendItem[];
        header: string;
        mark: "text";
        axis?: import("react-msaview").PanelAxis | undefined;
        colors: Map<string, string>;
        legendKey?: string | undefined;
        legendTitle?: string | undefined;
        legendNote?: string | undefined;
        colorField?: string | undefined;
        hiddenRows: Set<string>;
        texts: Map<string, string>;
        widestText: number;
    })[];
    readonly featureTrackScales: Map<string, {
        readonly colors: Map<import("react-msaview").Annotation, {
            fill: string;
            stroke: string;
        }>;
        readonly labels: Map<import("react-msaview").Annotation, string> | undefined;
        readonly scale: import("react-msaview").SharedScale | undefined;
    }>;
    readonly columnTrackColors: Map<string, {
        readonly scale: import("react-msaview").SharedScale | undefined;
        readonly colorOf: (value: string | undefined) => string | undefined;
        readonly isHidden: (value: string | undefined) => boolean;
        readonly identity: boolean;
        readonly columns: (string | undefined)[] | undefined;
        readonly hiddenColumns: boolean[] | undefined;
        readonly letters: {
            [k: string]: string;
        } | undefined;
    }>;
    readonly resolvedRowPanels: import("react-msaview").ResolvedRowPanel[];
    readonly featureAlignShifts: Map<string, Map<string, number>>;
} & {
    readonly labelColors: Map<string, string> | undefined;
    readonly rowColors: (string | undefined)[] | undefined;
    readonly branchColors: Map<string, string> | undefined;
    fieldBranchColors(encoding: import("react-msaview").ResolvedPartColor, order: import("react-msaview").NodeWithIds[]): Map<string, string>;
    readonly nodeColors: Map<string, string> | undefined;
} & {
    setText(text?: import("react-msaview").TextStyle): void;
    setTrackLabelsShown(arg: boolean): void;
    setHeaderHeight(arg: number): void;
    setHideHeader(arg: boolean): void;
    setEmbeddedMode(arg: boolean): void;
    setImportForm(arg: boolean): void;
    treeOverviewClick(y: number): void;
    setTrackHeight(id: string, height: number): void;
    reset(): void;
    exportSVG(opts: import("react-msaview").ExportSvgOptions): Promise<void>;
    exportNewick(): void;
    setFilter(accession: string, shown: boolean): void;
    setHiddenCategories(hidden: import("react-msaview").HiddenCategory[]): void;
    toggleLegendItem(hides: import("react-msaview").LegendHides, value: string): void;
    fit(): void;
    fitVertically(maxRowHeight?: number): void;
    zoomToRegion(region: import("react-msaview").Region): void;
    revealRegion(region: import("react-msaview").Region): void;
    zoomToSelection(): void;
    selectBlock(anchor: {
        col: number;
        row?: number;
    }, head: {
        col: number;
        row?: number;
    }): void;
    fitHorizontally(maxColWidth?: number): void;
    afterCreate(): void;
} & {
    /**
     * #volatile
     * the reference region the loaded alignment spans
     */
    loadedRegion: IRegion | undefined;
    loadedLandmarks: TviewPlanResult["landmarks"];
    /**
     * #volatile
     * the base modification calls the last load placed, when its reads had any
     */
    loadedModifications: ModificationSummary | undefined;
    /**
     * #volatile
     * the gap threshold the last load chose, which the next load replaces
     * unless the reader has changed it since
     */
    autoGappyness: number | undefined;
    /**
     * #volatile
     * the column width the last load fitted, replaced the same way
     */
    autoColWidth: number | undefined;
} & {
    /**
     * #getter
     */
    readonly connectedView: MaybeLGV;
    /**
     * #getter
     * the region `init.loc` names, once the assembly can parse it
     */
    readonly initRegion: import("./init").RegionCheck | undefined;
    /**
     * #getter
     * the alignment files `init.tracks` names, once every one resolves. The
     * configs are read rather than the track models, so a tview outlives the
     * tracks it was launched from being closed.
     */
    readonly initSources: TviewSource[] | undefined;
    /**
     * #getter
     * what a load is keyed on: two inits that say the same thing are one
     */
    readonly initKey: string | undefined;
    /**
     * #getter
     * overrides base: a view with an `init` rebuilds what its snapshot drops
     */
    readonly hostRestoresData: boolean;
} & {
    /**
     * #method
     * the reference base a visible column is read against: the reference
     * row's residue there, or the next one where the reference has a gap
     */
    colToGenomeRegion(col: number): IRegion | undefined;
} & {
    /**
     * #getter
     * regions the connected LGV highlights: the hovered column plus the
     * sticky clicked column
     */
    readonly connectedHighlights: IRegion[];
} & {
    loadState: LoadState | undefined;
} & {
    /**
     * #getter
     * the load state of the current `init`, not of one it replaced
     */
    readonly currentLoad: LoadState | undefined;
} & {
    /**
     * #getter
     * why `init` cannot be loaded yet, or undefined once it can
     */
    readonly initBlocker: TViewState | undefined;
} & {
    /**
     * #getter
     */
    readonly viewState: TViewState;
} & {
    /**
     * #action
     */
    setLoadState(arg?: LoadState): void;
    /**
     * #action
     */
    setInit(arg?: TviewInit): void;
    /**
     * #action
     * forget a failed load, so the view tries its `init` again
     */
    retryLoad(): void;
    /**
     * #action
     * draws a load's base modification calls as annotations, which are
     * volatile: as many as the cap allows would bloat the session snapshot
     */
    setModifications(modifications?: TviewModifications): void;
    /**
     * #action
     * shows a built alignment: its rows, how they are grouped, ordered and
     * marked, and numbered in the genome's coordinates. The brackets are
     * transient, since every load rebuilds them, and a session saved by 3.0.0
     * carries its own copies of them, which are dropped here
     */
    setAlignment(result: TviewPlanResult): void;
    /**
     * #action
     */
    setZoomToBaseLevel(arg: boolean): void;
    /**
     * #action
     */
    setMarkGenomeView(arg: boolean): void;
    /**
     * #action
     */
    navToColumn(col: number): void;
} & {
    /**
     * #action
     * builds the alignment `init` describes, from whatever `init`
     * describes it over. The one way an alignment ever gets here. A result
     * for an `init` that is no longer current, or for a view that has been
     * closed, is dropped.
     */
    load(key: string, region: FetchRegion, sources: TviewSource[]): Promise<void>;
    beforeDestroy(): void;
} & {
    afterCreate(): void;
} & {
    /**
     * #action
     */
    setMouseClickPos(col?: number, row?: number): void;
} & {
    /**
     * #method
     * overrides base
     */
    menuItems(): MenuItem[];
}, import("@jbrowse/mobx-state-tree")._NotCustomized, Omit<import("@jbrowse/mobx-state-tree").ModelSnapshotType<Omit<Omit<{
    id: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<string>, [undefined]>;
    displayName: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    minimized: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
}, "region" | "facet" | "features" | "type" | "tracks" | "selection" | "scrollZoom" | "highlights" | "id" | "rows" | "height" | "legend" | "residues" | "marks" | "data" | "encoding" | "colWidth" | "rowHeight" | "consensusInGaps" | "gapsAsLines" | "keepReferenceColumns" | "overview" | "treeAreaWidth" | "treeWidth" | "msaFormat" | "showColumnStats" | "allowedGappyness" | "branches" | "clades" | "cladesSeeded" | "collapsed" | "columnTracks" | "currentAlignment" | "embeddedMode" | "gffFilehandle" | "hiddenCategories" | "hideGaps" | "labels" | "msaFilehandle" | "nodes" | "relativeTo" | "residueMappings" | "rotated" | "rowCoordinates" | "rowPanels" | "scrollX" | "scrollY" | "showDomains" | "showOnly" | "snapshotInput" | "treeFilehandle" | "treeMetadataFilehandle" | "trimToSelection" | "turnedOffFeatures"> & Omit<Omit<Omit<{}, "overview" | "treeAreaWidth" | "treeWidth"> & {
    treeAreaWidth: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>;
    treeWidth: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>;
    overview: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Overview | undefined, import("react-msaview").Overview | undefined, import("react-msaview").Overview | undefined>;
}, "residues" | "msaFormat" | "showColumnStats"> & {
    residues: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IType<Residues, Residues, Residues>, [undefined]>;
    showColumnStats: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    msaFormat: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<import("react-msaview").MSAFormat>>;
}, "region" | "facet" | "features" | "type" | "tracks" | "selection" | "scrollZoom" | "highlights" | "id" | "rows" | "height" | "legend" | "marks" | "data" | "encoding" | "colWidth" | "rowHeight" | "consensusInGaps" | "gapsAsLines" | "keepReferenceColumns" | "allowedGappyness" | "branches" | "clades" | "cladesSeeded" | "collapsed" | "columnTracks" | "currentAlignment" | "embeddedMode" | "gffFilehandle" | "hiddenCategories" | "hideGaps" | "labels" | "msaFilehandle" | "nodes" | "relativeTo" | "residueMappings" | "rotated" | "rowCoordinates" | "rowPanels" | "scrollX" | "scrollY" | "showDomains" | "showOnly" | "snapshotInput" | "treeFilehandle" | "treeMetadataFilehandle" | "trimToSelection" | "turnedOffFeatures"> & {
    id: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<string>, [undefined]>;
    showDomains: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    legend: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Legend | undefined, import("react-msaview").Legend | undefined, import("react-msaview").Legend | undefined>;
    hideGaps: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    trimToSelection: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    allowedGappyness: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    type: import("@jbrowse/mobx-state-tree").ILiteralType<"MsaView">;
    embeddedMode: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    scrollZoom: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ITypeUnion<"both" | "horizontal" | "vertical" | false, "both" | "horizontal" | "vertical" | false, "both" | "horizontal" | "vertical" | false>, [undefined]>;
    height: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    rowHeight: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    scrollY: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    scrollX: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    colWidth: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    treeFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    msaFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    treeMetadataFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    gffFilehandle: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").ITypeUnion<import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    }, import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelInstanceTypeProps<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"UriLocation">;
        uri: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        baseUri: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").IModelType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    }>>, import("@jbrowse/core/util/types/mst").LegacyFileLocation | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "LocalPathLocation";
        localPath: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "BlobLocation";
        name: string;
        blobId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "FileHandleLocation";
        name: string;
        handleId: string;
    }> | import("@jbrowse/mobx-state-tree").ModelCreationType<{
        locationType: "UriLocation";
        uri: string;
        baseUri: string | undefined;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelCreationType<{
            internetAccountType: string;
            authInfo: any;
        }> | undefined;
    }>, import("@jbrowse/mobx-state-tree")._NotCustomized>>;
    currentAlignment: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<number>, [undefined]>;
    collapsed: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISimpleType<string>>, [undefined]>;
    rotated: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISimpleType<string>>, [undefined]>;
    showOnly: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    cladesSeeded: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    tracks: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMapType<import("@jbrowse/mobx-state-tree").IModelType<{
        show: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>>, [undefined]>;
        height: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>, [undefined]>;
    }, {}, import("@jbrowse/mobx-state-tree")._NotCustomized, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    columnTracks: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").ColumnTrackSpec, import("react-msaview").ColumnTrackSpec, import("react-msaview").ColumnTrackSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    residueMappings: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").ResidueMapping, import("react-msaview").ResidueMapping, import("react-msaview").ResidueMapping>>, [undefined]>;
    rowCoordinates: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").RowCoordinates, import("react-msaview").RowCoordinates, import("react-msaview").RowCoordinates>>, [undefined]>;
    data: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IModelType<{
        tree: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        msa: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        treeMetadata: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
        gff: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    }, {
        setTree(tree?: string): void;
        setMSA(msa?: string): void;
        setTreeMetadata(treeMetadata?: string): void;
        setGFF(gff?: string): void;
    }, import("@jbrowse/mobx-state-tree")._NotCustomized, {
        [k: string]: string | undefined;
    }>, [undefined]>;
    turnedOffFeatures: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMapType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>>, [undefined]>;
    relativeTo: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    consensusInGaps: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    keepReferenceColumns: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    gapsAsLines: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    highlights: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<Highlight, Highlight, Highlight>>, [undefined]>;
    features: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Feature, import("react-msaview").Feature, import("react-msaview").Feature>>, [undefined]>;
    selection: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").MsaSelection | undefined, import("react-msaview").MsaSelection | undefined, import("react-msaview").MsaSelection | undefined>;
    region: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Region | undefined, import("react-msaview").Region | undefined, import("react-msaview").Region | undefined>;
    clades: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Clade, import("react-msaview").Clade, import("react-msaview").Clade>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    labels: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Labels | undefined, import("react-msaview").Labels | undefined, import("react-msaview").Labels | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    branches: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Branches | undefined, import("react-msaview").Branches | undefined, import("react-msaview").Branches | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    nodes: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Nodes | undefined, import("react-msaview").Nodes | undefined, import("react-msaview").Nodes | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    encoding: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").FeatureEncodingSpec | undefined, import("react-msaview").FeatureEncodingSpec | undefined, import("react-msaview").FeatureEncodingSpec | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    hiddenCategories: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").HiddenCategory, import("react-msaview").HiddenCategory, import("react-msaview").HiddenCategory>>, [undefined]>;
    rowPanels: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IArrayType<import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<RowPanelSpec, RowPanelSpec, RowPanelSpec>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>>, [undefined]>;
    rows: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").Rows | undefined, import("react-msaview").Rows | undefined, import("react-msaview").Rows | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    facet: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").RowFacet | undefined, import("react-msaview").RowFacet | undefined, import("react-msaview").RowFacet | undefined>;
    marks: import("@jbrowse/mobx-state-tree").ISnapshotProcessor<import("@jbrowse/mobx-state-tree").IType<import("react-msaview").AlignmentFeaturesSpec[] | undefined, import("react-msaview").AlignmentFeaturesSpec[] | undefined, import("react-msaview").AlignmentFeaturesSpec[] | undefined>, unknown, import("@jbrowse/mobx-state-tree")._NotCustomized>;
    snapshotInput: import("@jbrowse/mobx-state-tree").IType<import("react-msaview").SnapshotInput | undefined, import("react-msaview").SnapshotInput | undefined, import("react-msaview").SnapshotInput | undefined>;
}, "type" | "connectedViewId" | "init" | "embeddedMode" | "zoomToBaseLevel" | "markGenomeView"> & {
    type: import("@jbrowse/mobx-state-tree").ILiteralType<"TView">;
    /**
     * #property
     * LGV this pileup was launched from; drives highlights and click-to-nav
     */
    connectedViewId: import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<string>>;
    /**
     * #property
     * what the view is: a locus, an assembly and the alignment files to
     * read it from. Everything else here is derived from it — see
     * `./init.ts` for why this one is kept rather than cleared
     */
    init: import("@jbrowse/mobx-state-tree").IType<TviewInit | undefined, TviewInit | undefined, TviewInit | undefined>;
    /**
     * #property
     */
    zoomToBaseLevel: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    /**
     * #property
     * draws react-msaview's short toolbar of icons; a session spec sets it
     * false for the labeled one
     */
    embeddedMode: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
    /**
     * #property
     * whether the connected genome view marks the insertions and repeats
     * whose brackets are coloured
     */
    markGenomeView: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>, [undefined]>;
}>, "region" | "facet" | "features" | "type" | "tracks" | "selection" | "scrollZoom" | "highlights" | "id" | "rows" | "height" | "legend" | "residues" | "marks" | "data" | "encoding" | "colWidth" | "rowHeight" | "consensusInGaps" | "gapsAsLines" | "keepReferenceColumns" | "overview" | "treeAreaWidth" | "treeWidth" | "msaFormat" | "showColumnStats" | "allowedGappyness" | "branches" | "clades" | "cladesSeeded" | "collapsed" | "columnTracks" | "currentAlignment" | "embeddedMode" | "gffFilehandle" | "hiddenCategories" | "hideGaps" | "labels" | "msaFilehandle" | "nodes" | "relativeTo" | "residueMappings" | "rotated" | "rowCoordinates" | "rowPanels" | "scrollX" | "scrollY" | "showDomains" | "showOnly" | "snapshotInput" | "treeFilehandle" | "treeMetadataFilehandle" | "trimToSelection" | "turnedOffFeatures"> & ({
    residues: Residues;
    showColumnStats: boolean;
    msaFormat: import("react-msaview").MSAFormat | undefined;
    treeAreaWidth: number | undefined;
    treeWidth: number | undefined;
    overview: import("react-msaview").Overview | undefined;
    columnTracks: import("react-msaview").ColumnTrackSpec[];
    id: string;
    showDomains: boolean;
    legend: import("react-msaview").Legend | undefined;
    hideGaps: boolean;
    trimToSelection: boolean;
    allowedGappyness: number;
    type: "MsaView";
    embeddedMode: boolean;
    scrollZoom: "both" | "horizontal" | "vertical" | false;
    height: number;
    rowHeight: number;
    scrollY: number;
    scrollX: number;
    colWidth: number;
    treeFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    msaFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    treeMetadataFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    gffFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    currentAlignment: number;
    collapsed: string[];
    rotated: string[];
    showOnly: string | undefined;
    cladesSeeded: boolean;
    tracks: import("mobx").IKeyValueMap<import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        show: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>>, [undefined]>;
        height: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>, [undefined]>;
    }>>;
    residueMappings: import("react-msaview").ResidueMapping[];
    rowCoordinates: import("react-msaview").RowCoordinates[];
    turnedOffFeatures: import("mobx").IKeyValueMap<boolean>;
    relativeTo: string | undefined;
    consensusInGaps: boolean;
    keepReferenceColumns: boolean;
    gapsAsLines: boolean;
    highlights: Highlight[];
    features: import("react-msaview").Feature[];
    selection: import("react-msaview").MsaSelection | undefined;
    region: import("react-msaview").Region | undefined;
    clades: import("react-msaview").Clade[];
    labels: import("react-msaview").Labels | undefined;
    branches: import("react-msaview").Branches | undefined;
    nodes: import("react-msaview").Nodes | undefined;
    encoding: import("react-msaview").FeatureEncodingSpec | undefined;
    hiddenCategories: import("react-msaview").HiddenCategory[];
    rowPanels: RowPanelSpec[];
    rows: import("react-msaview").Rows | undefined;
    facet: import("react-msaview").RowFacet | undefined;
    marks: import("react-msaview").AlignmentFeaturesSpec[] | undefined;
    data: {
        tree?: string | undefined;
        msa?: string | undefined;
        treeMetadata?: string | undefined;
        gff?: string | undefined;
    };
} | {
    residues: Residues;
    showColumnStats: boolean;
    msaFormat: import("react-msaview").MSAFormat | undefined;
    treeAreaWidth: number | undefined;
    treeWidth: number | undefined;
    overview: import("react-msaview").Overview | undefined;
    columnTracks?: undefined;
    id: string;
    showDomains: boolean;
    legend: import("react-msaview").Legend | undefined;
    hideGaps: boolean;
    trimToSelection: boolean;
    allowedGappyness: number;
    type: "MsaView";
    embeddedMode: boolean;
    scrollZoom: "both" | "horizontal" | "vertical" | false;
    height: number;
    rowHeight: number;
    scrollY: number;
    scrollX: number;
    colWidth: number;
    treeFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    msaFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    treeMetadataFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    gffFilehandle: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"LocalPathLocation">;
        localPath: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"BlobLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        blobId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        locationType: import("@jbrowse/mobx-state-tree").ILiteralType<"FileHandleLocation">;
        name: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
        handleId: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
    }> | {
        locationType: "UriLocation";
        uri: string;
        internetAccountId: string | undefined;
        internetAccountPreAuthorization: import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
            internetAccountType: import("@jbrowse/mobx-state-tree").ISimpleType<string>;
            authInfo: import("@jbrowse/mobx-state-tree").IType<any, any, any>;
        }> | undefined;
    } | undefined;
    currentAlignment: number;
    collapsed: string[];
    rotated: string[];
    showOnly: string | undefined;
    cladesSeeded: boolean;
    tracks: import("mobx").IKeyValueMap<import("@jbrowse/mobx-state-tree").ModelSnapshotType<{
        show: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<boolean>>, [undefined]>;
        height: import("@jbrowse/mobx-state-tree").IOptionalIType<import("@jbrowse/mobx-state-tree").IMaybe<import("@jbrowse/mobx-state-tree").ISimpleType<number>>, [undefined]>;
    }>>;
    residueMappings: import("react-msaview").ResidueMapping[];
    rowCoordinates: import("react-msaview").RowCoordinates[];
    turnedOffFeatures: import("mobx").IKeyValueMap<boolean>;
    relativeTo: string | undefined;
    consensusInGaps: boolean;
    keepReferenceColumns: boolean;
    gapsAsLines: boolean;
    highlights: Highlight[];
    features: import("react-msaview").Feature[];
    selection: import("react-msaview").MsaSelection | undefined;
    region: import("react-msaview").Region | undefined;
    clades: import("react-msaview").Clade[];
    labels: import("react-msaview").Labels | undefined;
    branches: import("react-msaview").Branches | undefined;
    nodes: import("react-msaview").Nodes | undefined;
    encoding: import("react-msaview").FeatureEncodingSpec | undefined;
    hiddenCategories: import("react-msaview").HiddenCategory[];
    rowPanels: RowPanelSpec[];
    rows: import("react-msaview").Rows | undefined;
    facet: import("react-msaview").RowFacet | undefined;
    marks: import("react-msaview").AlignmentFeaturesSpec[] | undefined;
    data: {
        tree?: string | undefined;
        msa?: string | undefined;
        treeMetadata?: string | undefined;
        gff?: string | undefined;
    };
})>;
export type JBrowsePluginTViewStateModel = ReturnType<typeof stateModelFactory>;
export type JBrowsePluginTViewModel = Instance<JBrowsePluginTViewStateModel>;
