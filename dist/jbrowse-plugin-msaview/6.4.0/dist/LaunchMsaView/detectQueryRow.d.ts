/**
 * Which row of a pasted alignment is the gene the user launched from.
 *
 * The MsaView needs that row name to tie alignment columns back to genome
 * coordinates, and until now the user typed it. Nothing validates a typo: the
 * view opens, renders, and simply never navigates or highlights, which reads as
 * a broken feature rather than a wrong field. Meanwhile the plugin already
 * knows the protein sequence it sent to BLAST, so it can find the row by
 * sequence instead of asking.
 *
 * NCBI and EBI both rename the query on the way through -- COBALT emits
 * `Query_1`, EBI's aligners carry the accession -- so the name is no help. The
 * residues are, and they survive every rename.
 */
type MatchQuality = 'exact' | 'partial' | 'similar';
export interface QueryRowMatch {
    name: string;
    quality: MatchQuality;
    /** identity over the compared region, 0-1 */
    identity: number;
    /**
     * Transcript residues before the row's first residue, so transcript position
     * = row position + offset. BLAST reports the aligned region, so a row is
     * often the query with its termini trimmed, and mapping its first residue to
     * the transcript's first residue would put every navigation off by the
     * trimmed amount. Negative when the row is the longer of the two.
     *
     * For a `similar` match, the shift that lines the most of the two up, which
     * is right up to the first insertion or deletion between them.
     */
    offset: number;
}
interface MsaQueryRow {
    /** every row name, in file order, for the picker to offer */
    names: string[];
    /** the row whose residues are the query's, if one of them is */
    match?: QueryRowMatch;
    /** how one row, picked by name, matches the query, if it does */
    matchOf: (name: string) => QueryRowMatch | undefined;
}
/**
 * The picker's whole answer for a pasted alignment: its row names, and which of
 * them is the query.
 *
 * One function rather than two because there is one parse. Both answers were
 * wanted on every keystroke in the paste box, and asking separately parsed a
 * few-hundred-row alignment twice per character.
 */
export declare function findQueryRow(msaText: string, proteinSequence: string, preferredName?: string): MsaQueryRow;
export {};
