import {
  REFERENCE_RANK,
  drawnAlongStable,
} from '@jbrowse/bandage-core/anchoredNodes'
import { strandSides, svgPath } from '@jbrowse/bandage-core/util/geometry'

import type { Graph, GraphNode, NodeSegment } from '@jbrowse/bandage-core/types'

export interface SpanRegion {
  refName: string
  start: number
  end: number
  label?: string
  color?: string
}

type Interval = readonly [number, number]

export interface HighlightMark {
  key: string
  color?: string
  labels: string[]
  intervals: ReadonlyMap<string, readonly Interval[]>
}

export interface HighlightSpan {
  key: string
  color?: string
  labels: string[]
  path: string
  labelAt: NodeSegment
}

type Side = 'start' | 'end'

interface Neighbour {
  id: string
  side: Side
}

interface GraphIndex {
  byId: ReadonlyMap<string, GraphNode>
  adjacent: ReadonlyMap<string, Neighbour[]>
}

function indexOf(graph: Graph): GraphIndex {
  const adjacent = new Map<string, Neighbour[]>()
  const link = (a: string, b: Neighbour) => {
    const list = adjacent.get(a)
    if (list) {
      list.push(b)
    } else {
      adjacent.set(a, [b])
    }
  }
  for (const edge of graph.edges) {
    const sides = strandSides(edge)
    link(edge.from, { id: edge.to, side: sides.to })
    link(edge.to, { id: edge.from, side: sides.from })
  }
  return { byId: new Map(graph.nodes.map(n => [n.id, n])), adjacent }
}

function regionFraction(node: GraphNode, region: SpanRegion) {
  const stable = node.stable
  const overlaps =
    stable?.refName === region.refName &&
    node.length > 0 &&
    stable.start < region.end &&
    stable.start + node.length > region.start
  if (overlaps) {
    const from = Math.max(0, (region.start - stable.start) / node.length)
    const to = Math.min(1, (region.end - stable.start) / node.length)
    const fraction: Interval = drawnAlongStable({ ...node, stable })
      ? [from, to]
      : [1 - to, 1 - from]
    return fraction
  }
  return undefined
}

// The bp on the reference where an edge meets a node at one of its sides
function sideBp(node: GraphNode | undefined, side: Side) {
  const stable = node?.stable
  return stable
    ? (side === 'end') === drawnAlongStable({ ...node, stable })
      ? stable.start + node.length
      : stable.start
    : undefined
}

// A run of unmarked nodes is nested in the region when it holds no reference
// node, reaches nothing already ruled out, and meets the marked nodes at two
// or more edges, each at a bp inside the region; a tip off one side is not
function nestedNodes(
  { byId, adjacent }: GraphIndex,
  marked: ReadonlyMap<string, Interval>,
  region: SpanRegion,
) {
  const settled = new Set<string>()
  const nested: string[] = []
  for (const markedId of marked.keys()) {
    for (const start of adjacent.get(markedId) ?? []) {
      if (!marked.has(start.id) && !settled.has(start.id)) {
        const run = new Set([start.id])
        const stack = [start.id]
        let ruledOut = false
        let attachments = 0
        settled.add(start.id)
        for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
          ruledOut ||= byId.get(id)?.stable?.rank === REFERENCE_RANK
          for (const next of adjacent.get(id) ?? []) {
            if (marked.has(next.id)) {
              const bp = sideBp(byId.get(next.id), next.side)
              attachments += 1
              ruledOut ||=
                bp === undefined || bp < region.start || bp > region.end
            } else if (!run.has(next.id)) {
              if (settled.has(next.id)) {
                ruledOut = true
              } else if (byId.has(next.id) && !ruledOut) {
                settled.add(next.id)
                run.add(next.id)
                stack.push(next.id)
              }
            }
          }
        }
        if (!ruledOut && attachments >= 2) {
          for (const id of run) {
            nested.push(id)
          }
        }
      }
    }
  }
  return nested
}

function markedNodes(graph: Graph, index: GraphIndex, region: SpanRegion) {
  const marked = new Map<string, Interval>()
  for (const node of graph.nodes) {
    const fraction = regionFraction(node, region)
    if (fraction) {
      marked.set(node.id, fraction)
    }
  }
  if (marked.size > 0) {
    for (const id of nestedNodes(index, marked, region)) {
      marked.set(id, [0, 1])
    }
  }
  return marked
}

const meets = (a: Interval, b: Interval) => a[0] <= b[1] && b[0] <= a[1]

function sharesStretch(
  a: ReadonlyMap<string, readonly Interval[]>,
  b: ReadonlyMap<string, readonly Interval[]>,
) {
  return [...a].some(([id, intervals]) =>
    intervals.some(i => b.get(id)?.some(j => meets(i, j))),
  )
}

