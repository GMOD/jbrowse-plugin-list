/**
 * Free text -> NCBI taxon id. A bare number is taken as the id itself; anything
 * else is searched against db=taxonomy, which resolves a scientific name
 * (`Danio rerio`), a common name (`zebrafish`) and a genus alike.
 *
 * This replaces a fixed list of species the dialog used to offer. The query
 * taxon has to match the assembly the user is browsing -- `resolveGeneId`
 * searches `SYMBOL[Gene Name] AND <taxid>[taxid]` -- so a list that stops at 23
 * species silently resolves the wrong organism's gene for anyone outside it.
 */
export declare function resolveTaxId(query: string, signal?: AbortSignal): Promise<number | undefined>;
/**
 * A JBrowse assembly name -> the taxon NCBI files its genes under.
 *
 * The dialog's query species used to open on `human` whoever was browsing, and
 * that is the same silent wrong answer the 23-species list gave: `resolveGeneId`
 * searches `SYMBOL[Gene Name] AND <taxid>[taxid]`, so a user right-clicking a
 * mouse gene got the HUMAN gene of that symbol, its orthologs, and mouse twice
 * — once as the query row and once as an ortholog, because the excluded taxon
 * was the wrong one. A symbol with no human counterpart failed outright.
 *
 * db=assembly is a text search over isolate names too, newest first: `mm39`
 * answers a Salmonella ahead of the mouse, and `dm6` a Klebsiella ahead of the
 * fly. So only a record that carries the name asked for counts, and an assembly
 * NCBI has none for resolves to nothing, where the caller keeps its own default.
 *
 * The taxon is the assembly's own where genes are filed under it, as dog's are
 * under Canis lupus familiaris and yeast's under S288C, and otherwise the
 * species', as for a Mus musculus castaneus assembly.
 */
export declare function resolveAssemblySpecies(assemblyName: string, signal?: AbortSignal): Promise<{
    taxId: number;
    speciesName: string;
} | undefined>;
