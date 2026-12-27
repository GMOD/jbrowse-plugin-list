import { ConfigurationSchema } from '@jbrowse/core/configuration'

import { GRAPH_SUFFIX } from '../locationName.ts'
import { WALK_BUDGETS } from '../slotDefaults.ts'
import {
  besideShorthand,
  fileLocationSlot,
  readsLocations,
  tabixIndexSchema,
  tbiBeside,
  walksLocations,
} from '../tabixSlots.ts'

import type { Instance } from '@jbrowse/mobx-state-tree'

/**
 * #config GfaTabixAdapter
 * #trackType GraphTrack
 * #fileFormat graph | Indexed GFA | Built by `gfa-to-tabix`; serves segments as features and extracts local subgraphs
 * a tabix-indexed BED of a graph's segments and links, `<prefix>.graph.bed.gz`,
 * written by [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) from an rGFA
 * or from a plain GFA with paths, or the older pair of a segments and a links
 * file that gfa-to-tabix 5 and earlier could write. Both of its layouts are read: `anchored`,
 * where one query per file returns the graph under a region, and `contig`,
 * where the adapter follows links onto other contigs.
 *
 * The `uri` shorthand takes the prefix gfa-to-tabix was given and resolves
 * `<uri>.graph.bed.gz` and its `.tbi` index. With `format: 1` it resolves the
 * older pair instead, `<uri>.segs.bed.gz`, `<uri>.links.bed.gz` and their
 * indexes. `coarse`
 * takes the same shorthand and `format` for a second index at one node per bubble, built by
 * `gfa-to-tabix fold`, plus either the zoom past which a graph view following
 * a linear view cuts it (`aboveBpPerPx`) or the size it was folded at
 * (`foldBelowBp`), from which the plugin derives that zoom.
 *
 * `walksUri` takes the prefix of a walk file in place of `uri`, and resolves
 * `<walksUri>.walks.gz` and its directory `<walksUri>.walks.gz.idx`.
 * `gfa-to-tabix --walks -o <prefix>` writes one per reference sample, so a
 * track names one as `<prefix>.<sample>`. The adapter reads walk format 8,
 * which gfa-to-tabix writes from 5.0, through @gmod/gfa-tabix. Such a
 * graph's cut carries
 * the haplotypes' walks, and `defaultHaplotypes` names the ones it is cut for
 * until the user picks others. Where the assemblies are scaffolds, give
 * `gfa-to-tabix` (6.8.0 or later) their runs of N with `--gaps`: a walk then
 * stops at a gap in its assembly, where the reference across it would be drawn
 * as skipped.
 *
 * #example
 * ```js
 * {
 *   type: 'GfaTabixAdapter',
 *   uri: 'https://example.com/hprc.rgfa',
 *   coarse: { uri: 'https://example.com/hprc.fold10000', foldBelowBp: 10000 },
 * }
 * ```
 *
 * #example
 * ```js
 * {
 *   type: 'GfaTabixAdapter',
 *   walksUri: 'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38',
 *   assemblyNameToPanSN: { hg38: 'GRCh38' },
 *   defaultHaplotypes: ['HG002', 'HG00733', 'HG02257', 'NA19240'],
 * }
 * ```
 */

function prefixLocations(snap: Record<string, unknown>) {
  const { uri, baseUri, csi, format } = snap
  if (typeof uri !== 'string') {
    return snap
  }
  return besideShorthand(
    snap,
    format === 1
      ? {
          segmentsLocation: { uri: `${uri}.segs.bed.gz`, baseUri },
          segmentsIndex: tbiBeside(`${uri}.segs.bed.gz`, baseUri, csi),
          linksLocation: { uri: `${uri}.links.bed.gz`, baseUri },
          linksIndex: tbiBeside(`${uri}.links.bed.gz`, baseUri, csi),
        }
      : {
          graphLocation: { uri: `${uri}${GRAPH_SUFFIX}`, baseUri },
          graphIndex: tbiBeside(`${uri}${GRAPH_SUFFIX}`, baseUri, csi),
        },
  )
}