function unionOf(intervals: readonly Interval[]) {
  const out: [number, number][] = []
  for (const [from, to] of [...intervals].sort((a, b) => a[0] - b[0])) {
    const last = out.at(-1)
    if (last && from <= last[1]) {
      last[1] = Math.max(last[1], to)
    } else {
      out.push([from, to])
    }
  }
  return out
}

const abut = (a: SpanRegion, b: SpanRegion) =>
  a.refName === b.refName && a.start <= b.end && b.start <= a.end

interface Group {
  regions: SpanRegion[]
  marks: Map<string, Interval[]>
}

// Regions that overlap or abut, or whose marks share a stretch of any node,
// make one group, so two highlights over one node draw one mark rather than
// two stacked
function mergedGroups(marked: readonly Group[]) {
  let groups: Group[] = []
  for (const own of marked) {
    const touching = groups.filter(
      g =>
        sharesStretch(g.marks, own.marks) ||
        g.regions.some(r => own.regions.some(o => abut(r, o))),
    )
    const merged: Group = {
      regions: [...touching, own].flatMap(g => g.regions),
      marks: new Map(),
    }
    for (const g of [...touching, own]) {
      for (const [id, intervals] of g.marks) {
        merged.marks.set(
          id,
          unionOf([...(merged.marks.get(id) ?? []), ...intervals]),
        )
      }
    }
    groups = [...groups.filter(g => !touching.includes(g)), merged]
  }
  return groups
}

const regionKey = (r: SpanRegion) => `${r.refName}:${r.start}-${r.end}`

// Which stretch of which node each highlight marks, read off the graph alone,
// so a frame that only moves the nodes does not walk the graph again
export function highlightMarks(
  graph: Graph,
  regions: readonly SpanRegion[],
): HighlightMark[] {
  const shown = regions.filter(r => r.end > r.start)
  const index = shown.length > 0 ? indexOf(graph) : undefined
  const groups = index
    ? shown.flatMap(region => {
        const marks = markedNodes(graph, index, region)
        return marks.size > 0
          ? [
              {
                regions: [region],
                marks: new Map([...marks].map(([id, i]) => [id, [i]])),
              },
            ]
          : []
      })
    : []
  return mergedGroups(groups).map(({ regions, marks }) => ({
    key: regions.map(regionKey).join(' '),
    color: regions[0]?.color,
    labels: [...new Set(regions.flatMap(r => (r.label ? [r.label] : [])))],
    intervals: marks,
  }))
}

function steps(line: readonly NodeSegment[]) {
  return line.flatMap((b, i) => {
    const a = line[i - 1]
    return a ? [{ a, b, length: Math.hypot(b.x - a.x, b.y - a.y) }] : []
  })
}

// The part of a drawn line between two fractions of its length
export function sliceLine(
  line: readonly NodeSegment[],
  [from, to]: Interval,
): NodeSegment[] {
  const parts = steps(line)
  const total = parts.reduce((sum, s) => sum + s.length, 0)
  const start = from * total
  const end = to * total
  const out: NodeSegment[] = []
  let walked = 0
  for (const { a, b, length } of parts) {
    const at = (d: number) => {
      const t = length === 0 ? 0 : (d - walked) / length
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
    }
    if (walked + length >= start && walked <= end) {
      if (out.length === 0) {
        out.push(at(Math.max(start, walked)))
      }
      out.push(at(Math.min(end, walked + length)))
    }
    walked += length
  }
  return total === 0 || (from <= 0 && to >= 1) ? [...line] : out
}

export function highlightPaths(
  marks: readonly HighlightMark[],
  positions: Readonly<Record<string, NodeSegment[]>>,
  hidden: ReadonlySet<string>,
): HighlightSpan[] {
  return marks.flatMap(({ key, color, labels, intervals }) => {
    const parts: string[] = []
    let minX = Infinity
    let maxX = -Infinity
    let minY = Infinity
    for (const [id, stretches] of intervals) {
      const line = positions[id]
      if (line?.length && !hidden.has(id)) {
        for (const interval of stretches) {
          const slice =
            interval[0] <= 0 && interval[1] >= 1
              ? line
              : sliceLine(line, interval)
          const drawn = slice.length === 1 ? [...slice, ...slice] : slice
          parts.push(svgPath(drawn))
          for (const p of drawn) {
            minX = Math.min(minX, p.x)
            maxX = Math.max(maxX, p.x)
            minY = Math.min(minY, p.y)
          }
        }
      }
    }
    return parts.length === 0
      ? []
      : [
          {
            key,
            color,
            labels,
            path: parts.join(''),
            labelAt: { x: (minX + maxX) / 2, y: minY },
          },
        ]
  })
}
