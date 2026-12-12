import type { WalkFragment, WalkNode } from '@gmod/gfa-tabix'

export type PairOp = '=' | 'X' | 'I' | 'D'
export type PairEdit = [PairOp, number]

/**
 * One record of a query walk against a target walk, its `edits` read along
 * the target, an `I` being query bases the target lacks; on `-` the query
 * runs backwards. `sharedBases` is its `=` bases.
 */
export interface PairChain {
  queryStart: number
  queryEnd: number
  targetStart: number
  targetEnd: number
  strand: '+' | '-'
  edits: PairEdit[]
  sharedBases: number
}

/** The fewest shared bases a record holds */
export const MIN_SHARED_BP = 100

/** The gap, on either walk, that ends a run of a chain */
export const RUN_GAP_BP = 10_000

export function appendEdit(edits: PairEdit[], op: PairOp, len: number) {
  const last = edits.at(-1)
  if (len > 0) {
    if (last?.[0] === op) {
      last[1] += len
    } else {
      edits.push([op, len])
    }
  }
}

export function pairCigar(edits: PairEdit[]) {
  return edits.map(([op, len]) => `${len}${op}`).join('')
}

interface Walk {
  ids: Int32Array
  rev: Uint8Array
  at: Float64Array
}

function nodeLength(nodes: Map<number, WalkNode>, id: number) {
  const node = nodes.get(id)
  return node === undefined ? 0 : node.end - node.start
}

export function walkOf(
  nodes: Map<number, WalkNode>,
  { ids, rev }: WalkFragment,
) {
  const at = new Float64Array(ids.length + 1)
  for (let i = 0; i < ids.length; i++) {
    at[i + 1] = at[i]! + nodeLength(nodes, ids[i]!)
  }
  return { ids, rev, at }
}

/**
 * Above this many query passes times target passes, summed over nodes, the
 * nodes with the most pair their passes in order from each end
 */
export const ANCHOR_BUDGET = 1_000_000

const IN_ORDER_PAIRS = 4

// Every pair of a query step and a target step on one node, in query order
// and target order within a query step: `turned` where they pass it in
// opposite directions. A node `nodesPairedInOrder` names pairs a query pass
// only with the target passes in its place counted from either end of either
// walk.
interface Anchors {
  query: Int32Array
  target: Int32Array
  weight: Float64Array
  turned: Uint8Array
}

function passCounts(ids: Int32Array) {
  const passes = new Map<number, number>()
  for (const id of ids) {
    passes.set(id, (passes.get(id) ?? 0) + 1)
  }
  return passes
}

function nodesPairedInOrder(
  queryPasses: Map<number, number>,
  stepsOn: Map<number, number[]>,
) {
  const products: { id: number; product: number; inOrder: number }[] = []
  let total = 0
  for (const [id, passes] of queryPasses) {
    const targetPasses = stepsOn.get(id)?.length ?? 0
    const product = passes * targetPasses
    total += product
    products.push({
      id,
      product,
      inOrder: passes * Math.min(IN_ORDER_PAIRS, targetPasses),
    })
  }
  const inOrder = new Set<number>()
  if (total > ANCHOR_BUDGET) {
    products.sort((a, b) => b.product - a.product)
    for (let n = 0; n < products.length && total > ANCHOR_BUDGET; n++) {
      const { id, product, inOrder: count } = products[n]!
      inOrder.add(id)
      total -= product - count
    }
  }
  return inOrder
}

function endRanks(rank: number, passes: number, targetPasses: number) {
  return [
    rank,
    rank + targetPasses - passes,
    targetPasses - 1 - rank,
    passes - 1 - rank,
  ]
    .filter(r => r >= 0 && r < targetPasses)
    .sort((a, b) => a - b)
    .filter((r, n, ranks) => n === 0 || r !== ranks[n - 1])
}