function normalizeSnapshot(snap: Record<string, unknown>) {
  const { coarse, baseUri, csi, format } = snap
  return readsLocations(
    walksLocations(
      prefixLocations(
        typeof coarse === 'object' && coarse !== null
          ? {
              ...snap,
              coarse: prefixLocations({ baseUri, csi, format, ...coarse }),
            }
          : snap,
      ),
    ),
  )
}

const GfaTabixCoarseTier = ConfigurationSchema('GfaTabixCoarseTier', {
  /**
   * #slot
   * The adapter's `uri` shorthand for this pair: the prefix `gfa-to-tabix
   * fold` was given, from which the locations below resolve.
   */
  uri: { type: 'maybeString' },
  /**
   * #slot
   * The adapter's `format` for this tier: `1` resolves the older
   * `<uri>.segs.bed.gz` and `<uri>.links.bed.gz` pair in place of
   * `<uri>.graph.bed.gz`.
   */
  format: { type: 'maybeNumber' },
  /**
   * #slot
   * The linear view's bp per px past which a graph following it cuts this
   * pair. Unset, with `foldBelowBp` unset too, means the track has no coarse
   * tier. There is no default,
   * because the zoom a fine cut stays drawable to depends on the graph's
   * density: a minigraph graph averages ~7 kb per segment, a base-level pggb
   * graph ~17 bp.
   */
  aboveBpPerPx: { type: 'maybeNumber' },
  /**
   * #slot
   * The size, in bp, this pair was folded at (`gfa-to-tabix fold --below`).
   * When `aboveBpPerPx` is unset, the handover is `foldBelowBp / 10`, the zoom
   * at which the fine cut folds the same variants away.
   */
  foldBelowBp: { type: 'maybeNumber' },
  /**
   * #slot
   */
  segmentsLocation: fileLocationSlot('/path/to/graph.tier.segs.bed.gz'),
  /**
   * #slot
   */
  segmentsIndex: tabixIndexSchema(
    'GfaCoarseSegmentsIndex',
    '/path/to/graph.tier.segs.bed.gz.tbi',
  ),
  /**
   * #slot
   */
  linksLocation: fileLocationSlot('/path/to/graph.tier.links.bed.gz'),
  /**
   * #slot
   */
  linksIndex: tabixIndexSchema(
    'GfaCoarseLinksIndex',
    '/path/to/graph.tier.links.bed.gz.tbi',
  ),
  /**
   * #slot
   * format 2's one file in place of the pair; see the adapter's `graphLocation`
   */
  graphLocation: fileLocationSlot(''),
  /**
   * #slot
   */
  graphIndex: tabixIndexSchema('GfaCoarseGraphIndex'),
})

