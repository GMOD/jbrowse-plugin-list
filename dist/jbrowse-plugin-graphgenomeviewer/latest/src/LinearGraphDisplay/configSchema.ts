import { BUBBLE_SPREAD_VALUES } from '@jbrowse/bandage-core/bubbleSpreads'
import { GRAPH_DEFAULTS } from '@jbrowse/bandage-core/grammar/defaults'
import { readGraphSpec } from '@jbrowse/bandage-core/grammar/read'
import {
  BOX_WIDTH_FIELDS,
  BOX_WIDTH_SCALES,
  DATA_LINKS,
  DELETION_WIDTH_FIELDS,
  EXTENTS,
  FRAMES,
  GENE_COPIES,
  HOVERS,
  LAYOUT_TABLES,
  LEGEND_PLACEMENTS,
  LINK_COLOR_FIELDS,
  LINK_NUMBER_FIELDS,
  NODE_COLOR_FIELDS,
  NODE_NUMBER_FIELDS,
  NODE_WIDTH_FIELDS,
  REFERENCE_LABEL_FIELDS,
  RESOLUTIONS,
  ROW_FIELDS,
  ROW_SORTS,
  SITE_LIGHTNESS_FIELDS,
  SITE_WIDTH_FIELDS,
  STATS,
  THREAD_FIELDS,
  THREAD_MARKS,
  THREAD_REVERSED,
  THREAD_WIDTH_SCALES,
  TUBE_SORTS,
  TUBE_WIDTH_FIELDS,
  TUBE_WIDTH_SCALES,
} from '@jbrowse/bandage-core/grammar/spec'
import { LAYOUT_ENGINE_VALUES } from '@jbrowse/bandage-core/layoutEngines'
import { LAYOUT_MODE_VALUES } from '@jbrowse/bandage-core/layoutModes'
import { DEFAULT_TRACK_FIT } from '@jbrowse/bandage-core/trackFit'
import { ConfigurationSchema, refuseOnWrite } from '@jbrowse/core/configuration'
import {
  colorConfigSchema,
  encodingOptions,
} from '@jbrowse/display-kit/colorConfigSchema'
import { heightModeConfigSchemaFields } from '@jbrowse/display-kit/heightModeConfigSchemaFields'
import { trackHeightConfigSchemaFields } from '@jbrowse/display-kit/trackHeightConfigSchemaFields'
import { types } from '@jbrowse/mobx-state-tree'

import {
  BOUNDS,
  SHOWN,
  boundedSlot,
  colorChannelSchema,
  enumSlot,
  numberChannelSchema,
  tubeMapWidthSchema,
  partOptions,
  shownSchema,
  withoutRefused,
} from '../graphSpec/partSchemas'
import { graphFacetConfigSchema } from './graphFacetConfigSchema'

import type { Unabridged } from '../hollowWalks'

// The engine a track draws force with where its config names none (ADR-048)
export const TRACK_ENGINE = 'stress'
// Where a track's key goes where its config names no place: over the drawing,
// as other tracks' legends float, so the drawing has the ruler's whole width
export const TRACK_KEY_PLACEMENT = 'corner'

const LAYOUT_QUALITY = types.refinement(types.integer, quality =>
  LAYOUT_TABLES.quality.some(q => q === quality),
)

// A list part the grammar reads whole, checked by core's reader: one it
// refuses is named and loads as unset
function readList(snap: Record<string, unknown>, key: 'transform' | 'walks') {
  const value = snap[key]
  const { problems = [] } =
    value === undefined ? {} : readGraphSpec({ [key]: value })
  if (problems.length > 0) {
    refuseOnWrite(
      `LinearGraphDisplay ${problems.map(p => `${p.path} ${p.message}`).join('; ')}`,
    )
  }
  const { [key]: _refused, ...rest } = snap
  return problems.length > 0 ? rest : snap
}

/**
 * #config LinearGraphDisplay
 * The graph drawn as a track of the linear genome view, its drawing stated
 * in bandage-core's graph grammar: each part (`nodes`, `links`, `sites`,
 * `rows`, …) a key of its own with `show` and `encoding`, `layout` the
 * positions, `transform` the steps run on the graph before layout and `data`
 * what the cut reads. A layout whose x is reference bp draws under the view's
 * coordinates and re-cuts as the view moves; force, ordered and walk rows
 * draw in their own coordinates, fitted to the track.
 */
