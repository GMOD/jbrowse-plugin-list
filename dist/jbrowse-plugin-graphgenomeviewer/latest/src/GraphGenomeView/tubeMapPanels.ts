import { parsePanSN } from '@jbrowse/bandage-core/alleleProjection/projectAlleles'
import { formatBp } from '@jbrowse/bandage-core/graphLabels'
import { referenceWalkName } from '@jbrowse/bandage-core/layout/walkRows'
import { panSNHaplotype, panSNSample } from '@jbrowse/bandage-core/pansn'
import { pathOrigin } from '@jbrowse/bandage-core/pathAnchoring'
import { referenceBoxes } from '@jbrowse/bandage-core/tubeMap/axis'
import { drawTubeMapHighlight } from '@jbrowse/bandage-core/tubeMap/draw'
import { walksThrough } from '@jbrowse/bandage-core/walksThrough'
import { groupKeyComparator } from '@jbrowse/core/util/groupKeys'

import { columnValueOf, groupsByColumn, plural } from './walkRowGroups'

import type { SampleRow } from './walkRowGroups'
import type { FacetBy } from '@jbrowse/bandage-core/facetGrid'
import type { TubeMapDrawing } from '@jbrowse/bandage-core/layout/tubeMapLayout'
import type { TubeMapPicture } from '@jbrowse/bandage-core/tubeMap/draw'
import type { TubeMapTransform } from '@jbrowse/bandage-core/tubeMap/frame'
import type {
  Graph,
  GraphNode,
  LayoutResult,
} from '@jbrowse/bandage-core/types'

// A tube map split into small multiples: a panel per sample, or per walk, each
// the reference and that group's walks laid out alone, stacked down the pane.
// On the reference axis every panel's columns sit at their bp, so a box lines
// up across the panels and with the linear view's tracks.

// px above each panel, which its title takes
export const PANEL_GAP = 28
export const PANEL_REFERENCE_TUBE = '#4d4d4d'
export const PANEL_TUBE = '#5b8cc4'
export const PANEL_TUBES = [PANEL_TUBE, '#82abd9']
// greys beside boxes tinted by the node scheme, so no tube shares a box's hue
export const TINTED_TUBES = ['#8c8c8c', '#adadad']
export const PANEL_TITLE_FONT = '12px sans-serif'

export const TUBE_MAP_PANELS: { field: '' | FacetBy; label: string }[] = [
  { field: '', label: 'None' },
  { field: 'sample', label: 'A panel per sample' },
  { field: 'walk', label: 'A panel per haplotype' },
]

// How the walks split: by sample or walk, the groups the sort names first
// and the rest in the graph's order, or by a sample table column, its values
// in the order a JBrowse Group by sorts them
export type TubeMapPanelSplit =
  | { by: FacetBy; sort?: readonly string[] }
  | { by: 'column'; field: string; table: SampleRow[]; sort?: string[] }

export interface TubeMapPanelGroup {
  key: string
  // the graph's own path names, pieces of one walk included
  paths: string[]
  // a column's value names a group of samples, and says how many
  label?: string
}

export interface TubeMapPanel extends TubeMapPanelGroup {
  result: LayoutResult & { tubeMap: TubeMapDrawing }
  // where the panel's drawing starts down the stack, in tube px
  top: number
  height: number
}

// a pane's layout: a tube map split into panels carries them, and the stack's
// extent and node positions in place of the whole map's
export type PaneLayout = LayoutResult & { tubeMapPanels?: TubeMapPanel[] }

const walkOf = (name: string) => pathOrigin(name).name

// How wide the reference's tube is. A tube's id is its walk's index among the
// graph's paths; the layout may list its tubes in any order
export function referenceTubePx({
  graph,
  layout,
}: Pick<TubeMapDrawing, 'graph' | 'layout'>) {
  const name = referenceWalkName(graph)
  const id = graph.paths?.findIndex(p => walkOf(p.name) === name)
  return (layout.tracks.find(t => t.id === id) ?? layout.tracks[0])?.width
}

