import { THREAD_CONTIG_THICKNESS } from '@jbrowse/bandage-core/nodeWidths'

import type { NodeSize } from './GraphGenomeView/nodeSize'

export type GraphDrawing = 'threads' | 'bandage'

export const DEFAULT_GRAPH_DRAWING: GraphDrawing = 'threads'

export const GRAPH_DRAWING_LABEL = 'Drawing'

export const GRAPH_DRAWINGS: {
  value: GraphDrawing
  name: string
  label: string
}[] = [
  {
    value: 'threads',
    name: 'Haplotype threads',
    label:
      'Haplotype threads: small differences folded into the reference, one line per route',
  },
  {
    value: 'bandage',
    name: 'Bandage graph',
    label:
      'Bandage graph: the variation graph itself, laid out as Bandage does',
  },
]

export const GRAPH_DRAWING_VALUES = GRAPH_DRAWINGS.map(option => option.value)

export const graphDrawingName = (drawing: GraphDrawing) =>
  GRAPH_DRAWINGS.find(option => option.value === drawing)?.name ?? drawing

// Bandage's thick nodes, every one as wide, where the track states no size
export const BANDAGE_NODE_SIZE: NodeSize = 12

// Haplotype threads drawn thick, as Bandage draws a node: the most walks in
// the graph this wide, where the track states no size
export const THREAD_NODE_SIZE: NodeSize = {
  field: 'walks',
  value: THREAD_CONTIG_THICKNESS,
  links: 'walks',
}
