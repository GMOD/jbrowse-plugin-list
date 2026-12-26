import { isAnchored } from '@jbrowse/bandage-core/anchoredNodes'
import { regionLabel, statedLocus } from '@jbrowse/bandage-core/hoverText'
import {
  panSNContig,
  panSNHaplotype,
  panSNSample,
} from '@jbrowse/bandage-core/pansn'
import { pathOrigin, spanStated } from '@jbrowse/bandage-core/pathAnchoring'

import type {
  Graph,
  GraphNode,
  PathOrigin,
  SiteCarrier,
} from '@jbrowse/bandage-core/types'

export interface GraphLocation {
  // PanSN sample name off the node's own stable sequence. The assembly that
  // contributed the sequence, which is a *name*, not a resolved assembly — see
  // resolveContributors.
  sample: string
  // `sample#hap` where the stable name states a haplotype (HPRC release 2.1
  // names every node `NA20809#2#CM094351.1`), so a sample loaded as two
  // assemblies opens the right one; undefined where it states none
  haplotype: string | undefined
  refName: string
  start: number
  end: number
}

// Where a node's own sequence lives, in the coordinates of the assembly that
// contributed it. rGFA states this on every segment: SN names the stable
// sequence and SO the offset on it, so this is exact at every rank.
//
// It is the other question from nodeReferenceSpan, which asks where a node sits
// on the *reference* axis and can only approximate that off the backbone. A
// rank>0 node has an exact coordinate of its own; what it has no coordinate for
// is the reference.
export function nodeOwnLocation(node: GraphNode): GraphLocation | undefined {
  const locus = statedLocus(node)
  return (
    locus && {
      sample: panSNSample(locus.refName),
      haplotype: panSNHaplotype(locus.refName),
      refName: panSNContig(locus.refName),
      start: locus.start,
      end: locus.end,
    }
  )
}

export interface AssemblySpan {
  assemblyName: string
  refName: string
  start: number
  end: number
}

type NodeVisit = GraphLocation & { path: string; strand?: '+' | '-' }

const visitAt = (path: string, start: number, bp: number) => ({
  path,
  sample: panSNSample(path),
  haplotype: panSNHaplotype(path),
  refName: panSNContig(path),
  start,
  end: start + bp,
})

// The walks whose record states no start, by graph: finding them sums every
// step of every walk, and each node hovered asks
const unstatedWalks = new WeakMap<Graph, ReadonlySet<string>>()

function unstatedWalksIn(graph: Graph) {
  let unstated = unstatedWalks.get(graph)
  if (unstated === undefined) {
    const lengthOf = new Map(graph.nodes.map(n => [n.id, n.length]))
    unstated = new Set(
      (graph.paths ?? []).flatMap(path =>
        spanStated(
          path,
          path.nodeIds.reduce((bp, id) => bp + (lengthOf.get(id) ?? 0), 0),
        )
          ? []
          : [pathOrigin(path.name).name],
      ),
    )
    unstatedWalks.set(graph, unstated)
  }
  return unstated
}

// Where every walk through a node passes it, on that walk's contig, except a
// walk whose record states no start. A folded node's lengths are not the
// walks' own, so there each carrier the walk file states for its site gives
// its own start and length, and no strand.
function visitsOf(graph: Graph, node: GraphNode): NodeVisit[] {
  if (graph.threadFold) {
    return (node.carriers ?? []).map(c => ({
      ...visitAt(c.path, c.start, c.bp),
      strand: undefined,
    }))
  }
  const unstated = unstatedWalksIn(graph)
  return (graph.pathVisits?.get(node.name) ?? [])
    .filter(visit => !unstated.has(pathOrigin(visit.path).name))
    .map(visit => ({
      ...visitAt(visit.path, visit.start, node.length),
      strand: visit.strand,
    }))
}

// What one drawn node stands for: the graph's own node, or every member of a
// merged tube map box, whose graph keeps the visits of its first member alone.
// A walk passes the members one after another, whichever way it runs, so each
// walk's touching visits are one, and one that starts or ends inside the box
// spans only the members it passes.
function nodeVisits(graph: Graph, members: readonly GraphNode[]) {
  const visits = members.flatMap(member => visitsOf(graph, member))
  if (members.length < 2) {
    return visits
  }
  const joined: NodeVisit[] = []
  const last = new Map<string, NodeVisit>()
  for (const visit of visits.sort((a, b) => a.start - b.start)) {
    const before = last.get(visit.path)
    if (before && visit.start <= before.end) {
      before.end = Math.max(before.end, visit.end)
      before.strand = before.strand === visit.strand ? before.strand : undefined
    } else {
      joined.push(visit)
      last.set(visit.path, visit)
    }
  }
  return joined
}

const LISTED_VISITS = 500