// A tube coloured by its role where no key could name a hue per walk: the
// reference charcoal and the haplotypes blue, or grey beside tinted boxes,
// neighbours alternating two shades so each stays countable in a bundle
export function roleTubeColors(
  paths: readonly { name: string }[],
  reference: string | undefined,
  tubes = PANEL_TUBES,
) {
  let haplotype = 0
  return paths.map(p =>
    walkOf(p.name) === reference
      ? PANEL_REFERENCE_TUBE
      : tubes[haplotype++ % tubes.length]!,
  )
}

// a categorical palette for a column's values, a hue each in sorted order
const VALUE_TUBES = [
  '#4e79a7',
  '#f28e2b',
  '#59a14f',
  '#e15759',
  '#b07aa1',
  '#76b7b2',
  '#edc948',
  '#9c755f',
  '#ff9da7',
  '#bab0ac',
]
export const NO_VALUE_TUBE = '#c8c8c8'

// What `tubes.encoding.color.scale` says of a column's values
export interface ValueTubeScale {
  domain?: readonly (string | number)[]
  range?: readonly string[]
  unknown?: string
}

// Each of a column's values its hue: those `domain` lists first, in its order,
// each its `range` colour, then the rest in the order a JBrowse Group by sorts
// them, each `unknown` where that is set, else the next `range` colour past
// `domain`, then the next hue `range` lacks. A value past the palette, or none,
// is grey.
export function valueTubePalette(
  values: Iterable<string>,
  { domain = [], range = [], unknown }: ValueTubeScale = {},
) {
  const drawn = new Set(values)
  drawn.delete('')
  const paired = new Map<string, string | undefined>()
  domain.forEach((value, i) => {
    // listed twice, a value takes the last colour given it, as JBrowse's row
    // colours do
    paired.set(String(value), range[i] ?? paired.get(String(value)))
  })
  const taken = new Set(range.map(color => color.toLowerCase()))
  const hues = [
    ...range.slice(domain.length),
    ...VALUE_TUBES.filter(hue => !taken.has(hue)),
  ].values()
  const nextHue = () => hues.next().value ?? NO_VALUE_TUBE
  // a listed value no walk here has still spends its hue, so one column
  // reads in one set of colours from window to window
  const listed = [...paired].map(
    ([value, color]) => [value, color ?? nextHue()] as const,
  )
  const rest = [...drawn]
    .filter(value => !paired.has(value))
    .sort(groupKeyComparator())
    .map(
      value =>
        [
          value,
          unknown === undefined ? nextHue() : unknown || NO_VALUE_TUBE,
        ] as const,
    )
  return new Map([...listed.filter(([value]) => drawn.has(value)), ...rest])
}

// The reference charcoal and each walk, or the bundle it stands for, in its
// value's hue
export function valueTubeColors(
  paths: readonly { name: string; members?: string[] }[],
  reference: string | undefined,
  valueOf: (walk: string) => string,
  palette: ReadonlyMap<string, string>,
) {
  return paths.map(p => {
    const walk = walkOf(p.name)
    return walk === reference
      ? PANEL_REFERENCE_TUBE
      : (palette.get(valueOf(p.members?.[0] ?? walk)) ?? NO_VALUE_TUBE)
  })
}

// A PanSN walk's value in a column
export function columnKeyOf(field: string, table: SampleRow[]) {
  const valueOf = columnValueOf(field, table)
  return (walk: string) => {
    const sample = panSNSample(walk)
    return valueOf(panSNHaplotype(walk) ?? sample, sample)
  }
}

// Each non-reference walk's group
export function tubeMapPanelGroups(
  graph: Graph,
  split: TubeMapPanelSplit,
): TubeMapPanelGroup[] {
  const names = (graph.paths ?? [])
    .map(p => p.name)
    .filter(name => walkOf(name) !== graph.referencePath)
  if (split.by === 'column') {
    const keyOf = columnKeyOf(split.field, split.table)
    return groupsByColumn(
      names,
      name => keyOf(walkOf(name)),
      split,
      'sample',
      name => parsePanSN(walkOf(name)).sample,
    ).map(({ key, members, title }) => ({ key, paths: members, label: title }))
  }
  const keyOf =
    split.by === 'sample'
      ? (walk: string) => parsePanSN(walk).sample
      : (walk: string) => walk
  const groups = new Map<string, string[]>()
  for (const name of names) {
    const key = keyOf(walkOf(name))
    const list = groups.get(key)
    if (list) {
      list.push(name)
    } else {
      groups.set(key, [name])
    }
  }
  const sort = split.sort ?? []
  const rank = new Map(sort.map((key, i) => [key, i]))
  const listed = (key: string) => rank.get(key) ?? sort.length
  return [...groups]
    .map(([key, paths], i) => ({ key, paths, i }))
    .sort((a, b) => listed(a.key) - listed(b.key) || a.i - b.i)
    .map(({ key, paths }) => ({ key, paths }))
}

