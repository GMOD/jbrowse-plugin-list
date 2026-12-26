import { isMsaView } from '../MsaViewPanel/isMsaView';
import { launchMsaView } from '../utils/launchMsaView';
import { transcriptIdMatches } from '../utils/transcriptId';
/**
 * The one value the spellings of a source give, refusing two that differ
 * rather than reading one in the other's place
 */
function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}
/** whether two JSON values hold the same members, in any key order */
function sameValue(a, b) {
    return Array.isArray(a) && Array.isArray(b)
        ? a.length === b.length && a.every((value, i) => sameValue(value, b[i]))
        : isRecord(a) && isRecord(b)
            ? Object.keys(a).length === Object.keys(b).length &&
                Object.keys(a).every(key => sameValue(a[key], b[key]))
            : a === b;
}
function oneValue(to, written) {
    const given = written.filter((entry) => !!entry[1]);
    const first = given[0]?.[1];
    if (given.some(([, value]) => !sameValue(value, first))) {
        throw new Error(`${given.map(([name]) => name).join(' and ')} name different sources: write ${to} alone`);
    }
    return first;
}
/** a notice on each long form a launch wrote, naming the spelling it is read as */
function longFormNotices(written, to) {
    return written.flatMap(([from, value]) => value === undefined || from === to
        ? []
        : [
            `${from} is the long form of ${to}, which the launch read: write ${to}`,
        ]);
}
/**
 * The launch in its one spelling per source, and a notice on each long form
 * it read. `connectedFeature`, the resolved transcript, stays as written,
 * since no id spells all of it.
 */
function oneSpelling({ msaFileLocation, treeFileLocation, searchParams, data, highlightColumns, ...args }) {
    const highlights = [
        ...(args.highlights ?? []),
        ...(highlightColumns ?? []).map(column => ({
            start: column + 1,
            end: column + 1,
            row: null,
        })),
    ];
    const { msa: dataMsa, tree: dataTree, ...dataRest } = data ?? {};
    const sources = {
        msa: [
            ['msa', args.msa],
            ['data.msa', dataMsa],
            ['msaFileLocation', msaFileLocation?.uri],
        ],
        tree: [
            ['tree', args.tree],
            ['data.tree', dataTree],
            ['treeFileLocation', treeFileLocation?.uri],
        ],
    };
    const blast = [
        ['blastParams', args.blastParams],
        ['searchParams', searchParams],
    ];
    const { connectedTranscript, connectedFeature, query, querySeqName } = args;
    if (connectedTranscript &&
        connectedFeature &&
        !transcriptIdMatches([
            connectedFeature.name,
            connectedFeature.id,
            connectedFeature.transcript_id,
            connectedFeature.uniqueId,
        ], connectedTranscript)) {
        throw new Error(`connectedTranscript ${connectedTranscript} and connectedFeature name different transcripts: write connectedTranscript alone`);
    }
    return {
        spec: {
            ...args,
            ...(Object.keys(dataRest).length > 0 ? { data: dataRest } : {}),
            ...(highlights.length > 0 ? { highlights } : {}),
            msa: oneValue('msa', sources.msa),
            tree: oneValue('tree', sources.tree),
            blastParams: oneValue('blastParams', blast),
        },
        notices: [
            ...Object.entries(sources).flatMap(([to, written]) => longFormNotices(written, to)),
            ...longFormNotices(blast, 'blastParams'),
            ...(query && querySeqName && query !== querySeqName
                ? [
                    `querySeqName ${querySeqName} is the row connected to the genome, and query ${query} the row relativeTo, the highlights, the region and the column tracks read`,
                ]
                : []),
            ...(highlightColumns?.length
                ? [
                    'highlightColumns names visible column indices, which the launch read as alignment columns in highlights: write highlights',
                ]
                : []),
            ...(connectedFeature && !connectedTranscript
                ? [
                    'connectedFeature is the long form of connectedTranscript, which a link can carry: write the transcript id there',
                ]
                : []),
        ],
    };
}
export default function LaunchMsaViewExtensionPointF(pluginManager) {
    pluginManager.addToExtensionPoint('LaunchView-MsaView', async (args) => {
        const { session, placement, msaIndexedLocation, msaName, ...written } = args;
        const { spec, notices } = oneSpelling(written);
        const { msa, blastParams, ...named } = spec;
        // a search names its query's row by these, and a FASTA name ends at the
        // first space
        const rowName = (name) => blastParams ? name?.trim().replaceAll(/\s+/g, '_') : name;
        const { querySeqName, ...rest } = {
            ...named,
            ...(named.query ? { query: rowName(named.query) } : {}),
            querySeqName: rowName(named.querySeqName),
        };
        // `orthologParams` and `blastParams` name no alignment at all: the view
        // builds one at launch, the dialog's Orthologs and BLAST tabs reached
        // declaratively
        if (!msa && !msaIndexedLocation && !rest.orthologParams && !blastParams) {
            throw new Error('No msa, msaIndexedLocation, orthologParams or blastParams provided when launching MSA view');
        }
        // a url and the indexed bgzip block resolve at launch, through `init`;
        // inline text and the tree are react-msaview snapshot members, which
        // expandSpec writes. An init whose every field is undefined still reads
        // as a launch in flight, so a launch needing none carries none.
        const msaUrl = msa && !msa.includes('\n') ? msa : undefined;
        const init = {
            msaUrl,
            msaIndexedLocation,
            msaName,
            querySeqName: querySeqName ?? rest.query,
        };
        const { expandSpec } = await import('react-msaview');
        const view = await launchMsaView(session, {
            ...expandSpec({ ...rest, ...(msaUrl ? {} : { msa }) }),
            placement,
            ...(blastParams ? { blastParams } : {}),
            ...(Object.values(init).some(v => v !== undefined) ? { init } : {}),
        });
        if (isMsaView(view)) {
            for (const notice of notices) {
                view.addWarning(notice);
            }
            const asked = named.querySeqName ?? named.query;
            if (init.querySeqName !== asked) {
                view.addWarning(`The query row is named ${init.querySeqName}, since a search's row names have no spaces: write that wherever the launch names ${asked}`);
            }
            for (const { from, to } of view.liftedSpellings) {
                view.addWarning(`${from} is react-msaview's earlier spelling of ${to}, which the view read: docs/launching.md lists the current parameters`);
            }
        }
        return args;
    });
}