export function nodeVisitFields(
  graph: Graph,
  node: GraphNode,
  members: readonly GraphNode[] = [node],
) {
  const visits = nodeVisits(graph, members)
  return visits.length > 0
    ? {
        visitCount: visits.length,
        visits: visits
          .slice(0, LISTED_VISITS)
          .map(
            v =>
              `${v.haplotype ?? v.sample} ${regionLabel(v)}${v.strand ? ` (${v.strand})` : ''}`,
          ),
      }
    : {}
}

// The contigs two haplotypes of one sample share the name of, by graph
const sharedContigs = new WeakMap<Graph, ReadonlySet<string>>()

const contigKey = (loc: Pick<GraphLocation, 'sample' | 'refName'>) =>
  `${loc.sample}\t${loc.refName}`

// Of these locations' contigs, those two haplotypes of a sample both have,
// which an assembly named for the bare sample cannot hold both of
function contigsShared(
  locations: Iterable<Pick<GraphLocation, 'sample' | 'haplotype' | 'refName'>>,
) {
  const holders = new Map<string, Set<string>>()
  for (const loc of locations) {
    if (loc.haplotype !== undefined) {
      const key = contigKey(loc)
      const held = holders.get(key) ?? new Set()
      held.add(loc.haplotype)
      holders.set(key, held)
    }
  }
  return new Set(
    [...holders].flatMap(([key, held]) => (held.size > 1 ? [key] : [])),
  )
}

// the contigs contigsShared gives over every walk and node of a graph
export function contigsSharedIn(graph: Graph) {
  let shared = sharedContigs.get(graph)
  if (shared === undefined) {
    const names = new Set(
      (graph.paths ?? []).flatMap(path =>
        [path.name, ...(path.members ?? [])].map(name => pathOrigin(name).name),
      ),
    )
    for (const node of graph.nodes) {
      if (node.stable) {
        names.add(node.stable.refName)
      }
      for (const { path } of node.carriers ?? []) {
        names.add(path)
      }
    }
    shared = contigsShared(
      [...names].map(name => ({
        sample: panSNSample(name),
        haplotype: panSNHaplotype(name),
        refName: panSNContig(name),
      })),
    )
    sharedContigs.set(graph, shared)
  }
  return shared
}

// Where a node's sequence sits on each loaded assembly: its own rGFA
// location (a walk-read node's is one walk picked by name, so it is skipped),
// and each of its nodeVisits. `except` is the assembly the reference band is
// already drawn on, and `members` the graph's nodes a merged box stands for.
export function nodeAssemblySpans(
  graph: Graph,
  node: GraphNode,
  resolve: (sample: string) => string | undefined,
  except?: string,
  members: readonly GraphNode[] = [node],
) {
  const spans = new Map<string, AssemblySpan>()
  const shared = contigsSharedIn(graph)
  const add = (loc: GraphLocation) => {
    const assemblyName = resolveLocationAssembly(resolve, loc, shared)
    const key = `${assemblyName}\t${loc.refName}\t${loc.start}`
    if (assemblyName !== undefined && assemblyName !== except) {
      spans.set(key, {
        assemblyName,
        refName: loc.refName,
        start: loc.start,
        end: loc.end,
      })
    }
  }
  const own = graph.anchoredBy === 'paths' ? undefined : nodeOwnLocation(node)
  if (own) {
    add(own)
  }
  for (const visit of nodeVisits(graph, members)) {
    add(visit)
  }
  return [...spans.values()]
}

// The carriers of a site whose assembly is loaded, each with its own sequence
// there on that assembly
export function siteCarrierSpans(
  graph: Graph,
  carriers: readonly SiteCarrier[],
  resolve: (sample: string) => string | undefined,
) {
  const shared = contigsSharedIn(graph)
  return carriers.flatMap(carrier => {
    const loc = visitAt(carrier.path, carrier.start, carrier.bp)
    const assemblyName = resolveLocationAssembly(resolve, loc, shared)
    return assemblyName === undefined
      ? []
      : [
          {
            carrier,
            assemblyName,
            refName: loc.refName,
            start: loc.start,
            end: loc.end,
          },
        ]
  })
}

