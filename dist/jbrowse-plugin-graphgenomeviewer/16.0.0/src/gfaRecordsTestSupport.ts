import { parseGfa, segmentName } from '@gmod/gfa'

import type { TagColumn } from '@gmod/gfa'

function valueAt(column: TagColumn | undefined, row: number) {
  const number = column?.type === 'number' ? column.values[row]! : Number.NaN
  return column?.type === 'string'
    ? column.values[column.codes[row]!]
    : Number.isNaN(number)
      ? undefined
      : number
}

/**
 * A GFA's segments, in the order of their S lines, with the tags asked for,
 * and its links by segment name: what a producer wrote, before a drawing
 * reads any of it
 */
export function gfaRecords(text: string, tags: readonly string[] = []) {
  const gfa = parseGfa(text, { segmentTags: tags })
  const name = (row: number) => segmentName(gfa, row)
  return {
    nodes: Array.from(gfa.segments.declarations, row => ({
      id: name(row),
      length: gfa.segments.lengths[row]!,
      tags: Object.fromEntries(
        tags.map(tag => [tag, valueAt(gfa.segments.tags[tag], row)]),
      ),
    })),
    links: Array.from(gfa.links.from, (from, k) => ({
      source: name(from),
      target: name(gfa.links.to[k]!),
    })),
  }
}