function gfaTabixAdapterSchema(name: string) {
  return ConfigurationSchema(
    name,
    {
      /**
       * #slot
       * one row per segment: `stableName start end segmentId rank`, as emitted by
       * `gfatools gfa2bed -m`
       */
      segmentsLocation: fileLocationSlot('/path/to/graph.segs.bed.gz'),
      /**
       * #slot
       */
      segmentsIndex: tabixIndexSchema(
        'GfaSegmentsIndex',
        '/path/to/graph.segs.bed.gz.tbi',
      ),
      /**
       * #slot
       * one row per link per endpoint, each carrying both endpoints in full so a
       * neighbour on another stable sequence needs no segment-id lookup
       */
      linksLocation: fileLocationSlot('/path/to/graph.links.bed.gz'),
      /**
       * #slot
       */
      linksIndex: tabixIndexSchema(
        'GfaLinksIndex',
        '/path/to/graph.links.bed.gz.tbi',
      ),
      /**
       * #slot
       * gfa-to-tabix's format 2, `<prefix>.graph.bed.gz`: segments and links in
       * one file, read in place of `segmentsLocation` and `linksLocation`.
       * Unset means the graph is the pair.
       */
      graphLocation: fileLocationSlot(''),
      /**
       * #slot
       */
      graphIndex: tabixIndexSchema('GfaGraphIndex'),
      /**
       * #slot
       * a `gfa-to-tabix --walks` file in walk format 8: per tile of a
       * reference, the reference's path, the ways haplotypes leave it and each
       * haplotype's piece, and every departure from the reference. Unset means
       * the graph has no walks.
       */
      walksLocation: fileLocationSlot(''),
      /**
       * #slot
       * the walk file's directory, `<prefix>.<sample>.walks.gz.idx`. Unset
       * reads it beside the walk file.
       */
      walksIndex: fileLocationSlot(''),
      /**
       * #slot
       * the events file `gfa-to-tabix events` writes beside the walk file,
       * `<prefix>.<sample>.walks.gz.events.gz`: per reference sequence, which
       * haplotypes step it, tile by tile, and each place a haplotype leaves
       * it and rejoins it by 1,000 bp or more, or on the other strand. A cut
       * of the `coarse` tier draws its large changes from it, which the tier
       * folded away when it was built. Unset means the track has none, and no
       * file beside the walk file is looked for.
       */
      eventsLocation: fileLocationSlot(''),
      /**
       * #slot
       * the events file's directory, `<events file>.idx`. Unset reads it
       * beside the events file.
       */
      eventsIndex: fileLocationSlot(''),
      /**
       * #slot
       * the [list of moved
       * copies](https://github.com/GMOD/gfa-to-tabix/blob/main/docs/moved-copies.md)
       * made for the walk file, `<prefix>.<sample>.moved-copies.v1.bed.gz`. It
       * names the haplotypes that have near by, turned round or further on, a
       * stretch of the reference that the graph has them skip, and the label of a
       * skip then counts them. Where the list can't be read, or does not fit the
       * walk file, the labels do without it and the console says why. Unset means
       * the track has no list, and none beside the walk file is looked for.
       */
      movedCopiesLocation: fileLocationSlot(''),
      /**
       * #slot
       * the most haplotype steps a cut keeps; a window whose walks hold more
       * shows a zoom-in notice instead, as does one whose rows hold eight times
       * as many. Counts only the haplotypes the cut is for, so fewer haplotypes
       * draw a wider window. Walk rows draw runs rather than steps, as does a
       * graph folded to threads, which reads the walks as runs, and both are
       * bounded by `walkByteBudget` alone.
       */
      walkStepBudget: {
        type: 'integer',
        defaultValue: WALK_BUDGETS.stepBudget,
      },
      /**
       * #slot
       * the most compressed bytes a cut of a walk-indexed graph fetches from its
       * walk file, which its directory gives before any row is read; a window
       * over it shows a zoom-in notice instead. The budget covers every
       * haplotype, since a tile's rows are filed for all of them.
       */
      walkByteBudget: {
        type: 'integer',
        defaultValue: WALK_BUDGETS.byteBudget,
      },
      /**
       * #slot
       * the haplotypes a walk-indexed graph is cut for until the user picks
       * others in the track's Haplotypes menu or Graph settings, as PanSN prefixes
       * (`HG002#1`, or `HG002` for both of its haplotypes). Empty means every
       * haplotype, or the lanes the track's `assemblyNames` lists after its
       * reference.
       */
      defaultHaplotypes: {
        type: 'stringArray',
        defaultValue: [],
      },
      /**
       * #slot
       * Reads aligned to the graph as GAF, which the tube map layouts draw
       * under the haplotypes, so only on a graph with walks or paths. Its step
       * names have to be the cut's segment names: a walk file's numeric node
       * ids, or an rGFA's `s1`, `s2`, … (`minigraph --vc`). Empty means no
       * reads.
       */
      readsLocation: fileLocationSlot(''),
      /**
       * #slot
       * The `tabix -p gaf` index of a bgzipped `readsLocation`, which fetches
       * the reads over each window's node ids, so it serves numeric ids, as a
       * walk file's are; over an rGFA's `s1`, `s2` the GAF is read whole, as
       * it is when this is empty, plain or gzipped, up to 50 MB.
       */
      readsIndex: tabixIndexSchema('GfaTabixReadsIndex'),
      /**
       * #slot
       * A tab-separated table of per-sample metadata, which the graph view's
       * walk rows group by ("Group by..."). Its header row names the columns
       * (`population`, `superpopulation`, ...), and its first column is the
       * walk's sample (`HG00097`) or haplotype (`HG00097#1`). Empty means no
       * grouping. A `color` column (`#rgb` or `#rrggbb`) colours that
       * haplotype's lifted walk in the graph display.
       */
      samplesTsvLocation: fileLocationSlot(''),
      /**
       * #slot
       * A JSON file naming each haplotype's RepeatMasker alignments, `{
       * "source": "HPRC release 2 RepeatMasker", "haplotypes": { "HG01109#1": {
       * "assembly": "GCA_018504645.2", "repeats": "<url>.rmsk.bed.gz", "index":
       * "<url>.rmsk.bed.gz.csi" } } }`, as `scripts/build-assembly-repeats.ts`
       * writes it: a bgzipped BED4 per haplotype, one row per alignment named
       * `family#class`, on the contigs as the walk file names them. With
       * "Repeat names" on, a collapsed site is named by the family covering
       * more than half of one haplotype's own sequence there; a haplotype the
       * file lacks is not named.
       */
      assemblyRepeatsLocation: fileLocationSlot(''),
      /**
       * #slot
       * Maps a JBrowse assembly name to its PanSN sample prefix in the graph, for
       * when they differ. Defaults to identity: the assembly name is assumed to be
       * the PanSN sample name, and a graph whose stable names are bare (minigraph
       * writes `chr1`) needs nothing here at all.
       *
       * Minigraph-Cactus writes PanSN stable names, so HPRC's release-2 graph
       * calls the reference `GRCh38#0#chr1` and an `hg38` assembly needs
       * `{ hg38: 'GRCh38' }`. The prefix is what disambiguates: that same graph
       * also contains `CHM13#0#chr1`, so matching on the contig alone would
       * silently resolve to the wrong sample.
       */
      assemblyNameToPanSN: {
        type: 'frozen',
        defaultValue: {},
      },
      /**
       * #slot
       * The same graph at one node per bubble, which a graph view following a
       * linear view cuts once that view is zoomed out past `aboveBpPerPx`, and
       * which no bp cap applies to. `{ uri, aboveBpPerPx }` or `{ uri,
       * foldBelowBp }`, where `uri` is a prefix as the adapter's own is;
       * `aboveBpPerPx` wins when both are given.
       */
      coarse: GfaTabixCoarseTier,
    },
    {
      explicitlyTyped: true,

      /**
       * #preProcessSnapshot
       *
       * preprocessor to allow the minimal config
       * ```json
       * { "type": "GfaTabixAdapter", "uri": "graph.rgfa" }
       * ```
       * or, for the GRCh38 set of a graph built by `gfa-to-tabix --walks -o
       * chr22`,
       * ```json
       * { "type": "GfaTabixAdapter", "walksUri": "chr22.GRCh38" }
       * ```
       * and `reads` names a GAF as `readsLocation`, over any `readsLocation`
       * given, with a `.gz` one's `.tbi` beside it as `readsIndex`; on an
       * rGFA, name a plain `.gaf`, which is read whole:
       * ```json
       * { "type": "GfaTabixAdapter", "walksUri": "chr22.GRCh38", "reads": "reads.gaf.gz" }
       * ```
       * `movedCopies` names the list of moved copies in the same way, as
       * `movedCopiesLocation`
       */
      preProcessSnapshot: normalizeSnapshot,
    },
  )
}

const GfaTabixAdapter = gfaTabixAdapterSchema('GfaTabixAdapter')

export const RgfaTabixAdapter = gfaTabixAdapterSchema('RgfaTabixAdapter')

export type GfaTabixAdapterConfig = Instance<typeof GfaTabixAdapter>

export default GfaTabixAdapter