// The box a panel draws a node of the laid graph in: the node itself, or the
// merged run holding it
export function boxOf(drawing: TubeMapDrawing, node: string) {
  if (drawing.graph.nodes.some(n => n.id === node)) {
    return node
  }
  for (const [box, members] of drawing.members) {
    if (members.includes(node)) {
      return box
    }
  }
  return undefined
}

// The member of a merged run under pane x `sx`, a run drawn from `left` to
// `right` across its members' bp, so a panel's count is of the bp the pointer
// is on, not of the whole run. Undefined when no member has a span.
export function memberAt(
  members: readonly string[],
  spanOf: (id: string) => { start: number; end: number } | undefined,
  left: number,
  right: number,
  sx: number,
) {
  const spans = members.flatMap(id => {
    const span = spanOf(id)
    return span ? [{ id, ...span }] : []
  })
  if (spans.length === 0) {
    return undefined
  }
  const start = spans.reduce((min, s) => Math.min(min, s.start), Infinity)
  const end = spans.reduce((max, s) => Math.max(max, s.end), -Infinity)
  const share = right > left ? (sx - left) / (right - left) : 0
  const bp = start + Math.min(1, Math.max(0, share)) * (end - start)
  const distance = (s: { start: number; end: number }) =>
    bp < s.start ? s.start - bp : bp >= s.end ? bp - s.end + 1 : 0
  return spans.reduce((a, b) => (distance(b) < distance(a) ? b : a)).id
}

// How many of a panel's haplotypes pass `node` of the graph the panels were
// laid out from, the cut or its fold, of how many it holds, a bundle counting
// each it stands for, and one whose assembly breaks here counting once
export function panelWalksThrough(
  laid: Pick<Graph, 'paths'>,
  node: Pick<GraphNode, 'id' | 'departureVisits'>,
  panel: Pick<Graph, 'paths' | 'referencePath'>,
) {
  const haplotypeOf = (walk: string) => panSNHaplotype(walk) ?? walk
  const walks = new Set<string>()
  for (const p of panel.paths ?? []) {
    const walk = walkOf(p.name)
    if (walk !== panel.referencePath) {
      for (const member of p.members ?? [walk]) {
        walks.add(walkOf(member))
      }
    }
  }
  const here = new Set(
    walksThrough(laid, node)
      .map(w => walkOf(w.name))
      .filter(walk => walks.has(walk))
      .map(haplotypeOf),
  )
  return { here: here.size, of: new Set([...walks].map(haplotypeOf)).size }
}

const COUNT_FONT = 'bold 11px sans-serif'
const MIN_COUNT_RUN_PX = 80
const MIN_COUNT_TUBE_PX = 9

// a white edge under text, over tubes and the ticks on them
function haloed(ctx: CanvasRenderingContext2D) {
  ctx.lineJoin = 'round'
  ctx.lineWidth = 3
  ctx.strokeStyle = 'rgba(255,255,255,0.9)'
}

// Each bundle's count on its tube, along every straight run wide and tall
// enough to hold it, so the count stands where its route parts from others. A
// lone haplotype's tube shares its route with none and has no count
export function drawBundleCounts(
  ctx: CanvasRenderingContext2D,
  picture: TubeMapPicture,
  graph: Graph,
  { x, y, width }: TubeMapTransform & { width: number },
) {
  const paths = graph.paths ?? []
  if (!paths.some(p => p.members)) {
    return
  }
  const counts = new Map<number, number>()
  paths.forEach(({ name, members = [] }, i) => {
    if (walkOf(name) !== graph.referencePath && members.length > 1) {
      counts.set(i, members.length)
    }
  })
  ctx.font = COUNT_FONT
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  haloed(ctx)
  ctx.fillStyle = '#0b1f3a'
  for (const r of picture.layers[0]?.rects ?? []) {
    const n = counts.get(r.id)
    const left = Math.max(0, x(r.x0))
    const right = Math.min(width, x(r.x1))
    const top = y(r.y0)
    const bottom = y(r.y1)
    if (
      n !== undefined &&
      right - left >= MIN_COUNT_RUN_PX &&
      bottom - top >= MIN_COUNT_TUBE_PX
    ) {
      ctx.strokeText(`×${n}`, left + 4, (top + bottom) / 2)
      ctx.fillText(`×${n}`, left + 4, (top + bottom) / 2)
    }
  }
}