// Each stable sequence off the reference that the cut's nodes lie on, with
// the loaded assembly holding it and the span its nodes cover there. A gene
// read over that span, renamed to `stableRefName`, lands on those nodes the
// way the reference's genes land on the backbone. Where the cut has walks,
// only a shown haplotype's sequence counts, so no gene names one not drawn.
export function offReferenceContigs(
  graph: Graph,
  resolve: (sample: string) => string | undefined,
  except?: string,
) {
  const contigs = new Map<string, AssemblySpan & { stableRefName: string }>()
  const shown = new Set(
    (graph.paths ?? []).flatMap(path => panSNHaplotype(path.name) ?? []),
  )
  // an HPRC cut names hundreds of haplotypes no session loads
  const unloaded = new Set<string>()
  for (const node of graph.nodes) {
    const loc = nodeOwnLocation(node)
    if (!isAnchored(node) || node.stable.rank === 0 || !loc) {
      continue
    }
    const stableRefName = node.stable.refName
    if (unloaded.has(stableRefName)) {
      continue
    }
    if (shown.size > 0 && !shown.has(panSNHaplotype(stableRefName) ?? '')) {
      unloaded.add(stableRefName)
      continue
    }
    const seen = contigs.get(stableRefName)
    if (seen) {
      seen.start = Math.min(seen.start, loc.start)
      seen.end = Math.max(seen.end, loc.end)
      continue
    }
    const assemblyName = resolveLocationAssembly(
      resolve,
      loc,
      contigsSharedIn(graph),
    )
    if (assemblyName === undefined || assemblyName === except) {
      unloaded.add(stableRefName)
    } else {
      contigs.set(stableRefName, {
        stableRefName,
        assemblyName,
        refName: loc.refName,
        start: loc.start,
        end: loc.end,
      })
    }
  }
  return [...contigs.values()]
}

export interface Contributor extends GraphLocation {
  // lowest rank this assembly holds here: 0 means it is the reference backbone
  rank: number
  // how much of this assembly is here, nodes or a walk's bp, which picks the
  // contig it opens on
  weight: number
}

interface Span {
  start: number
  end: number
}

// The widest run of spans with no gap larger than `maxGap`, which is the locus
// this assembly contributes *here*. A bare union of every span would be wrong
// on a graph where a sample also contributes sequence from a distant
// duplication: the union then reads as a multi-megabase locus, and a linear view
// launched at it shows neither end.
function widestCluster(spans: Span[], maxGap: number) {
  const sorted = [...spans].sort((a, b) => a.start - b.start)
  let best: Span | undefined
  let current: Span | undefined
  for (const span of sorted) {
    current =
      current && span.start - current.end <= maxGap
        ? { start: current.start, end: Math.max(current.end, span.end) }
        : { start: span.start, end: span.end }
    if (!best || current.end - current.start > best.end - best.start) {
      best = current
    }
  }
  return best
}

interface Group {
  sample: string
  haplotype: string | undefined
  refName: string
  rank: number
  weight: number
  spans: Span[]
}

function groupKey(loc: GraphLocation) {
  return `${loc.haplotype ?? loc.sample}\u0000${loc.refName}`
}

function addSpan(
  groups: Map<string, Group>,
  loc: GraphLocation,
  rank: number,
  weight: number,
) {
  const key = groupKey(loc)
  const group = groups.get(key)
  if (group) {
    group.spans.push({ start: loc.start, end: loc.end })
    group.rank = Math.min(group.rank, rank)
    group.weight += weight
  } else {
    groups.set(key, {
      sample: loc.sample,
      haplotype: loc.haplotype,
      refName: loc.refName,
      rank,
      weight,
      spans: [{ start: loc.start, end: loc.end }],
    })
  }
}

// The contigs each walk of a cut covers here, whole: a node names one walk
// that visits it, which leaves out every other. A walk whose record states no
// start has no place to open.
function walkGroups(walks: readonly PathOrigin[], reference?: string) {
  const groups = new Map<string, Group>()
  for (const { name, start, length, startUnstated } of walks) {
    if (!startUnstated && length > 0) {
      const walk = pathOrigin(name).name
      addSpan(
        groups,
        visitAt(walk, start, length),
        reference !== undefined && walk === pathOrigin(reference).name ? 0 : 1,
        length,
      )
    }
  }
  return groups
}

