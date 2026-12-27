import { ConfigurationSchema } from '@jbrowse/core/configuration'
import { types } from '@jbrowse/mobx-state-tree'

import { DEFAULT_LANE_RIBBONS, LANE_RIBBONS_VALUES } from '../laneRibbons.ts'
import { WALK_BUDGETS } from '../slotDefaults.ts'
import { fileLocationSlot, walksLocations } from '../tabixSlots.ts'

import type { Instance } from '@jbrowse/mobx-state-tree'

/**
 * #config GfaWalksSyntenyAdapter
 * #trackType GraphTrack
 * #fileFormat synteny | Walk-indexed graph | Built by `gfa-to-tabix --walks`; haplotype lanes and local subgraphs from a walk file
 * Serves a pangenome graph whose haplotype walks
 * [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) `--walks` filed under
 * tiles of a reference, as haplotype-versus-reference alignments, the shape
 * `MultiWaySyntenyDisplay` draws as one lane per haplotype, and as the graph
 * display's cut. A window on the reference reads the walk rows filed under
 * it, and each haplotype is aligned to the reference, or to another
 * haplotype, on the nodes both walks visit. No base is compared, so a short
 * bubble with equal bases on both sides is written as mismatches and any other
 * as an insertion and a deletion. Where the assemblies are scaffolds, give
 * `gfa-to-tabix` (6.8.0 or later) their runs of N with `--gaps`: a lane then
 * states no change across a gap in its assembly.
 *
 * `walksUri` takes the prefix of one reference's walk file, `<prefix>.<sample>`,
 * and resolves `<walksUri>.walks.gz` and its directory `<walksUri>.walks.gz.idx`.
 * The adapter reads walk format 8, which gfa-to-tabix writes from 5.0, through
 * @gmod/gfa-tabix.
 * Only a window on the anchor is answered.
 *
 * #example
 * ```js
 * {
 *   type: 'GfaWalksSyntenyAdapter',
 *   walksUri: 'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38',
 *   assemblyNames: ['hg38'],
 *   assemblyNameToPanSN: { hg38: 'GRCh38' },
 * }
 * ```
 */

function gfaWalksSyntenyAdapterSchema(name: string) {
  return ConfigurationSchema(
    name,
    {
      /**
       * #slot
       * The first entry is the anchor: the JBrowse assembly the walk file's
       * reference sample is loaded as. A haplotype needs no entry: its lane
       * draws on the session assembly `assemblyNameToPanSN` maps to it, at
       * haplotype (`HG002#1`) or sample (`HG002`) depth, and a haplotype with no
       * assembly is still a lane, labelled by its PanSN prefix.
       */
      assemblyNames: {
        type: 'stringArray',
        defaultValue: [],
      },
      /**
       * #slot
       * a `gfa-to-tabix --walks` file in walk format 8
       */
      walksLocation: fileLocationSlot('/path/to/graph.walks.gz'),
      /**
       * #slot
       * the walk file's directory, `<prefix>.<sample>.walks.gz.idx`. Unset
       * reads it beside the walk file.
       */
      walksIndex: fileLocationSlot(''),
      /**
       * #slot
       * the list of moved copies made for the walk file, which the graph
       * display's labels read, as GfaTabixAdapter's `movedCopiesLocation`.
       * `movedCopies` names it for short
       */
      movedCopiesLocation: fileLocationSlot(''),
      /**
       * #slot
       * the most haplotype steps one window keeps; a window whose walks hold
       * more shows a zoom-in notice instead, as does one whose rows hold eight
       * times as many. Counts only the haplotypes asked for. Walk rows draw
       * runs rather than steps, as does a graph folded to threads, which reads
       * the walks as runs, and both are bounded by `walkByteBudget` alone.
       */
      walkStepBudget: {
        type: 'integer',
        defaultValue: WALK_BUDGETS.stepBudget,
      },
      /**
       * #slot
       * the most compressed bytes one window fetches from the walk file, which
       * its directory gives before any row is read; a window over it shows a
       * zoom-in notice instead.
       */
      walkByteBudget: {
        type: 'integer',
        defaultValue: WALK_BUDGETS.byteBudget,
      },
      /**
       * #slot
       * the haplotypes the graph display is cut for until the user picks
       * others, as PanSN prefixes (`HG002#1`, or `HG002` for both of its
       * haplotypes). Empty means the lanes the track's `assemblyNames` lists
       * after its reference, else every haplotype.
       */
      defaultHaplotypes: {
        type: 'stringArray',
        defaultValue: [],
      },
      /**
       * #slot
       * A tab-separated table of per-sample metadata, which the graph view's
       * walk rows group by. Its header row names the columns, and its first
       * column is the walk's sample (`HG00097`) or haplotype (`HG00097#1`).
       * Empty means no grouping. A `color` column (`#rgb` or `#rrggbb`) colours
       * that haplotype's lane, as the header's `lanes[].color` and
       * `anchorColor`, and its lifted walk in the graph display; a row whose
       * `assembly` column names a lane's assembly counts for it too.
       */
      samplesTsvLocation: fileLocationSlot(''),
      /**
       * #slot
       * what each lane's ribbons join it to: `reference`, the reference, or
       * `neighbours`, the lane above, each pair aligned on the nodes both walk.
       * Either way a lane is placed from where the walk file places each step.
       * A multi-way display that does not say it reads lanes against the
       * reference, as JBrowse releases before it did not, gets `neighbours`
       * whatever this says, its lanes placed by aligning them to the reference
       */
      laneRibbons: {
        type: 'stringEnum',
        model: types.enumeration('LaneRibbons', [...LANE_RIBBONS_VALUES]),
        defaultValue: DEFAULT_LANE_RIBBONS,
      },
      /**
       * #slot
       * Maps a JBrowse assembly name to its PanSN prefix in the graph, sample or
       * haplotype level (`{ hg38: 'GRCh38', 'HG002.1': 'HG002#1' }`). An
       * assembly not listed maps to itself. Where one is mapped to a sample the
       * graph holds two haplotypes of, each haplotype has a lane under its own
       * prefix, and asking for the assembly by name draws both in one lane.
       */
      assemblyNameToPanSN: {
        type: 'frozen',
        defaultValue: {},
      },
    },
    {
      explicitlyTyped: true,

      /**
       * #preProcessSnapshot
       * preprocessor to allow the minimal config, for the GRCh38 set of a graph
       * built by `gfa-to-tabix --walks -o chr22`
       * ```json
       * {
       *   "type": "GfaWalksSyntenyAdapter",
       *   "walksUri": "chr22.GRCh38",
       *   "assemblyNames": ["hg38"],
       *   "assemblyNameToPanSN": { "hg38": "GRCh38" }
       * }
       * ```
       */
      preProcessSnapshot: walksLocations,
    },
  )
}

const GfaWalksSyntenyAdapter = gfaWalksSyntenyAdapterSchema(
  'GfaWalksSyntenyAdapter',
)

export const WalkTabixSyntenyAdapter = gfaWalksSyntenyAdapterSchema(
  'WalkTabixSyntenyAdapter',
)

export type GfaWalksSyntenyAdapterConfig = Instance<
  typeof GfaWalksSyntenyAdapter
>

export default GfaWalksSyntenyAdapter