export function anchorsOf(query: Walk, target: Walk) {
  const stepsOn = new Map<number, number[]>()
  target.ids.forEach((id, j) => {
    const steps = stepsOn.get(id)
    if (steps === undefined) {
      stepsOn.set(id, [j])
    } else {
      steps.push(j)
    }
  })
  const queryPasses = passCounts(query.ids)
  const inOrder = nodesPairedInOrder(queryPasses, stepsOn)
  const ranks = new Map<number, number>()
  const q: number[] = []
  const t: number[] = []
  query.ids.forEach((id, i) => {
    const rank = ranks.get(id) ?? 0
    ranks.set(id, rank + 1)
    const weight = query.at[i + 1]! - query.at[i]!
    const steps = stepsOn.get(id) ?? []
    if (weight > 0) {
      const paired = inOrder.has(id)
        ? endRanks(rank, queryPasses.get(id)!, steps.length).map(r => steps[r]!)
        : steps
      for (const j of paired) {
        q.push(i)
        t.push(j)
      }
    }
  })
  const weight = new Float64Array(q.length)
  const turned = new Uint8Array(q.length)
  for (let k = 0; k < q.length; k++) {
    weight[k] = query.at[q[k]! + 1]! - query.at[q[k]!]!
    turned[k] = query.rev[q[k]!] === target.rev[t[k]!] ? 0 : 1
  }
  return {
    query: Int32Array.from(q),
    target: Int32Array.from(t),
    weight,
    turned,
  }
}

function keepAnchors(anchors: Anchors, keep: (k: number) => boolean) {
  const kept: number[] = []
  for (let k = 0; k < anchors.query.length; k++) {
    if (keep(k)) {
      kept.push(k)
    }
  }
  return {
    query: Int32Array.from(kept, k => anchors.query[k]!),
    target: Int32Array.from(kept, k => anchors.target[k]!),
    weight: Float64Array.from(kept, k => anchors.weight[k]!),
    turned: Uint8Array.from(kept, k => anchors.turned[k]!),
  }
}

function gapBetween(
  query: Walk,
  target: Walk,
  anchors: Anchors,
  before: number,
  after: number,
) {
  const targetBefore = anchors.target[before]!
  const targetAfter = anchors.target[after]!
  return Math.max(
    query.at[anchors.query[after]!]! - query.at[anchors.query[before]! + 1]!,
    target.at[Math.max(targetBefore, targetAfter)]! -
      target.at[Math.min(targetBefore, targetAfter) + 1]!,
  )
}

/**
 * A chain cut into the runs a record states. A run ends at a gap of
 * `RUN_GAP_BP` on either walk, and at a gap wider than the shared bases the
 * run holds on either side of it, so a few bases strung across a long stretch
 * never make one record. A run holding under `minSharedBp` is left out.
 */
function runsOf(
  query: Walk,
  target: Walk,
  anchors: Anchors,
  chain: number[],
  minSharedBp: number,
) {
  const gaps = chain.map((k, n) =>
    n === 0 ? 0 : gapBetween(query, target, anchors, chain[n - 1]!, k),
  )
  const weightTo = [0]
  for (const k of chain) {
    weightTo.push(weightTo.at(-1)! + anchors.weight[k]!)
  }
  const weightOf = (from: number, to: number) => weightTo[to]! - weightTo[from]!
  const widestCut = (from: number, to: number) => {
    let widest = -1
    for (let n = from + 1; n < to; n++) {
      const gap = gaps[n]!
      if (
        (gap >= RUN_GAP_BP ||
          gap > Math.min(weightOf(from, n), weightOf(n, to))) &&
        (widest === -1 || gap > gaps[widest]!)
      ) {
        widest = n
      }
    }
    return widest
  }
  const runs: [number, number][] = []
  const pending: [number, number][] = [[0, chain.length]]
  while (pending.length > 0) {
    const [from, to] = pending.pop()!
    const cut = widestCut(from, to)
    if (cut === -1) {
      runs.push([from, to])
    } else {
      pending.push([cut, to], [from, cut])
    }
  }
  return runs
    .filter(([from, to]) => weightOf(from, to) >= minSharedBp)
    .map(([from, to]) => chain.slice(from, to))
}

