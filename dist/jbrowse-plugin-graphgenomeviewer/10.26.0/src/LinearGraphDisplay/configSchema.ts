import { LAYOUT_ENGINE_VALUES } from '@jbrowse/bandage-core/layoutEngines'
import { LAYOUT_MODE_VALUES } from '@jbrowse/bandage-core/layoutModes'
import { DEFAULT_TRACK_FIT } from '@jbrowse/bandage-core/trackFit'
import { ConfigurationSchema } from '@jbrowse/core/configuration'
import { heightModeConfigSchemaFields } from '@jbrowse/display-kit/heightModeConfigSchemaFields'
import { trackHeightConfigSchemaFields } from '@jbrowse/display-kit/trackHeightConfigSchemaFields'

import { graphFacetConfigSchema } from './graphFacetConfigSchema'
import { DEFAULT_EXTENT, EXTENT_VALUES } from '../GraphGenomeView/extent'
import { DEFAULT_FRAME, FRAME_VALUES } from '../GraphGenomeView/frame'
import { HOVER_HIGHLIGHT_VALUES } from '../GraphGenomeView/hoverHighlight'
import {
  DEFAULT_KEY_PLACEMENT,
  KEY_PLACEMENT_VALUES,
} from '../GraphGenomeView/keyPlacement'
import { lenientSlotEnum } from '../GraphGenomeView/lenientEnum'
import { DEFAULT_NODE_SIZE } from '../GraphGenomeView/nodeSize'
import { DEFAULT_GRAPH_DRAWING, GRAPH_DRAWING_VALUES } from '../graphDrawing'
import { DEFAULT_LINE_ENDS, LINE_ENDS_VALUES } from '../lineEnds'
import { DEFAULT_LINKS_DRAWN, LINKS_DRAWN_VALUES } from '../linksDrawn'
import { DEFAULT_SITES, SITES_VALUES } from '../sitesDrawn'

/**
 * #config LinearGraphDisplay
 * The graph drawn as a track of the linear genome view. A layout whose x is
 * reference bp draws under the view's coordinates and re-cuts as the view
 * moves; force, ordered and walk rows draw in their own coordinates, fitted to
 * the track.
 */
