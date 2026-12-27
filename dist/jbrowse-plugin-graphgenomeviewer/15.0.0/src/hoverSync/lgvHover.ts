import { isBackbone } from '@jbrowse/bandage-core/anchoredNodes'

import { isRecord } from '../isRecord'

import type { SubgraphRegion } from '../GetSubgraph'
import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { GraphNode } from '@jbrowse/bandage-core/types'

// What a LinearGenomeView writes to `session.hovered` on every mousemove (see
// LinearGenomeViewContainer): the bp under the cursor, plus the feature under it
// if the topmost track had one. Nothing names the source VIEW, so a graph view
// filters by whether the position falls in the region it was cut from — but the
// position does name the source ASSEMBLY, and that turns out to be the half
// that matters.
export interface LgvHover {
  refName: string
  // The 0-based base under the pointer, the convention `stable.start` and the
  // cut region are in. Not the LGV's own `coord`, which is 1-based for display.
  coord: number
  // The assembly the hovered view is showing. `hoverPosition` is a
  // `PxToBpResult`, i.e. the displayed region the pointer landed in spread flat,
  // so this is that region's own `assemblyName`.
  //
  // Read because refName alone does not identify a locus in a session holding
  // several assemblies, which is every session these graphs are launched in. A
  // PanSN name reduces to a bare contig — the E. coli pangenome loads five
  // strains each with one refName `chr`, and HPRC's hg38 and a GenArk haplotype
  // both call it `chr6` — so a synteny stack's rows all answer to the same
  // name at unrelated coordinates. Without this the hover on ANY row lit up a
  // node in the graph, and the node then published its own reference interval
  // back into every linear view.
  //
  // Optional because the channel is typed `unknown` and read structurally: a
  // hover that states no assembly is taken at its word rather than dropped.
  assemblyName?: string
  featureName?: string
  // a bubble feature's comma-separated segment names (MinigraphBubbleAdapter)
  featureSegments?: string
  // the linear view hovered, which hosts from jbrowse-components b49f05f438
  // state
  viewId?: string
}

interface FeatureLike {
  get: (key: string) => unknown
}

function isFeatureLike(value: unknown): value is FeatureLike {
  return isRecord(value) && typeof value.get === 'function'
}

// A display hovers either a Feature, read with `get`, or a plain hit item with
// a `name` of its own, which is what the canvas feature display hands over.
// Reading only the first left the exact segment match dead on that display.
function hoveredField(feature: unknown, key: string) {
  const value = isFeatureLike(feature)
    ? feature.get(key)
    : isRecord(feature)
      ? feature[key]
      : undefined
  return typeof value === 'string' ? value : undefined
}

// `hovered` is typed `unknown` on the session by design — it is a shared channel
// every view writes its own shape to — so this reads the LGV's shape out of it
// structurally rather than asserting a type onto it.
export function readLgvHover(hovered: unknown): LgvHover | undefined {
  let result: LgvHover | undefined
  if (isRecord(hovered) && isRecord(hovered.hoverPosition)) {
    const { refName, coord, coord0, assemblyName } = hovered.hoverPosition
    if (typeof refName === 'string' && typeof coord === 'number') {
      result = {
        refName,
        // `coord` is 1-based; a host that states the 0-based `coord0` is
        // taken at its word. Read as 0-based, the last base of every node lit
        // the next one, and a 1 bp node could not be reached at all.
        coord: typeof coord0 === 'number' ? coord0 : coord - 1,
        assemblyName:
          typeof assemblyName === 'string' ? assemblyName : undefined,
        featureName: hoveredField(hovered.hoverFeature, 'name'),
        featureSegments: hoveredField(hovered.hoverFeature, 'segments'),
        viewId: typeof hovered.viewId === 'string' ? hovered.viewId : undefined,
      }
    }
  }
  return result
}

// Whether a hover may reach a graph paired with `paired`: one naming another
// view does not, while the paired view is still open. A hover naming no view,
// from an older host, and a graph whose pair has closed take any.
export function hoverFromPair(
  hover: LgvHover,
  paired: string | undefined,
  liveViewIds: ReadonlySet<string>,
) {
  return (
    hover.viewId === undefined ||
    paired === undefined ||
    !liveViewIds.has(paired) ||
    hover.viewId === paired
  )
}

export interface SelectedFeature extends LgvHover {
  end: number
}

