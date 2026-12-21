import { BUBBLE_SPREAD_VALUES } from '@jbrowse/bandage-core/bubbleSpreads'
import { readGraphSpec } from '@jbrowse/bandage-core/grammar/read'
import {
  DATA_LINKS,
  DELETION_WIDTH_FIELDS,
  EXTENTS,
  FRAMES,
  HOVERS,
  LAYOUT_TABLES,
  LEGEND_PLACEMENTS,
  LINK_COLOR_FIELDS,
  LINK_NUMBER_FIELDS,
  NODE_COLOR_FIELDS,
  NODE_NUMBER_FIELDS,
  NODE_WIDTH_FIELDS,
  ROW_SORTS,
  SITE_LIGHTNESS_FIELDS,
  SITE_WIDTH_FIELDS,
  STATS,
  THREAD_FIELDS,
  THREAD_WIDTH_SCALES,
  TUBE_SORTS,
} from '@jbrowse/bandage-core/grammar/spec'
import { LAYOUT_ENGINE_VALUES } from '@jbrowse/bandage-core/layoutEngines'
import { LAYOUT_MODE_VALUES } from '@jbrowse/bandage-core/layoutModes'
import { DEFAULT_TRACK_FIT } from '@jbrowse/bandage-core/trackFit'
import { ConfigurationSchema, refuseOnWrite } from '@jbrowse/core/configuration'
import { encodingOptions } from '@jbrowse/display-kit/colorConfigSchema'
import { heightModeConfigSchemaFields } from '@jbrowse/display-kit/heightModeConfigSchemaFields'
import { trackHeightConfigSchemaFields } from '@jbrowse/display-kit/trackHeightConfigSchemaFields'
import { types } from '@jbrowse/mobx-state-tree'

import { THREADS } from '../graphSpec/hostSpec'
import {
  BOUNDS,
  SHOWN,
  boundedSlot,
  colorChannelSchema,
  enumSlot,
  numberChannelSchema,
  partOptions,
  shownSchema,
  withoutRefused,
} from '../graphSpec/partSchemas'
import { graphFacetConfigSchema } from './graphFacetConfigSchema'

import type { Unabridged } from '../hollowWalks'

// The engine a track draws force with where its config names none (ADR-048)
export const TRACK_ENGINE = 'stress'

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
       * or `anchored`, whose x is reference bp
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
       * sites
       * ```js
       * { transform: [] }
       * { transform: [{ type: 'fold', threshold: 'auto', sites: 'open' }] }
       * ```
       */
      transform: {
        type: 'frozen',
        defaultValue: [THREADS],
        description: 'fold, merge and unstrand steps, in that order',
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
       * own; `limits.nodes` and `limits.bp`, the caps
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
       * `value`. `opacity` fades by `lifted`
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
            },
            encodingOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * the links: `show`, and `encoding.strokeWidth` by `depth` (on the
       * scale nodes by walks are drawn on) or a px `value`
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
       * reference segments at their bp, over a drawing in its own
       * coordinates
       */
      strip: shownSchema(
        'GraphStrip',
        'draws the reference strip over a drawing in its own coordinates',
        SHOWN.strip,
      ),
      /**
       * #slot
       * the session's genes, exons along the nodes that carry them, read
       * from `data.track`, or the assembly's annotation track where unset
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
       * it, on a `log` or `linear` scale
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
                { scales: THREAD_WIDTH_SCALES },
              ),
            },
            encodingOptions,
          ),
        },
        partOptions,
      ),
      /**
       * #slot
       * a tube map's tubes: `stat: 'route'` draws a tube per route the
       * haplotypes take, `sort: 'route'` a tube per haplotype grouped by
       * route, `encoding.color.field` a sample table column colouring
       * them, the reference charcoal, and `arrows` where a walk runs a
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
       * `scale.scheme`
       * ```js
       * { walks: [{ name: 'GRCh38#0#chr6' }, { name: 'HG00133#1#CM090045.1' }] }
       * ```
       */
      walks: {
        type: 'frozen',
        defaultValue: [],
        description: 'the walks lifted, each { name, encoding, passes }',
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
       * `repeats.show` names a collapsed site by its repeat family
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
       * the key: `placement` `column`, a column of its own at the track's
       * right edge, or `overlay`, at its top right with no column; `show:
       * false` draws none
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
            defaultValue: 'column',
            description: 'column or overlay',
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
       * it. Tracks sized `fixed` or `grow`, facet panels, a reversed region
       * and a view of several regions always draw as `cut`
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
        defaultHeight: 520,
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
