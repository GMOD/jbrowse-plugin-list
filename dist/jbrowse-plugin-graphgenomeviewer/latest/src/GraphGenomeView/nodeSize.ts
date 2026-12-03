import { isRecord } from '../isRecord'

import type { EdgeWidth } from '@jbrowse/bandage-core/edgeWidths'
import type { NodeWidth } from '@jbrowse/bandage-core/nodeWidths'

// The mark thickness as a config or session writes it: a px number draws every
// node that thick; `{ field: 'walks', value }` draws a node as thick as the
// passes the walks make through it, the most passes in the graph `value` px;
// `{ field: 'depth', value }` thickens a node the more paths carry it, around
// `value` px; `{ field: 'frequency', value }` draws it as wide as the share of
// haplotypes through it, `value` px at 100%; `links: 'walks'` draws a link as
// thick as the passes along it, on the scale nodes by walks are drawn on.
// Unset is nodes and links by walks around 6, which a graph without walks
// draws by depth.
export type NodeSize =
  | number
  | {
      field?: 'walks' | 'depth' | 'frequency'
      value?: number
      links?: 'walks'
    }

const DEFAULT_PX = 6

export const DEFAULT_NODE_SIZE: NodeSize = {
  field: 'walks',
  value: DEFAULT_PX,
  links: 'walks',
}

// Whether `size` states nothing but the default, as a config left alone does
export const sizeUnstated = (size: unknown) =>
  size === undefined ||
  JSON.stringify(nodeSizeOf(size)) ===
    JSON.stringify(nodeSizeOf(DEFAULT_NODE_SIZE))

export interface MarkSize {
  width: NodeWidth
  px: number
  links: EdgeWidth
}

export function nodeSizeOf(size: unknown): MarkSize {
  return typeof size === 'number'
    ? { width: 'uniform', px: size, links: 'uniform' }
    : isRecord(size)
      ? {
          width:
            size.field === 'walks' ||
            size.field === 'depth' ||
            size.field === 'frequency'
              ? size.field
              : 'uniform',
          px: typeof size.value === 'number' ? size.value : DEFAULT_PX,
          links: size.links === 'walks' ? 'walks' : 'uniform',
        }
      : { width: 'walks', px: DEFAULT_PX, links: 'walks' }
}

export function sizeOf({ width, px, links }: MarkSize): NodeSize {
  return width === 'uniform' && links === 'uniform'
    ? px
    : {
        ...(width === 'uniform' ? {} : { field: width }),
        value: px,
        ...(links === 'walks' ? { links } : {}),
      }
}