// The feature a click in a linear view selected (`session.selection`, which
// core's feature widget sets), read as a hover at its start, with its end
export function readSelectedFeature(
  selection: unknown,
): SelectedFeature | undefined {
  if (!isFeatureLike(selection)) {
    return undefined
  }
  const refName = selection.get('refName')
  const start = selection.get('start')
  const end = selection.get('end')
  return typeof refName === 'string' && typeof start === 'number'
    ? {
        refName,
        coord: start,
        end: typeof end === 'number' ? Math.max(end, start + 1) : start + 1,
        featureName: hoveredField(selection, 'name'),
        featureSegments: hoveredField(selection, 'segments'),
      }
    : undefined
}

// Whether a hover is one this graph can answer: the same assembly, the same
// stable sequence, and inside the window the cut was made for.
//
// The assembly is checked FIRST and is the whole reason this is not just a
// coordinate test. See LgvHover.assemblyName: a graph cut from K12 and a
// synteny row on Sakai both call their sequence `chr`, so on refName and
// coordinate alone every row of the stack matched and the graph highlighted a
// K12 node at Sakai's offset. A hover that names no assembly still passes,
// which is what a hand-written channel writer and the older LGVs get.
export function hoverInRegion(hover: LgvHover, region: SubgraphRegion) {
  return (
    (hover.assemblyName === undefined ||
      hover.assemblyName === region.assemblyName) &&
    hover.refName === region.refName &&
    hover.coord >= region.start &&
    hover.coord < region.end
  )
}

// Whether any of a selected feature lies in the window the cut was made for:
// one that starts before the window reaches into it all the same
export function selectedInRegion(
  { end, ...feature }: SelectedFeature,
  region: SubgraphRegion,
) {
  const coord = Math.max(feature.coord, region.start)
  return end > region.start && hoverInRegion({ ...feature, coord }, region)
}

// The graph node a linear-view hover points at.
//
// The feature under the cursor is the exact answer when the graph's own segments
// track is what's hovered: a GfaTabixAdapter feature's name is the segment id,
// which is `GraphNode.name` (`GraphNode.id` carries a strand suffix, so the
// match has to be on name). Any other track — genes, bubbles — supplies only a
// coordinate, which still identifies the backbone segment covering it: the
// backbone tiles the reference exactly once, whether rGFA's rank 0 declared it
// or a reference path's own steps did. `placed` is false where the backbone is
// a walk of another sequence than the linear view's, which its bp says nothing
// of.
export function nodeForLgvHover({
  hover,
  nodes,
  placed = true,
}: {
  hover: LgvHover
  nodes: GraphNode[]
  placed?: boolean
}) {
  let byName: string | undefined
  let byCoord: string | undefined
  for (const node of nodes) {
    if (node.name === hover.featureName) {
      byName = node.id
    } else if (
      placed &&
      byCoord === undefined &&
      isBackbone(node) &&
      hover.coord >= node.stable.start &&
      hover.coord < node.stable.start + node.length
    ) {
      byCoord = node.id
    }
  }
  // An exact segment match wins over the coordinate it happens to sit at.
  return byName ?? byCoord ?? null
}

// A bubble's two end segments, unordered: a derived bubble's key is
// `source>sink`, and an indexed one lists its segments source first
function bubbleEnds(b: Pick<MinigraphBubble, 'key' | 'segments'>) {
  const ids = b.key?.split('>') ?? b.segments.split(',').filter(Boolean)
  return ids.length >= 2 ? [ids[0]!, ids.at(-1)!].sort().join('\t') : undefined
}

// The ends a hovered feature names: a bubble feature's segments, or a vg
// deconstruct record's ID, `>source>sink` (`<sink<source` on the reverse)
function featureEnds(hover: LgvHover) {
  if (hover.featureSegments) {
    return bubbleEnds({ segments: hover.featureSegments })
  }
  const ids = /^([<>][^<>]+){2}$/.test(hover.featureName ?? '')
    ? hover.featureName!.split(/[<>]/).filter(Boolean)
    : []
  return ids.length === 2 ? ids.sort().join('\t') : undefined
}

// The graph's bubble a linear-view feature names, so a bubble track or a
// graph-derived VCF lights the whole bubble rather than the backbone node at
// the pointer's bp. The bubbles are read only for a feature that names one:
// a graph with no index derives them, over the whole graph.
export function bubbleForLgvHover(
  hover: LgvHover,
  bubbles: () => MinigraphBubble[],
) {
  const ends = featureEnds(hover)
  return ends === undefined
    ? undefined
    : bubbles().find(b => bubbleEnds(b) === ends)
}
