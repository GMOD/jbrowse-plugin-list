export declare const OTHER_VERSION = 2;
/** the nearest of a transcript's ids to `id`, undefined when none names it */
export declare function idNearness(candidates: unknown[], id: string): number | undefined;
/** whether one of a transcript's ids names `id`, a version on either side optional */
export declare function transcriptIdMatches(candidates: unknown[], id: string): boolean;
/** The item one of whose ids is nearest to `id`: that very id, else one without
 * the version, else another version of it. */
export declare function findByTranscriptId<T>(items: readonly T[], idsOf: (item: T) => unknown[], id: string): T | undefined;