/**
 * The heaviest chain of anchors of one direction strictly ascending in query
 * steps, and in target steps (descending where `turned`): a prefix maximum
 * over target columns, each query step's anchors taken so none chains to
 * another of its own step. The chain comes in query order.
 */
function heaviestChain(anchors: Anchors, strand: '+' | '-', columns: number) {
  const { query, target, weight } = anchors
  const turned = strand === '-' ? 1 : 0
  const count = query.length
  const score = new Float64Array(count)
  const previous = new Int32Array(count).fill(-1)
  const tree = new Int32Array(columns + 1).fill(-1)
  let end = -1
  let first = 0
  while (first < count) {
    let last = first
    while (last + 1 < count && query[last + 1] === query[first]) {
      last++
    }
    for (let n = 0; n <= last - first; n++) {
      const k = turned ? first + n : last - n
      if (anchors.turned[k] === turned) {
        const column = turned ? columns - 1 - target[k]! : target[k]!
        let before = -1
        for (let p = column; p > 0; p -= p & -p) {
          const held = tree[p]!
          if (held !== -1 && (before === -1 || score[held]! > score[before]!)) {
            before = held
          }
        }
        score[k] = weight[k]! + (before === -1 ? 0 : score[before]!)
        previous[k] = before
        for (let p = column + 1; p <= columns; p += p & -p) {
          const held = tree[p]!
          if (held === -1 || score[k] > score[held]!) {
            tree[p] = k
          }
        }
        if (end === -1 || score[k] > score[end]!) {
          end = k
        }
      }
    }
    first = last + 1
  }
  const chain: number[] = []
  for (let k = end; k !== -1; k = previous[k]!) {
    chain.push(k)
  }
  return {
    chain: chain.reverse(),
    weight: end === -1 ? 0 : score[end]!,
    strand,
  }
}

function heavierChain(anchors: Anchors, columns: number) {
  const same = heaviestChain(anchors, '+', columns)
  const turned = heaviestChain(anchors, '-', columns)
  return turned.weight > same.weight ? turned : same
}

function recordOf(
  query: Walk,
  target: Walk,
  anchors: Anchors,
  chain: number[],
  strand: '+' | '-',
) {
  const steps = strand === '-' ? chain.toReversed() : chain
  const edits: PairEdit[] = []
  let sharedBases = 0
  steps.forEach((k, n) => {
    const i = anchors.query[k]!
    const j = anchors.target[k]!
    if (n > 0) {
      const before = steps[n - 1]!
      const iBefore = anchors.query[before]!
      appendEdit(
        edits,
        'I',
        strand === '-'
          ? query.at[iBefore]! - query.at[i + 1]!
          : query.at[i]! - query.at[iBefore + 1]!,
      )
      appendEdit(
        edits,
        'D',
        target.at[j]! - target.at[anchors.target[before]! + 1]!,
      )
    }
    appendEdit(edits, '=', anchors.weight[k]!)
    sharedBases += anchors.weight[k]!
  })
  const lowest = anchors.query[chain[0]!]!
  const highest = anchors.query[chain.at(-1)!]!
  return {
    queryStart: query.at[lowest]!,
    queryEnd: query.at[highest + 1]!,
    targetStart: target.at[anchors.target[steps[0]!]!]!,
    targetEnd: target.at[anchors.target[steps.at(-1)!]! + 1]!,
    strand,
    edits,
    sharedBases,
  }
}

/** How many times a lane's fragments pass each node */
export function lanePasses(fragments: WalkFragment[]) {
  const passes = new Map<number, number>()
  for (const { ids } of fragments) {
    for (const id of ids) {
      passes.set(id, (passes.get(id) ?? 0) + 1)
    }
  }
  return passes
}

/**
 * A fragment's bases under no ribbon on nodes both lanes pass and either
 * passes more than once: `paired` marks the steps some record pairs
 */