export function configSchemaFactory() {
  return ConfigurationSchema(
    'LinearGraphDisplay',
    {
      /**
       * #slot
       * the layout the track opens in: `force`, which `layoutEngine` draws,
       * or `auto` for the anchored layout, whose x is reference bp
       */
      layoutMode: {
        type: 'stringEnum',
        model: lenientSlotEnum(LAYOUT_MODE_VALUES, 'force'),
        defaultValue: 'force',
      },
      /**
       * #slot
       * the engine that draws `force`: Bandage's `fmmm`, or `stress`, which
       * holds the reference straight and keeps a re-cut's drawing in place
       * (ADR-044)
       */
      layoutEngine: {
        type: 'stringEnum',
        model: lenientSlotEnum(LAYOUT_ENGINE_VALUES, 'fmmm'),
        defaultValue: 'fmmm',
      },
      /**
       * #slot
       * the channels the nodes are painted through, as core's `encoding`.
       * `color` is `{ value: 'grey' }` or `{ value: 'uniform' }`, or the
       * `field` nodes are colored by, `depth`, `length`, `rank`, `position` or
       * `id` (`scale: { type: 'ordinal' }` or `scale: { scheme: 'rainbow' }`).
       * `scale.domainMin` and `scale.domainMax` span the position ramp. `{}`
       * colors an anchored graph by position. `site` is how a collapsed
       * site's band is drawn, bandage-core's site encoding: `thickness` by
       * `reaching` (the default) or `haplotypes`, `lightness` by `reaching`,
       * and `ticks` by `lengths`.
       * ```js
       * { encoding: { color: { field: 'depth' } } }
       * { encoding: { site: { thickness: { field: 'haplotypes' }, lightness: { field: 'reaching' } } } }
       * ```
       */
      encoding: {
        type: 'frozen',
        defaultValue: {},
        plot: true,
      },
      /**
       * #slot
       * the node thickness: a px number draws every node that thick;
       * `{ field: 'walks', value }` draws a node as thick as the passes the
       * walks make through it, the most passes in the graph `value` px;
       * `{ field: 'depth', value }` thickens a node the more paths carry it,
       * around `value` px; `{ field: 'frequency', value }` draws it as wide as
       * the share of haplotypes through it, `value` px at 100%; `links:
       * 'walks'` draws a link as thick as the passes along it, on the scale
       * nodes by walks are drawn on. Nodes by walks draw by depth in a graph
       * without walks
       */
      size: {
        type: 'frozen',
        defaultValue: DEFAULT_NODE_SIZE,
        plot: true,
      },
      /**
       * #slot
       * what the drawing adds over its nodes and edges, stated as changes to
       * the defaults: `paths`, `bubbles`, `walkStrip`, `walkRibbons` and
       * `smallSites` are off, `deletions`, `genes` and `referenceStrip` on
       * ```js
       * { layers: { bubbles: true, genes: false } }
       * ```
       */
      layers: {
        type: 'frozen',
        defaultValue: {},
        plot: true,
      },
      /**
       * #slot
       * one section per value of a field: a node layout draws a panel per
       * `walk` or `sample`, and walk rows stack into a section per value of
       * a sample table column. A bare field, or `{ field, sort, columns }`
       */
      facet: graphFacetConfigSchema,
      /**
       * #slot
       * the rows walk rows draw: `{ kept: [...] }` names the samples, or
       * `sample#haplotype` haplotypes, shown; `{ kept: 'lifted' }` shows the
       * haplotypes of the lifted walks
       */
      rows: {
        type: 'frozen',
        defaultValue: {},
        plot: true,
      },
      /**
       * #slot
       * the walks highlighted, as the track's Haplotypes list sets them: each
       * is lifted out of the drawing as a lane of its own and the rest fade.
       * A walk's `color` takes a `field` (`progress`, `walk`, `reference` or
       * `pass`) and a `scheme` (`grey`, `blue`, `red`, `purple`, `green`,
       * `orange` or `rainbow`)
       * ```js
       * { walks: [{ walk: 'GRCh38#0#chr6' }, { walk: 'HG00133#1#CM090045.1' }] }
       * ```
       */
      walks: {
        type: 'frozen',
        defaultValue: [],
        plot: true,
      },
      /**
       * #slot
       * what the pointer lights: `nodes` lightens a hovered node and bands its
       * span on the view; `everything` also lights edges, and the node at the
       * view's pointer bp
       */
      hover: {
        type: 'stringEnum',
        model: lenientSlotEnum(HOVER_HIGHLIGHT_VALUES, 'nodes'),
        defaultValue: 'nodes',
      },
      /**
       * #slot
       * how a line ends whose sequence goes on outside the loaded region:
       * `tip`, a small arrow tip in the line's colour, drawn only where the
       * loaded data shows the sequence goes on; `stop`, no mark
       */
      lineEnds: {
        type: 'stringEnum',
        model: lenientSlotEnum(LINE_ENDS_VALUES, DEFAULT_LINE_ENDS),
        defaultValue: DEFAULT_LINE_ENDS,
      },
      /**
       * #slot
       * the links a cut of a walk file draws: `walked`, those the haplotypes
       * shown walk, or `between`, also those any other haplotype in the file
       * takes between the nodes shown. Walk rows draw no links
       */
      links: {
        type: 'stringEnum',
        model: lenientSlotEnum(LINKS_DRAWN_VALUES, DEFAULT_LINKS_DRAWN),
        defaultValue: DEFAULT_LINKS_DRAWN,
      },
      /**
       * #slot
       * what a layout that draws nodes draws of a walk file: `threads`, the
       * differences too small for the zoom folded into the reference and one
       * line per route the haplotypes take; or `bandage`, the variation graph
       * itself as Bandage draws it, every node at 12 px where `size` is left
       * at its default, cut from only the stretch around the view
       */
      drawing: {
        type: 'stringEnum',
        model: lenientSlotEnum(GRAPH_DRAWING_VALUES, DEFAULT_GRAPH_DRAWING),
        defaultValue: DEFAULT_GRAPH_DRAWING,
      },
      /**
       * #slot
       * how a fold to threads draws the alleles of one site, where its
       * haplotypes leave and rejoin the reference: `collapsed`, one band at
       * the longest, as thick at each point as the haplotypes at least that
       * long, with a tick at each length; or `open`, a node for each run of
       * lengths within the fold's threshold of each other
       */
      sites: {
        type: 'stringEnum',
        model: lenientSlotEnum(SITES_VALUES, DEFAULT_SITES),
        defaultValue: DEFAULT_SITES,
      },
      /**
       * #slot
       * where the key goes: `column`, a column of its own at the track's
       * right edge, the drawing fitted beside it; `overlay`, at the track's
       * top right with no column, so a drawing that follows the view's
       * window spans the track edge to edge under the tracks above it, and
       * sits below the key where the track is tall enough for both; or
       * `hidden`
       */
      key: {
        type: 'stringEnum',
        model: lenientSlotEnum(KEY_PLACEMENT_VALUES, DEFAULT_KEY_PLACEMENT),
        defaultValue: DEFAULT_KEY_PLACEMENT,
      },
      /**
       * #slot
       * how much of the graph a drawing that follows the view's window draws:
       * `fetched`, the whole stretch fetched around the view, as wide as the
       * layout needs, its colour ramp and key over that stretch; or `view`,
       * only what branches inside the view, with lengths, gene pins, the
       * colour ramp and the key's range over the view. `view` suits a still
       * picture: during a pan it redraws in steps as the view settles
       */
      extent: {
        type: 'stringEnum',
        model: lenientSlotEnum(EXTENT_VALUES, DEFAULT_EXTENT),
        defaultValue: DEFAULT_EXTENT,
      },
      /**
       * #slot
       * what a force drawing sized `fit` is scaled to. `view`: the reference
       * in view, and every variant and link whose place on the reference
       * touches the view, fit the track whole, together with some of the
       * graph on either side of the view, more of it the nearer it lies; the
       * scale changes smoothly as the view pans and zooms, and the rest runs
       * on past the track's edges. `cut`: the whole stretch fetched around
       * the view fits the track's height, at one scale while the view pans
       * inside it. Tracks sized `fixed` or `grow`, facet panels, a reversed
       * region and a view of several regions always draw as `cut`
       */
      frame: {
        type: 'stringEnum',
        model: lenientSlotEnum(FRAME_VALUES, DEFAULT_FRAME),
        defaultValue: DEFAULT_FRAME,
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
      misnamed: { walkLayers: 'walks' },
    },
  )
}

export type LinearGraphDisplayConfigModel = ReturnType<
  typeof configSchemaFactory
>
