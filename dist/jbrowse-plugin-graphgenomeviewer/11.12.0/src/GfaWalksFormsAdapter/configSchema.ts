import { ConfigurationSchema } from '@jbrowse/core/configuration'

import { DEFAULT_MAX_FORMS } from '../slotDefaults.ts'
import { fileLocationSlot, walksLocations } from '../tabixSlots.ts'

import type { Instance } from '@jbrowse/mobx-state-tree'

/**
 * #config GfaWalksFormsAdapter
 * #trackType VariantTrack
 * #fileFormat variant | Walk-file structural forms | Built by `gfa-to-tabix --walks`; one row per group of haplotypes making the same structural changes
 * Groups the haplotypes of a
 * [gfa-to-tabix](https://github.com/GMOD/gfa-to-tabix) `--walks` file by the
 * structural changes their walks make over one pinned window, through
 * @gmod/gfa-tabix's `getFormsForRange` and `structuralForms`. Each group is a
 * form, which `LinearVariantDisplay` draws as one row, and each
 * change a variant whose genotype is `1` in the forms that make it.
 *
 * - The adapter cuts the pinned window once, whatever the view shows; outside
 *   it the rows stay and draw empty
 * - The largest `maxForms` forms get a row each, labelled by share and largest
 *   change ("66% · del 18.4kb"); the rest share one empty "other forms" row
 * - A variant's `consequence` is `loss`, `gain` or `inversion`, for
 *   colouring the cells; `svType` and `type` follow core's names
 * - `walksUri` takes the prefix of one reference's walk file and resolves
 *   `<walksUri>.walks.gz` and its directory `<walksUri>.walks.gz.idx`, as
 *   the other walk adapters do. The adapter reads walk format 8, which
 *   gfa-to-tabix writes from 5.0
 *
 * #example
 * ```js
 * {
 *   type: 'GfaWalksFormsAdapter',
 *   walksUri: 'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38',
 *   pinned: { refName: 'chr1', start: 109680000, end: 109715000 },
 *   exclude: ['CHM13'],
 * }
 * ```
 */
function gfaWalksFormsAdapterSchema(name: string) {
  return ConfigurationSchema(
    name,
    {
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
       * The window the forms come from, `{ refName, start, end }`, 0-based and
       * half-open. `refName` is the contig as the walk file's reference sample
       * names it (`chr1`), or its full PanSN name (`GRCh38#0#chr1`).
       */
      pinned: {
        type: 'frozen',
        defaultValue: {},
      },
      /**
       * #slot
       * The assembly's other names for `pinned.refName`, tried in turn when the
       * walk file's reference sample has no contig by that name. The forms menu
       * fills it in from the track's assembly, so a window pinned on `6` in a
       * view of an assembly with bare contig names cuts `GRCh38#0#chr6`.
       */
      pinnedAliases: {
        type: 'stringArray',
        defaultValue: [],
      },
      /**
       * #slot
       * The smallest change that tells two forms apart: `auto`, which follows
       * the pinned window's width (50 bp under 25 kb, 1 kb to 300 kb, 10 kb
       * past it), or 50, 1000 or 10000. A change of floor regroups the same
       * cut.
       */
      floorBp: {
        type: 'frozen',
        defaultValue: 'auto',
      },
      /**
       * #slot
       * Samples or `sample#haplotype`s left out of every form, such as a second
       * reference the walk file carries as a haplotype (`CHM13` in HPRC's
       * GRCh38 file)
       */
      exclude: {
        type: 'stringArray',
        defaultValue: [],
      },
      /**
       * #slot
       * The most forms drawn as rows of their own, largest first. The rest
       * share one empty "other forms" row, and a warning counts them.
       */
      maxForms: {
        type: 'integer',
        defaultValue: DEFAULT_MAX_FORMS,
      },
      /**
       * #slot
       * The most compressed bytes the forms cut fetches from the walk file,
       * its blocks of walks kept in short form included, which its directory
       * gives before any row is read. A pinned window over it shows an error
       * instead. The default admits the MHC windows the format 7 file drew.
       * Bytes stand in for memory only roughly: a window under the budget can
       * still be heavy for a browser tab.
       */
      walkByteBudget: {
        type: 'integer',
        defaultValue: 1_500_000,
      },
    },
    {
      explicitlyTyped: true,

      /**
       * #preProcessSnapshot
       * preprocessor to allow the minimal config
       * ```json
       * {
       *   "type": "GfaWalksFormsAdapter",
       *   "walksUri": "chr22.GRCh38",
       *   "pinned": { "refName": "chr22", "start": 0, "end": 50000 }
       * }
       * ```
       */
      preProcessSnapshot: walksLocations,
    },
  )
}

const GfaWalksFormsAdapter = gfaWalksFormsAdapterSchema('GfaWalksFormsAdapter')

export const WalkFormsAdapter = gfaWalksFormsAdapterSchema('WalkFormsAdapter')

export type GfaWalksFormsAdapterConfig = Instance<typeof GfaWalksFormsAdapter>

export default GfaWalksFormsAdapter