const LENGTH_FONT = '10px sans-serif'
const LENGTH_GAP_PX = 6
// a box this wide at the ruler's scale is one a reader would look for there
const MIN_TRUE_PX = 60
const POINTER_PX = 5
const POINTER_GAP_PX = 2

const scales = new WeakMap<TubeMapDrawing, number>()

// The drawing's width per bp, off the widest box of the reference, which is the
// one the curves beside it narrow least
function drawnPerBp(drawing: TubeMapDrawing) {
  let scale = scales.get(drawing)
  if (scale === undefined) {
    let widest = 0
    scale = 0
    for (const boxes of referenceBoxes(drawing).values()) {
      for (const { x0, x1, bp0, bp1 } of boxes) {
        if (x1 - x0 > widest && bp1 > bp0) {
          widest = x1 - x0
          scale = widest / (bp1 - bp0)
        }
      }
    }
    scales.set(drawing, scale)
  }
  return scale
}

// The length of each box of a reference-axis map drawn far narrower than the
// ruler would have it: off the reference a 33 kb module draws a few px wide, as
// a SNP's box does. It points back at its box, since it lies over the next one,
// and only a length that would be plain to see at the ruler's scale has one.
// Boxes of one length stacked in a column share a label, "each", at the lowest,
// where the stack has room; a label that would touch one already drawn, or be
// cut by the pane's edge, is left out.
export function drawSqueezedLengths(
  ctx: CanvasRenderingContext2D,
  drawing: TubeMapDrawing,
  { x, y, width }: TubeMapTransform & { width: number },
) {
  if (!drawing.columns) {
    return
  }
  const pxPerBp = drawnPerBp(drawing) * (x(1) - x(0))
  const lengthOf = new Map(drawing.graph.nodes.map(n => [n.id, n.length]))
  ctx.font = LENGTH_FONT
  const stacks = new Map<
    string,
    { text: string; right: number; mid: number; count: number }
  >()
  // sparse, so forEach, which skips its holes
  drawing.layout.nodes.forEach(node => {
    const bp = lengthOf.get(node.name) ?? 0
    const left = x(node.x)
    const right = x(node.x + node.pixelWidth)
    const text = formatBp(bp)
    if (
      node.order >= 0 &&
      bp * pxPerBp >= MIN_TRUE_PX &&
      right - left < ctx.measureText(text).width
    ) {
      const mid = (y(node.y) + y(node.y + node.contentHeight)) / 2
      const key = `${Math.round(right)}:${text}`
      const stack = stacks.get(key)
      if (stack) {
        stack.count++
        stack.mid = Math.max(stack.mid, mid)
      } else {
        stacks.set(key, { text, right, mid, count: 1 })
      }
    }
  })
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  haloed(ctx)
  ctx.fillStyle = 'rgba(0,0,0,0.85)'
  const drawn: { x0: number; x1: number; y0: number; y1: number }[] = []
  for (const { text, right, mid, count } of stacks.values()) {
    const label = count > 1 ? `${text} each` : text
    const tip = right + POINTER_GAP_PX
    const start = tip + POINTER_PX + POINTER_GAP_PX
    const box = {
      x0: tip,
      x1: start + ctx.measureText(label).width,
      y0: mid - 6,
      y1: mid + 6,
    }
    if (
      box.x0 >= 0 &&
      box.x1 <= width &&
      !drawn.some(
        d =>
          d.x0 < box.x1 + LENGTH_GAP_PX &&
          box.x0 < d.x1 + LENGTH_GAP_PX &&
          d.y0 < box.y1 &&
          box.y0 < d.y1,
      )
    ) {
      drawn.push(box)
      ctx.beginPath()
      ctx.moveTo(tip, mid)
      ctx.lineTo(tip + POINTER_PX, mid - POINTER_PX * 0.7)
      ctx.lineTo(tip + POINTER_PX, mid + POINTER_PX * 0.7)
      ctx.closePath()
      ctx.stroke()
      ctx.strokeText(label, start, mid)
      ctx.fill()
      ctx.fillText(label, start, mid)
    }
  }
}