// Every assembly with a segment in this graph, and the locus each one covers on
// its own coordinates.
//
// This is what makes a launch out of the graph possible at all: the graph names
// its contributors in the data (rGFA's SN tag), so a node, a row and the graph
// as a whole can each say which assembly they belong to without consulting an
// alignment. Where the cut has `walks`, each states the whole stretch its
// haplotype covers, and the nodes add only the assemblies no walk names.
//
// Ordered reference-first, then by name, so the row order matches
// sampleRowLayout's and neither reshuffles as the window moves.
export function contributingAssemblies(
  graph: Graph,
  {
    maxGap = Infinity,
    walks = [],
    reference = graph.referencePath,
  }: {
    maxGap?: number
    walks?: readonly PathOrigin[]
    // the walk on the cut's own assembly, where x is drawn along another
    reference?: string
  } = {},
): Contributor[] {
  const walked = walkGroups(walks, reference)
  const walkedNames = new Set(
    [...walked.values()].map(g => g.haplotype ?? g.sample),
  )
  const walkedReference = [...walked.values()].some(g => g.rank === 0)
  const groups = new Map(walked)
  for (const node of graph.nodes) {
    const loc = nodeOwnLocation(node)
    if (
      isAnchored(node) &&
      loc &&
      !walkedNames.has(loc.haplotype ?? loc.sample) &&
      !(walkedReference && node.stable.rank === 0)
    ) {
      addSpan(groups, loc, node.stable.rank, 1)
    }
  }

  // One entry per assembly (a haplotype where the names state one, else the
  // sample): an assembly contributing on several contigs is launched at the
  // contig it contributes most of, since a linear view opens on one region.
  const bySample = new Map<string, Contributor>()
  for (const group of groups.values()) {
    const span = widestCluster(group.spans, maxGap)
    if (span) {
      const candidate = {
        sample: group.sample,
        haplotype: group.haplotype,
        refName: group.refName,
        start: span.start,
        end: span.end,
        rank: group.rank,
        weight: group.weight,
      }
      const key = group.haplotype ?? group.sample
      const existing = bySample.get(key)
      if (!existing || candidate.weight > existing.weight) {
        bySample.set(key, candidate)
      }
    }
  }

  // Reference first, then by name: the same order sampleRowLayout gives its
  // rows, so the menu lists the assemblies in the order they are stacked on
  // screen. Sorting by rank instead would order them by minigraph's build
  // order, which is not what the labels beside the drawing say.
  return [...bySample.values()].sort(
    (a, b) =>
      Number(a.rank !== 0) - Number(b.rank !== 0) ||
      a.sample.localeCompare(b.sample) ||
      (a.haplotype ?? '').localeCompare(b.haplotype ?? ''),
  )
}

// The assembly a location opens on: its haplotype's where the name states one
// and the session holds it, else its sample's. A session holding both
// haplotypes of a sample opens the right one; one holding a haplotype under
// the bare sample name still opens it, but on a contig in `shared`, where the
// sample's other haplotype has one of the same name (contigsShared).
export function resolveLocationAssembly(
  resolve: (sample: string) => string | undefined,
  loc: Pick<GraphLocation, 'sample' | 'haplotype' | 'refName'>,
  shared?: ReadonlySet<string>,
) {
  const byHaplotype =
    loc.haplotype === undefined ? undefined : resolve(loc.haplotype)
  return (
    byHaplotype ??
    (loc.haplotype !== undefined && shared?.has(contigKey(loc))
      ? undefined
      : resolve(loc.sample))
  )
}

// Contributors that name an assembly this session has loaded, which are the
// only ones a linear or synteny view can open on.
//
// The two cases this filters apart are both normal. An E. coli pangenome demo
// loads every strain as its own assembly, so every contributor resolves and the
// whole graph is navigable. An HPRC graph names hundreds of haplotypes that no
// session would ever load as assemblies, so only the reference resolves —
// there the reference projection (nodeReferenceSpan) is the way back to a
// coordinate, not this.
//
// `resolve` is a name lookup rather than a list of names, because a PanSN sample
// is the *graph's* spelling and need not be the assembly's. HPRC's graph writes
// `CHM13`, and the assembly holding that sequence is UCSC's `hs1`, with CHM13
// among its aliases; matching on names alone leaves that donor unopenable unless
// the reader renames their assembly after the graph. The resolved (canonical)
// name replaces the sample, so a launch opens the assembly the session knows.
//
// A bare sample stands in for a haplotype unless two haplotypes of it share a
// contig name. HPRC's GenBank contigs differ per haplotype, so an `NA20809`
// assembly can hold both; two haplotypes each on `chr6` cannot both be it, and
// opening hap 2's coordinates on hap 1's sequence lands somewhere plausible
// and wrong.
export function resolveContributors(
  contributors: Contributor[],
  resolve: (sample: string) => string | undefined,
  graph?: Graph,
) {
  // a contributor names one contig of its haplotype, the graph every one
  const shared = new Set([
    ...contigsShared(contributors),
    ...(graph ? contigsSharedIn(graph) : []),
  ])
  const resolved = contributors.flatMap(c => {
    const sample = resolveLocationAssembly(resolve, c, shared)
    return sample === undefined ? [] : [{ ...c, sample }]
  })
  // the reference's own walk, where nothing in the graph marks it so, is no
  // second place to open on it
  const reference = resolved.find(c => c.rank === 0)
  return resolved.filter(
    c =>
      c.rank === 0 ||
      c.sample !== reference?.sample ||
      c.refName !== reference.refName,
  )
}

// 1-based inclusive, which is what a locstring means. Unformatted digits: this
// is parsed, not read. bandage-core's regionLabel is the one people read.
export function locString(loc: GraphLocation) {
  return `${loc.refName}:${loc.start + 1}-${loc.end}`
}