export function configSchemaFactory() {
  return ConfigurationSchema(
    'LinearGraphDisplay',
    {
      /**
       * #slot
       * where the nodes are placed: `mode` is `force`, which `engine` draws
       * (`stress`, which holds the reference straight, or Bandage's `fmmm`),
       * or `anchored`, whose x is reference bp; `spacing` and `separation`
       * scale a force layout's link length and the gap between its
       * disconnected parts, and `along` names the walk it is drawn along
       * ```js
       * { layout: { mode: 'anchored' } }
       * ```
       */
      layout: ConfigurationSchema(
        'GraphLayout',
        {
          mode: {
            type: 'stringEnum',
            model: types.enumeration('GraphLayoutMode', [
              ...LAYOUT_MODE_VALUES,
            ]),
            defaultValue: 'force',
            description: 'the layout the track opens in',
            plot: true,
          },
          engine: {
            type: 'stringEnum',
            model: types.enumeration('GraphLayoutEngine', [
              ...LAYOUT_ENGINE_VALUES,
            ]),
            defaultValue: TRACK_ENGINE,
            description:
              'the engine that draws force: stress, which holds the reference level and keeps alleles on their side of it across a zoom, or fmmm, which opens out tangled repeats',
            plot: true,
          },
          quality: {
            type: 'integer',
            model: LAYOUT_QUALITY,
            defaultValue: 2,
            description: "FMMM's iteration budget, 0 to 4",
            plot: true,
          },
          spread: {
            type: 'stringEnum',
            model: types.enumeration('GraphLayoutSpread', [
              ...BUBBLE_SPREAD_VALUES,
            ]),
            defaultValue: 'auto',
            description: 'how far the force layout opens a bubble',
            plot: true,
          },
          linear: {
            type: 'boolean',
            defaultValue: false,
            description: 'the force layout laid out along one line',
            plot: true,
          },
          spacing: {
            ...boundedSlot(
              'GraphLayoutSpacing',
              BOUNDS.positive,
              'the length of links as a multiple of the default, a number above 0; unset is 1',
            ),
            plot: true,
          },
          separation: {
            ...boundedSlot(
              'GraphLayoutSeparation',
              BOUNDS.positive,
              'the gap between disconnected parts of the graph as a multiple of the default, a number above 0; unset is 1',
            ),
            plot: true,
          },
          along: {
            type: 'maybeString',
            description:
              'the walk the layout is drawn along, named as data.reference names its own; unset is data.reference; the track keeps it for the tools that share its spec and does not draw it',
            plot: true,
          },
        },
        {
          ...partOptions,
          preProcessSnapshot: withoutRefused('GraphLayout', {
            spacing: BOUNDS.positive,
            separation: BOUNDS.positive,
          }),
        },
      ),
      /**
       * #slot
       * how scales are shared: `scale.strokeWidth` `shared` (nodes and links
       * by walks on one width scale) or `independent`; `scale.color`
       * `independent` (each lifted walk a colour family of its own) or
       * `shared` (every lifted walk on one scale)
       * ```js
       * { resolve: { scale: { color: 'shared' } } }
       * ```
       */
      resolve: ConfigurationSchema(
        'GraphResolve',
        {
          scale: ConfigurationSchema(
            'GraphResolveScale',
            {
              strokeWidth: enumSlot(
                'GraphResolveScaleStrokeWidth',
                RESOLUTIONS,
                'shared or independent; unset is shared',
              ),
              color: enumSlot(
                'GraphResolveScaleColor',
                RESOLUTIONS,
                'shared or independent; unset is independent',
              ),
            },
            partOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the steps run on the graph before layout. The fold to threads,
       * `{ type: 'fold', threshold: 'auto' }`, folds the differences too
       * small for the zoom into the reference and draws one line per route
       * the haplotypes take; with no fold the variation graph is drawn as
       * Bandage draws it. A tube map folds variants under a threshold in bp,
       * or under `auto` the fewest that leave each column room in its width.
       * `sites: 'open'`, or a list of `{ leaves, rejoins }`, opens collapsed
       * sites. Unset is the fold to threads, and in a tube map that fold and
       * a merge
       * ```js
       * { transform: [] }
       * { transform: [{ type: 'fold', threshold: 'auto', sites: 'open' }] }
       * ```
       */
      transform: {
        type: 'maybeFrozen',
        description:
          'fold, merge and unstrand steps, in that order; unset is the fold to threads, and in a tube map the fold and the merge',
        plot: true,
      },
      /**
       * #slot
       * what the cut reads: `links`, `walked` (those the haplotypes shown
       * walk) or `between` (also those any other haplotype takes between the
       * nodes shown); `reference`, the path the anchored layouts put on x;
       * `haplotypes`, the haplotypes a GBZ or walk-indexed cut is for;
       * `unabridged`, the haplotypes a walk file reads in full; `hops`, the links an
       * rGFA cut from segment rows follows past the region; `context`, the bp
       * a GBZ or walk-file cut keeps past the region's ends, over the track's
       * own; `frequencies`, each segment's frequency by name; `limits.nodes`
       * and `limits.bp`, the caps
       */
      data: ConfigurationSchema(
        'GraphData',
        {
          links: {
            type: 'stringEnum',
            model: types.enumeration('GraphDataLinks', [...DATA_LINKS]),
            defaultValue: 'walked',
            description: 'walked or between',
            plot: true,
          },
          reference: {
            type: 'maybeString',
            description: 'the path the anchored layouts put on x',
            plot: true,
          },
          haplotypes: {
            type: 'maybeFrozen',
            model: types.maybe(
              types.refinement(
                'GraphDataHaplotypes',
                types.frozen<readonly string[]>(),
                BOUNDS.names.holds,
              ),
            ),
            description:
              'the haplotypes cut; unset is the track’s, empty every one',
            plot: true,
          },
          frequencies: {
            type: 'maybeFrozen',
            model: types.maybe(
              types.refinement(
                'GraphDataFrequencies',
                types.frozen<Readonly<Record<string, number>>>(),
                BOUNDS.frequencies.holds,
              ),
            ),
            description:
              'each segment’s frequency by segment name, such as { "146684935": 0.5 }, each a number of 0 or more, which stands in place of its AF tag and of the share its walks give; the track keeps it for the tools that share its spec and does not draw it',
            plot: true,
          },
          unabridged: {
            type: 'frozen',
            model: types.refinement(
              'GraphDataUnabridged',
              types.frozen<Unabridged>(),
              BOUNDS.unabridged.holds,
            ),
            defaultValue: 'auto',
            description:
              'the haplotypes a walk file reads in full where they carry long extra sequence: auto, as many as fit; all, every one; none; a list of samples (HG002), haplotypes (HG002#1) or walks (HG002#1#chr6), read first and then as many others as fit; or { only } with such a list, read with no others',
            plot: true,
          },
          hops: {
            ...boundedSlot(
              'GraphDataHops',
              BOUNDS.whole,
              'the links an rGFA cut from segment rows follows past the region, a whole number of 0 or more; unset is 1',
            ),
            plot: true,
          },
          context: {
            ...boundedSlot(
              'GraphDataContext',
              BOUNDS.whole,
              'the bp a GBZ or walk-file cut keeps past the region’s ends, a whole number of 0 or more; unset is the track’s',
            ),
            plot: true,
          },
          limits: ConfigurationSchema(
            'GraphDataLimits',
            {
              nodes: {
                ...boundedSlot(
                  'GraphDataLimitsNodes',
                  BOUNDS.count,
                  'the most nodes drawn, a whole number; unset is 20,000',
                ),
                plot: true,
              },
              bp: {
                ...boundedSlot(
                  'GraphDataLimitsBp',
                  BOUNDS.count,
                  'the widest fine cut in bp, a whole number; unset is 5 Mb',
                ),
                plot: true,
              },
            },
            {
              ...partOptions,
              preProcessSnapshot: withoutRefused('GraphDataLimits', {
                nodes: BOUNDS.count,
                bp: BOUNDS.count,
              }),
            },
          ),
        },
        {
          ...partOptions,
          preProcessSnapshot: withoutRefused('GraphData', {
            hops: BOUNDS.whole,
            context: BOUNDS.whole,
            haplotypes: BOUNDS.names,
            frequencies: BOUNDS.frequencies,
            unabridged: BOUNDS.unabridged,
          }),
        },
      ),
      /**
       * #slot
       * the nodes' channels: `color` by a field (`node`, `order`, `depth`,
       * `haplotypes`, `length`, `rank`, `position`, `frequency`) through a
       * scale of core's schemes, or a CSS `value`; unset colours an anchored
       * graph by position. `strokeWidth` by `depth` (linear counts walks,
       * sqrt thickens around the mean), `haplotypes` or `frequency`, or a px
       * `value`. `opacity` fades by `lifted`. `width` is a tube map box's
       * length along the map, by `scale.type` `log`, `linear` or `identity`
       * ```js
       * { nodes: { encoding: { color: { field: 'depth' } } } }
       * { nodes: { encoding: { strokeWidth: { field: 'depth', scale: { type: 'sqrt' } } } } }
       * ```
       */
      nodes: ConfigurationSchema(
        'GraphNodes',
        {
          encoding: ConfigurationSchema(
            'GraphNodeEncoding',
            {
              color: colorChannelSchema(
                'GraphNodeColor',
                'nodes.encoding.color',
                NODE_COLOR_FIELDS,
                'the node field the colour maps',
                { namesInvalid: true },
              ),
              strokeWidth: numberChannelSchema(
                'GraphNodeStrokeWidth',
                NODE_WIDTH_FIELDS,
                'the node field the width maps',
              ),
              opacity: numberChannelSchema(
                'GraphNodeOpacity',
                NODE_NUMBER_FIELDS,
                'the node field the opacity maps',
                { amount: 'unit' },
              ),
              width: tubeMapWidthSchema(
                'GraphNodeWidth',
                BOX_WIDTH_FIELDS,
                'length',
                BOX_WIDTH_SCALES,
              ),
            },
            encodingOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the links: `show`, `arrows` on those that go back along the reference
       * or turn strand and with `every` on each with room, and
       * `encoding.strokeWidth` by `depth` (on the scale nodes by walks are
       * drawn on) or a px `value`
       */
      links: ConfigurationSchema(
        'GraphLinks',
        {
          show: {
            type: 'boolean',
            defaultValue: SHOWN.links,
            description: 'draws the links',
            plot: true,
          },
          arrows: ConfigurationSchema(
            'GraphLinkArrows',
            {
              show: {
                type: 'boolean',
                defaultValue: SHOWN.linkArrows,
                description:
                  'draws an arrowhead on each link that goes back along the reference or turns strand',
                plot: true,
              },
              every: {
                type: 'boolean',
                defaultValue: SHOWN.everyLinkArrow,
                description:
                  'draws an arrowhead on every link with room for one',
                plot: true,
              },
            },
            partOptions,
          ),
          encoding: ConfigurationSchema(
            'GraphLinkEncoding',
            {
              color: colorChannelSchema(
                'GraphLinkColor',
                'links.encoding.color',
                LINK_COLOR_FIELDS,
                'the link field the colour maps',
                { invalid: false },
              ),
              strokeWidth: numberChannelSchema(
                'GraphLinkStrokeWidth',
                LINK_NUMBER_FIELDS,
                'the link field the width maps',
              ),
              opacity: numberChannelSchema(
                'GraphLinkOpacity',
                LINK_NUMBER_FIELDS,
                'the link field the opacity maps',
                { amount: 'unit' },
              ),
            },
            encodingOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * an edge for each walk that skips reference: `show`, and
       * `encoding.strokeWidth` by `depth` or `skipped` bp, or a px `value`
       */
      deletions: ConfigurationSchema(
        'GraphDeletions',
        {
          show: {
            type: 'boolean',
            defaultValue: SHOWN.deletions,
            description: 'draws an edge for each walk that skips reference',
            plot: true,
          },
          encoding: ConfigurationSchema(
            'GraphDeletionEncoding',
            {
              strokeWidth: numberChannelSchema(
                'GraphDeletionStrokeWidth',
                DELETION_WIDTH_FIELDS,
                'depth or skipped',
              ),
            },
            encodingOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * a halo along each bubble's nodes, with a label that opens it
       */
      bubbles: shownSchema(
        'GraphBubbles',
        'draws a halo and a label on each bubble',
        SHOWN.bubbles,
      ),
      /**
       * #slot
       * a ribbon per walk along the nodes it visits
       */
      paths: shownSchema('GraphPaths', 'draws a ribbon per walk', SHOWN.paths),
      /**
       * #slot
       * a small tip where a line's sequence continues outside the region
       */
      ends: shownSchema(
        'GraphEnds',
        'draws a tip where the sequence continues outside the region',
        SHOWN.ends,
      ),
      /**
       * #slot
       * `ticks`, coordinate ticks along the reference's own nodes on any
       * layout, each `interval` bp, written as the linear view's ruler writes
       * them; `show`, a scale bar other tools that read the spec draw
       */
      axis: ConfigurationSchema(
        'GraphAxis',
        {
          show: {
            type: 'boolean',
            defaultValue: false,
            description:
              'a scale bar at the lower right on a layout whose x is reference bp; the track keeps it for the tools that share its spec and does not draw it',
            plot: true,
          },
          ticks: ConfigurationSchema(
            'GraphAxisTicks',
            {
              show: {
                type: 'maybeBoolean',
                description:
                  'draws a tick across the reference at each round coordinate, labelled as the ruler labels it; unset draws them where interval is set',
                plot: true,
              },
              interval: {
                ...boundedSlot(
                  'GraphAxisTicksInterval',
                  BOUNDS.count,
                  'the bp between ticks, a whole number of 1 or more, which shows them unless show is false; unset puts 3 to 8 ticks over the region at 1, 2 or 5 times a power of ten',
                ),
                plot: true,
              },
            },
            {
              ...partOptions,
              preProcessSnapshot: withoutRefused('GraphAxisTicks', {
                interval: BOUNDS.count,
              }),
            },
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * reference segments at their bp, over a drawing in its own
       * coordinates; `collapsed: true` draws them in one band, where
       * touching ones alternate between two tiers by default, and
       * `walks.show: false` draws the band alone, with no row per lifted
       * walk, or under threads.mark line no line under it
       */
      strip: ConfigurationSchema(
        'GraphStrip',
        {
          show: {
            type: 'boolean',
            defaultValue: SHOWN.strip,
            description:
              'draws the reference strip over a drawing in its own coordinates',
            plot: true,
          },
          collapsed: {
            type: 'boolean',
            defaultValue: GRAPH_DEFAULTS.strip.collapsed,
            description:
              'draws every block on the strip in one band, as a feature track’s records.collapsed packs features onto one row; false alternates touching blocks between two tiers',
            plot: true,
          },
          walks: shownSchema(
            'GraphStripWalks',
            'draws a row per lifted walk on the strip, or under threads.mark line a line under its band, broken where the walk skips a segment',
            SHOWN.stripWalks,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the session's genes, exons along the nodes that carry them, read
       * from `data.track`, or the assembly's annotation track where unset;
       * `data.names` draws only the genes it lists, `copies: 'reference'`
       * outlines only the reference's copies, so an insertion's loop is not
       * outlined, `encoding.color` gives each gene a colour, the gene track's
       * own `encoding.color` where unset, and `encoding.strokeWidth.value` and
       * `encoding.opacity.value` set the outlines' px line and opacity
       */
      genes: ConfigurationSchema(
        'GraphGenes',
        {
          show: {
            type: 'boolean',
            defaultValue: SHOWN.genes,
            description: 'draws the genes',
            plot: true,
          },
          data: ConfigurationSchema(
            'GraphGenesData',
            {
              track: {
                type: 'maybeString',
                description: 'the track the genes come from',
                plot: true,
              },
              names: {
                type: 'maybeFrozen',
                model: types.maybe(
                  types.refinement(
                    'GraphGenesDataNames',
                    types.frozen<readonly string[]>(),
                    BOUNDS.names.holds,
                  ),
                ),
                description:
                  'the genes drawn, by name as the annotation writes it; unset draws every one',
                plot: true,
              },
            },
            {
              ...partOptions,
              preProcessSnapshot: withoutRefused('GraphGenesData', {
                names: BOUNDS.names,
              }),
            },
          ),
          copies: enumSlot(
            'GraphGenesCopies',
            GENE_COPIES,
            "the copies whose exons are outlined: all, or reference, the reference's alone; unset is all",
          ),
          encoding: ConfigurationSchema(
            'GraphGenesEncoding',
            {
              color: colorConfigSchema,
              strokeWidth: ConfigurationSchema(
                'GraphGenesStrokeWidth',
                {
                  value: boundedSlot(
                    'GraphGenesStrokeWidthValue',
                    BOUNDS.width,
                    'the px of each exon outline’s line, a number of 0 or more; unset is 2',
                  ),
                },
                {
                  ...partOptions,
                  preProcessSnapshot: withoutRefused('GraphGenesStrokeWidth', {
                    value: BOUNDS.width,
                  }),
                },
              ),
              opacity: ConfigurationSchema(
                'GraphGenesOpacity',
                {
                  value: boundedSlot(
                    'GraphGenesOpacityValue',
                    BOUNDS.unit,
                    'the exon outlines’ opacity, from 0 to 1; unset is 1',
                  ),
                },
                {
                  ...partOptions,
                  preProcessSnapshot: withoutRefused('GraphGenesOpacity', {
                    value: BOUNDS.unit,
                  }),
                },
              ),
            },
            partOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the tandem repeat arrays walk rows measure between: read from
       * `data.track`, or a track whose name says repeats where unset; `key`
       * names the array the rows tile by
       */
      repeats: ConfigurationSchema(
        'GraphRepeats',
        {
          data: ConfigurationSchema(
            'GraphRepeatsData',
            {
              track: {
                type: 'maybeString',
                description: 'the track the repeat arrays come from',
                plot: true,
              },
            },
            partOptions,
          ),
          key: {
            type: 'maybeString',
            description: 'the array the walk rows measure between and tile by',
            plot: true,
          },
        },
        partOptions,
      ),
      /**
       * #slot
       * a collapsed site's band: `encoding.strokeWidth` by `haplotypes` (as
       * thick as every haplotype, pale past the shortest) or `reaching` (as
       * thick at each point as the haplotypes at least that long),
       * `encoding.lightness` by `reaching`, `ticks.show` a tick at each
       * length, and `small.show` every site at any zoom
       */
      sites: ConfigurationSchema(
        'GraphSites',
        {
          small: shownSchema(
            'GraphSmallSites',
            'draws every site at any zoom',
            SHOWN.small,
          ),
          encoding: ConfigurationSchema(
            'GraphSiteEncoding',
            {
              strokeWidth: numberChannelSchema(
                'GraphSiteStrokeWidth',
                SITE_WIDTH_FIELDS,
                'haplotypes or reaching',
              ),
              lightness: numberChannelSchema(
                'GraphSiteLightness',
                SITE_LIGHTNESS_FIELDS,
                'reaching',
              ),
            },
            encodingOptions,
          ),
          ticks: shownSchema(
            'GraphSiteTicks',
            'draws a tick at each length',
            SHOWN.ticks,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * a haplotype thread's width, by the `count` of haplotypes that take
       * it, on a `log` or `linear` scale whose `rangeMin` is the px of its
       * thin end alone, and `reversed` how a lit thread shows a run of reference nodes it reads the other way, `step`
       * or `heads`; `mark` how a lifted walk is drawn, `lane` in place of the
       * nodes it visits or `line`, a thin line over nodes that keep their own
       * colours
       */
      threads: ConfigurationSchema(
        'GraphThreads',
        {
          encoding: ConfigurationSchema(
            'GraphThreadEncoding',
            {
              strokeWidth: numberChannelSchema(
                'GraphThreadStrokeWidth',
                THREAD_FIELDS,
                'count',
                { scales: THREAD_WIDTH_SCALES, rangeMin: true },
              ),
            },
            encodingOptions,
          ),
          reversed: enumSlot(
            'GraphThreadsReversed',
            THREAD_REVERSED,
            'step lifts a lit thread off the band over a run of reference nodes it reads the other way; heads, the default, puts heads on its lane there',
          ),
          mark: enumSlot(
            'GraphThreadsMark',
            THREAD_MARKS,
            'lane, the default, draws a lifted walk in its colour in place of the nodes it visits; line draws it as a thin line over them, the nodes and links keeping their own colours and widths',
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * a tube map's tubes: `stat: 'route'` draws a tube per route the
       * haplotypes take, `sort: 'route'` a tube per haplotype grouped by
       * route, `encoding.color.field` a sample table column colouring
       * them, `encoding.strokeWidth` their width by `count` or a px `value`,
       * the reference charcoal, and `arrows` where a walk runs a
       * node backwards
       */
      tubes: ConfigurationSchema(
        'GraphTubes',
        {
          stat: enumSlot('GraphTubeStat', STATS, 'identity or route'),
          sort: enumSlot('GraphTubeSort', TUBE_SORTS, 'route'),
          arrows: shownSchema(
            'GraphTubeArrows',
            'draws arrows along a stretch a walk runs backwards through a node',
            SHOWN.arrows,
          ),
          encoding: ConfigurationSchema(
            'GraphTubeEncoding',
            {
              color: colorChannelSchema(
                'GraphTubeColor',
                'tubes.encoding.color',
                undefined,
                'a sample table column whose values colour the tubes',
              ),
              strokeWidth: tubeMapWidthSchema(
                'GraphTubeStrokeWidth',
                TUBE_WIDTH_FIELDS,
                'count',
                TUBE_WIDTH_SCALES,
                { invalid: true },
              ),
            },
            encodingOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the walks highlighted, each lifted out of the drawing as a lane of
       * its own while the rest fade; a walk's `encoding.color` takes a lane
       * `field` (`progress`, `walk`, `position` or `pass`) and a
       * `scale.scheme`, and its `label` is the name a reader sees, in the
       * key, the reference strip, a loop's names and its copy of a gene's
       * ```js
       * { walks: [{ name: 'GRCh38#0#chr6' }, { name: 'HG00133#1#CM090045.1', label: 'HG00133' }] }
       * ```
       */
      walks: {
        type: 'frozen',
        defaultValue: [],
        description: 'the walks lifted, each { name, label, encoding, passes }',
        plot: true,
      },
      /**
       * #slot
       * walk rows: `show` draws them under a node layout, `kept` names the
       * samples or `sample#haplotype` haplotypes shown (`lifted` those of the
       * lifted walks), `sort: 'shared'` stacks each row under the one it
       * shares the most sequence with, and `ribbons` and `blocks` are the
       * rows' own parts
       */
      rows: ConfigurationSchema(
        'GraphRows',
        {
          show: {
            type: 'boolean',
            defaultValue: SHOWN.rows,
            description: 'draws walk rows under a node layout',
            plot: true,
          },
          kept: {
            type: 'stringArray',
            defaultValue: [],
            description: 'the samples or haplotypes shown, or lifted',
            plot: true,
          },
          sort: enumSlot('GraphRowSort', ROW_SORTS, 'shared'),
          ribbons: shownSchema(
            'GraphRowRibbons',
            'draws a ribbon between neighbouring rows where they walk the same nodes',
            SHOWN.ribbons,
          ),
          blocks: shownSchema(
            'GraphRowBlocks',
            'letters each stretch off the reference two or more rows walk',
            SHOWN.blocks,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the labels: `lengths.show` writes each node's length on it, and
       * `repeats.show` names a collapsed site by its repeat family;
       * `shares.show` writes the share of haplotypes that walk what some
       * leave out; `loops` writes each loop's length (`show`), the names of
       * the walks on it (`field`, at most `max`, in `encoding.color`); and
       * `reference` names the reference in the key by `field` or `value`,
       * and under threads.mark line its band on the reference strip
       */
      labels: ConfigurationSchema(
        'GraphLabels',
        {
          lengths: shownSchema(
            'GraphLengthLabels',
            "writes each node's length on it",
            SHOWN.lengths,
          ),
          repeats: shownSchema(
            'GraphRepeatLabels',
            "names a collapsed site by the RepeatMasker family covering most of one haplotype's own sequence there",
            false,
          ),
          shares: shownSchema(
            'GraphShareLabels',
            'writes the share of the drawn haplotypes that walk a node or loop some of them leave out, after its length',
            SHOWN.shares,
          ),
          loops: ConfigurationSchema(
            'GraphLoopLabels',
            {
              show: {
                type: 'boolean',
                defaultValue: SHOWN.loops,
                description:
                  'writes each loop off the reference its length, or its share alone where lengths are off',
                plot: true,
              },
              field: enumSlot(
                'GraphLoopLabelsField',
                ROW_FIELDS,
                'writes before each loop’s length the names of the walks stepping on exactly its nodes, by walk, sample or haplotype',
              ),
              max: {
                ...boundedSlot(
                  'GraphLoopLabelsMax',
                  BOUNDS.count,
                  'the most names a loop writes before counting the rest as +N, a whole number of 1 or more; unset is 3',
                ),
                plot: true,
              },
              encoding: ConfigurationSchema(
                'GraphLoopLabelsEncoding',
                {
                  color: ConfigurationSchema(
                    'GraphLoopLabelsColor',
                    {
                      value: {
                        type: 'maybeColor',
                        description:
                          'a CSS colour the loops’ names are written in',
                      },
                      field: enumSlot(
                        'GraphLoopLabelsColorField',
                        ROW_FIELDS,
                        'writes the names in the colour the nodes take by this field that only walks of the loop’s one value of it step on',
                      ),
                    },
                    {
                      shorthand: 'field',
                      writes: 'whole',
                      plot: true,
                      closed: true,
                    },
                  ),
                },
                encodingOptions,
              ),
            },
            {
              ...partOptions,
              preProcessSnapshot: withoutRefused('GraphLoopLabels', {
                max: BOUNDS.count,
              }),
            },
          ),
          reference: ConfigurationSchema(
            'GraphReferenceLabel',
            {
              field: enumSlot(
                'GraphReferenceLabelField',
                REFERENCE_LABEL_FIELDS,
                'names the reference in the key by its sample or by its walk, and under threads.mark line the reference strip’s band, by default by its sample alone; stated beside value, it is refused',
              ),
              value: {
                type: 'maybeString',
                description:
                  'the reference’s name in the key, such as hg38 chr6, and under threads.mark line at the left end of the reference strip’s band, as each lifted walk’s label is written on its line',
                plot: true,
              },
            },
            partOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * one section per value of a field: a node layout draws a panel per
       * `walk` or `sample`, and walk rows stack into a section per value of
       * a sample table column, as `{ field, sort, columns }`
       */
      facet: graphFacetConfigSchema,
      /**
       * #slot
       * the key: `placement` `corner`, a strip at the track's bottom right,
       * with the drawing the track's whole width above it; `column`, a column
       * of its own at the track's right edge, which a drawing on the linear
       * view's own bp, or over a whole sequence drawn from the coarse tier,
       * takes as `corner`; or `overlay`, at its top right; `show: false`
       * draws none; `compact` lays it in two lines where it can, and
       * `counts: false` leaves the counts out of it
       */
      legend: ConfigurationSchema(
        'GraphLegend',
        {
          show: {
            type: 'boolean',
            defaultValue: SHOWN.legend,
            description: 'draws the key',
            plot: true,
          },
          placement: {
            type: 'stringEnum',
            model: types.enumeration('GraphLegendPlacement', [
              ...LEGEND_PLACEMENTS,
            ]),
            defaultValue: TRACK_KEY_PLACEMENT,
            description: 'corner, column or overlay',
            plot: true,
          },
          compact: {
            type: 'boolean',
            defaultValue: GRAPH_DEFAULTS.legend.compact,
            description:
              'lays the key in two lines where it can; the track keeps it for the tools that share its spec and does not draw it',
            plot: true,
          },
          counts: {
            type: 'boolean',
            defaultValue: GRAPH_DEFAULTS.legend.counts,
            description:
              'keys counts: a lifted thread’s count line, the width entry and the count of folded sites',
            plot: true,
          },
        },
        partOptions,
      ),
      /**
       * #slot
       * what the pointer lights: `nodes` lightens a hovered node, or a skip
       * a fold to threads keeps for a deletion, and bands its span on the
       * view; `everything` also lights every other edge, and the node at the
       * view's pointer bp
       */
      hover: {
        type: 'stringEnum',
        model: types.enumeration('GraphHover', [...HOVERS]),
        defaultValue: 'nodes',
        description: 'off, nodes or everything',
      },
      /**
       * #slot
       * how much of the graph a drawing that follows the view's window draws:
       * `fetched`, the whole stretch fetched around the view, its colour ramp
       * and key over that stretch; or `view`, only what branches inside the
       * view, with lengths, gene pins, the colour ramp and the key's range
       * over the view
       */
      extent: {
        type: 'stringEnum',
        model: types.enumeration('GraphExtent', [...EXTENTS]),
        defaultValue: 'fetched',
        description: 'fetched or view',
      },
      /**
       * #slot
       * what a force drawing sized `fit` is scaled to: `view`, the reference
       * in view and what touches it, the scale following the view; or `cut`,
       * the whole stretch fetched, at one scale while the view pans inside
       * it. Tracks sized `fixed` or `grow`, facet panels and a view of
       * several regions always draw as `cut`
       */
      frame: {
        type: 'stringEnum',
        model: types.enumeration('GraphFrame', [
          ...FRAMES.filter(frame => frame !== 'drawing'),
        ]),
        defaultValue: 'view',
        description: 'view or cut',
      },
      ...trackHeightConfigSchemaFields({
        // 80 px of it for the key along its foot: at 520, and at 560, LPA lost
        // the lengths of its 22.2 and 5.5 kb deletions, which a key in a column
        // left room for
        defaultHeight: 600,
        height: 'the height of the track the graph is drawn in',
      }),
      ...heightModeConfigSchemaFields({
        heightMode:
          "how a force drawing the view's window places meets the track's height: `fit` scales the graph to the track as `frame` says, and what hangs off the reference by one end may run past the top or bottom; `grow` fits the whole stretch fetched around the view into `growMaxHeight` and grows the track to hold it; `fixed` scales only the reference the window shows to the track's height and holds it whole, and the rest may run past the track's edges",
        growMaxHeight: 'the tallest `grow` makes the track, in px',
        defaultHeightMode: DEFAULT_TRACK_FIT,
      }),
    },
    {
      explicitlyTyped: true,
      explicitIdentifier: 'displayId',
      preProcessSnapshot: snap =>
        readList(readList(snap, 'transform'), 'walks'),
    },
  )
}

export type LinearGraphDisplayConfigModel = ReturnType<
  typeof configSchemaFactory
>