interface PanelOnScreen {
  picture: TubeMapPicture
  frame: TubeMapTransform
  label: string
  titleTop: number
  top: number
}

// The hovered box in each panel that draws it, and beside each title how many
// of that panel's haplotypes pass through it. On the hover layer, so a hover
// repaints no tube.
export function paintPanelHover(
  ctx: CanvasRenderingContext2D,
  panels: PanelOnScreen[],
  hover: ({ box: string; here: number; of: number } | undefined)[] | undefined,
  { width, lit }: { width: number; lit: boolean },
) {
  panels.forEach((p, i) => {
    const hit = hover?.[i]
    if (!hit) {
      return
    }
    if (lit) {
      drawTubeMapHighlight(ctx, p.picture, {
        ...p.frame,
        width,
        highlightNode: hit.box,
      })
    }
    ctx.font = PANEL_TITLE_FONT
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillStyle = '#c00000'
    ctx.fillText(
      ` · ${hit.here} of ${plural(hit.of, 'haplotype')} here`,
      6 + ctx.measureText(p.label).width,
      p.titleTop + 4,
    )
  })
}

// The reference and `paths` alone: the nodes they visit and the links between
// them, without reads, which name no sample
export function graphOfPaths(graph: Graph, paths: readonly string[]): Graph {
  const kept = new Set(paths)
  const keptPaths = (graph.paths ?? []).filter(
    p => kept.has(p.name) || walkOf(p.name) === graph.referencePath,
  )
  const walks = new Set(keptPaths.map(p => walkOf(p.name)))
  const nodeIds = new Set(keptPaths.flatMap(p => p.nodeIds))
  const nodes = graph.nodes.filter(n => nodeIds.has(n.id))
  const names = new Set(nodes.map(n => n.name))
  const pathVisits = graph.pathVisits?.filter(
    path => walks.has(path),
    segment => names.has(segment),
  )
  return {
    ...graph,
    nodes,
    edges: graph.edges.filter(e => nodeIds.has(e.from) && nodeIds.has(e.to)),
    paths: keptPaths,
    anchorPaths: graph.anchorPaths?.filter(p => walks.has(p.name)),
    pathVisits,
    reads: undefined,
  }
}

// `whole` with each group's own tube map stacked in its place, a title's gap
// above each, or `whole` alone when fewer than two groups draw
export function withTubeMapPanels(
  whole: LayoutResult,
  laidOut: (TubeMapPanelGroup & { result: LayoutResult | undefined })[],
): PaneLayout {
  const panels: TubeMapPanel[] = []
  const nodePositions: LayoutResult['nodePositions'] = {}
  let y = 0
  let minX = Infinity
  let maxX = -Infinity
  for (const { key, paths, label, result } of laidOut) {
    const tubeMap = result?.tubeMap
    const extent = result?.extent
    if (tubeMap && extent) {
      const top = y + PANEL_GAP
      const height = (extent.maxY ?? 0) - (extent.minY ?? 0)
      panels.push({
        key,
        paths,
        label,
        result: { ...result, tubeMap },
        top,
        height,
      })
      const dy = top - (extent.minY ?? 0)
      for (const [id, segments] of Object.entries(result.nodePositions)) {
        nodePositions[id] = segments.map(s => ({ x: s.x, y: s.y + dy }))
      }
      y = top + height
      minX = Math.min(minX, extent.minX ?? minX)
      maxX = Math.max(maxX, extent.maxX ?? maxX)
    }
  }
  return panels.length > 1
    ? {
        ...whole,
        nodePositions,
        extent: {
          ...(minX <= maxX ? { minX, maxX } : {}),
          minY: 0,
          maxY: y,
        },
        tubeMapPanels: panels,
      }
    : whole
}