export function repeatBasesWithoutRibbon(
  nodes: Map<number, WalkNode>,
  { ids }: WalkFragment,
  paired: Uint8Array,
  own: Map<number, number>,
  other: Map<number, number>,
) {
  let bases = 0
  ids.forEach((id, i) => {
    const otherPasses = other.get(id) ?? 0
    if (
      !paired[i] &&
      otherPasses > 0 &&
      ((own.get(id) ?? 0) > 1 || otherPasses > 1)
    ) {
      bases += nodeLength(nodes, id)
    }
  })
  return bases
}

function unpairedBases(
  nodes: Map<number, WalkNode>,
  query: Walk,
  target: Walk,
  usedQuery: Uint8Array,
  usedTarget: Uint8Array,
) {
  const left = (walk: Walk, used: Uint8Array) => {
    const passes = new Map<number, number>()
    walk.ids.forEach((id, i) => {
      if (!used[i]) {
        passes.set(id, (passes.get(id) ?? 0) + 1)
      }
    })
    return passes
  }
  const targetLeft = left(target, usedTarget)
  let bases = 0
  for (const [id, passes] of left(query, usedQuery)) {
    bases += Math.min(passes, targetLeft.get(id) ?? 0) * nodeLength(nodes, id)
  }
  return bases
}

/**
 * Pairs each pass of a node by one walk with at most one pass of it by the
 * other, as records of co-linear runs read from node lengths alone: first the
 * heaviest chain of shared passes, in whichever direction shares more, then
 * the heaviest chain of the passes still unpaired, either way, until none
 * holds `minSharedBp`. A node either walk passes more than once is paired like
 * any other, so a repeat's copies pair off while both walks have one left.
 *
 * `records: 'runs'` gives one record for each run `runsOf` cuts a chain into;
 * `'chains'` gives one record a chain, the heaviest first.
 *
 * Invariant: every `=` base of a record sits on one node at one offset in both
 * walks, passed the same way on `+` and opposite ways on `-`; and the records'
 * `=` bases and `droppedBases` add up to the bases both walks pass, each node
 * counted as many times as the walk passing it fewer times passes it. `droppedBases` are the bases no record holds: those left
 * once no chain holds `minSharedBp`, and under `'runs'` those of each run left
 * out. A chain with no run to state leaves the pairs later chains choose from,
 * its passes free for other pairs.
 */
export function sharedNodeAligner(
  nodes: Map<number, WalkNode>,
  {
    minSharedBp = MIN_SHARED_BP,
    records: cut = 'runs',
  }: {
    minSharedBp?: number
    records?: 'runs' | 'chains'
  } = {},
) {
  const walks = new Map<WalkFragment, Walk>()
  const walkFor = (fragment: WalkFragment) => {
    let walk = walks.get(fragment)
    if (walk === undefined) {
      walk = walkOf(nodes, fragment)
      walks.set(fragment, walk)
    }
    return walk
  }
  return (queryFragment: WalkFragment, targetFragment: WalkFragment) => {
    const query = walkFor(queryFragment)
    const target = walkFor(targetFragment)
    const columns = target.ids.length
    const usedQuery = new Uint8Array(query.ids.length)
    const usedTarget = new Uint8Array(columns)
    const records: PairChain[] = []
    let anchors = anchorsOf(query, target)
    let best = heavierChain(anchors, columns)
    while (best.weight > 0 && best.weight >= minSharedBp) {
      const runs =
        cut === 'runs'
          ? runsOf(query, target, anchors, best.chain, minSharedBp)
          : [best.chain]
      for (const run of runs) {
        records.push(recordOf(query, target, anchors, run, best.strand))
        for (const k of run) {
          usedQuery[anchors.query[k]!] = 1
          usedTarget[anchors.target[k]!] = 1
        }
      }
      const live = anchors
      const unstated = new Set(runs.length > 0 ? [] : best.chain)
      anchors = keepAnchors(
        live,
        k =>
          !unstated.has(k) &&
          !usedQuery[live.query[k]!] &&
          !usedTarget[live.target[k]!],
      )
      best = heavierChain(anchors, columns)
    }
    return {
      records,
      droppedBases: unpairedBases(nodes, query, target, usedQuery, usedTarget),
      queryPaired: usedQuery,
      targetPaired: usedTarget,
    }
  }
}
