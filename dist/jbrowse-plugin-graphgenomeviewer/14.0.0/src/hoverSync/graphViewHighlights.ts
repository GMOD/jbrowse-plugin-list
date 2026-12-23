import { isRecord } from '../isRecord'
import { withRows } from '../launchFromGraph/linearViewTarget'

export interface HighlightRegion {
  refName: string
  start: number
  end: number
  assemblyName?: string
}

export interface GraphViewHighlight {
  key: string
  region: HighlightRegion
  // the bubble a graph's leader line follows, drawn as an outline
  // a pinned one stays whatever the pointer does
  kind?: 'leader' | 'pinned'
  // a pinned leader's name, written on its outline
  label?: string
}

function readRegion(value: unknown): HighlightRegion | undefined {
  let region: HighlightRegion | undefined
  if (isRecord(value)) {
    const { refName, start, end, assemblyName } = value
    if (
      typeof refName === 'string' &&
      typeof start === 'number' &&
      typeof end === 'number'
    ) {
      region = {
        refName,
        start,
        end,
        assemblyName:
          typeof assemblyName === 'string' ? assemblyName : undefined,
      }
    }
  }
  return region
}

// Whether a graph view's highlights belong on a given linear view.
// `connectedViewId` is written by the launch menu, so a launched pair is
// explicit. A graph view without one — a hand-written session snapshot, or
// `Add > Graph genome view` followed by a subgraph load — matches any linear
// view, because the alternative is silently drawing nothing.
//
// So does one whose linear view has been closed. Held to an id nothing answers
// to, it matched no view and its hover drew nowhere for the rest of the
// session, the view it next opened included.
function isConnected(
  view: Record<string, unknown>,
  linearViewId: string,
  liveViewIds: ReadonlySet<unknown>,
) {
  const connectedViewId = view.connectedViewId
  return (
    connectedViewId === undefined ||
    connectedViewId === linearViewId ||
    !liveViewIds.has(connectedViewId)
  )
}

// ...and whether the view can mean anything by it. `getHighlightCoords`
// canonicalizes a refName against the region's OWN assembly and then lays it
// out against this view's displayed regions, without ever asking whether the
// two are the same assembly — so a band handed to the wrong view is drawn, at
// coordinates that belong to somebody else's genome.
//
// That is not hypothetical for an unpaired graph, which by the rule above
// matches every linear view in the session. A synteny stack's rows are LGVs on
// different assemblies, and a PanSN name reduces to a bare contig: the five
// E. coli strains each have one refName `chr`, so a graph cut from K12 painted
// its K12 interval across Sakai's row and CFT073's at their own offsets. With
// the assembly checked the reference row keeps the band and the rest correctly
// draw nothing.
//
// A region stating no assembly still passes — `readRegion` leaves it optional,
// and the fallback is the behaviour every existing snapshot has.
function isOnAssembly(
  region: HighlightRegion,
  assemblyNames: string[] | undefined,
) {
  return (
    region.assemblyName === undefined ||
    assemblyNames === undefined ||
    assemblyNames.includes(region.assemblyName)
  )
}

// The graph displays in a linear view's own tracks, connected to it by where
// they sit.
function trackGraphs(view: Record<string, unknown>) {
  const tracks = Array.isArray(view.tracks) ? view.tracks : []
  return tracks.flatMap((track: unknown) =>
    isRecord(track) && Array.isArray(track.displays)
      ? track.displays.filter(
          (display: unknown): display is Record<string, unknown> =>
            isRecord(display) && display.type === 'LinearGraphDisplay',
        )
      : [],
  )
}

// The highlights a linear view should draw for the graph views connected to it.
// Reads `session.views` structurally: the members it needs are declared by
// GraphGenomeView, not by the AbstractViewModel the session array is typed as.
export function graphViewHighlights(
  views: unknown[],
  linearViewId: string,
  // the drawing view's own assemblies, so a band is only drawn where its
  // coordinates mean something — see isOnAssembly
  linearAssemblyNames?: string[],
): GraphViewHighlight[] {
  const highlights: GraphViewHighlight[] = []
  const candidates = withRows(views)
  // a pinned span once per view: a graph view opened from a track carries
  // the track's pins, and both reach the track's own linear view
  const pinnedSeen = new Set<string>()
  const liveViewIds = new Set(
    candidates.map(view => (isRecord(view) ? view.id : undefined)),
  )
  for (const view of candidates) {
    if (isRecord(view) && view.id === linearViewId) {
      for (const display of trackGraphs(view)) {
        // a graph with a leader band shows it instead of its hover band
        const region = display.leaderHighlight
          ? undefined
          : readRegion(display.hoverHighlight)
        if (region && isOnAssembly(region, linearAssemblyNames)) {
          highlights.push({
            key: typeof display.id === 'string' ? display.id : 'graph-track',
            region,
          })
        }
      }
    }
    // A hovered node's span on each haplotype's own assembly goes to any
    // view of that assembly, paired or not: the assembly name says where it
    // belongs, and those views are a synteny stack's rows or opened beside
    for (const graph of isRecord(view)
      ? [
          ...trackGraphs(view),
          ...(view.type === 'GraphGenomeView' ? [view] : []),
        ]
      : []) {
      const spans = Array.isArray(graph.assemblyHoverHighlights)
        ? graph.assemblyHoverHighlights
        : []
      // the leader bubble's span goes, like those, to every view of
      // its assembly, so a genotype track in a view beside the graph's own
      // lights the same column
      const graphKey = typeof graph.id === 'string' ? graph.id : 'graph'
      const onView = (region: HighlightRegion | undefined) =>
        region?.assemblyName !== undefined &&
        linearAssemblyNames?.includes(region.assemblyName)
      // a pinned leader's goes there too, each under a key of its own, but
      // not to the view the graph is a track of: its line already leads to
      // the span there, and outlines the view's height would cross the
      // drawing and its names
      const ownView =
        isRecord(view) && view.id === linearViewId && graph !== view
      const pins =
        !ownView && Array.isArray(graph.pinnedHighlights)
          ? graph.pinnedHighlights
          : []
      pins.forEach((value: unknown, i) => {
        const region = readRegion(value)
        const label = isRecord(value) ? value.label : undefined
        const seenKey = region
          ? `${region.assemblyName}:${region.refName}:${region.start}-${region.end}:${String(label)}`
          : ''
        if (region && onView(region) && !pinnedSeen.has(seenKey)) {
          pinnedSeen.add(seenKey)
          highlights.push({
            key: `${graphKey}-pinned-${i}`,
            region,
            kind: 'pinned',
            ...(typeof label === 'string' && { label }),
          })
        }
      })
      const leader = readRegion(graph.leaderHighlight)
      if (leader && onView(leader)) {
        highlights.push({
          key: `${graphKey}-leader`,
          region: leader,
          kind: 'leader',
        })
      }
      spans.forEach((value: unknown, i) => {
        const region = readRegion(value)
        if (
          region?.assemblyName !== undefined &&
          linearAssemblyNames?.includes(region.assemblyName)
        ) {
          highlights.push({
            key: `${typeof graph.id === 'string' ? graph.id : 'graph'}-${i}`,
            region,
          })
        }
      })
    }
    if (
      isRecord(view) &&
      view.type === 'GraphGenomeView' &&
      isConnected(view, linearViewId, liveViewIds)
    ) {
      const region = view.leaderHighlight
        ? undefined
        : readRegion(view.hoverHighlight)
      if (region && isOnAssembly(region, linearAssemblyNames)) {
        highlights.push({
          key: typeof view.id === 'string' ? view.id : 'graph',
          region,
        })
      }
    }
  }
  return highlights
}
