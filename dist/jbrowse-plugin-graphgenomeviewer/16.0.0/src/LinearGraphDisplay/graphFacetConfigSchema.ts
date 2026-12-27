import { ConfigurationSchema } from '@jbrowse/core/configuration'

import { BOUNDS, boundedSlot, withoutRefused } from '../graphSpec/partSchemas'

/**
 * #config GraphFacet
 * The graph display's `facet`, as the graph grammar's: a `field`, the
 * `sort` its sections lead with, and the `columns` a node layout's panels
 * wrap at. An object always, as every host of the grammar writes it.
 *
 * #example
 * ```js
 * { type: 'LinearGraphDisplay', facet: { field: 'walk', columns: 3 } }
 * ```
 */
export const graphFacetConfigSchema = ConfigurationSchema(
  'GraphFacet',
  {
    /**
     * #slot field
     * `walk` or `sample` for a panel each under a node layout, or a sample
     * table column walk rows stack a section per value of
     */
    field: {
      type: 'maybeString',
      description: 'walk, sample, or a sample table column',
      plot: true,
    },
    /**
     * #slot sort
     * The values whose sections come first, in order
     */
    sort: {
      type: 'stringArray',
      defaultValue: [],
      description: 'values whose sections come first, in order',
      plot: true,
    },
    /**
     * #slot columns
     * Panels per row of a node layout's grid, a whole number; unset fits them
     * to the track.
     */
    columns: {
      ...boundedSlot(
        'GraphFacetColumns',
        BOUNDS.count,
        "panels per row of a node layout's grid, a whole number; unset fits them",
      ),
      plot: true,
    },
  },
  {
    writes: { keyedBy: 'field', keyed: ['sort'] },
    preProcessSnapshot: withoutRefused('GraphFacet', {
      columns: BOUNDS.count,
    }),
    plot: true,
    closed: true,
  },
)
