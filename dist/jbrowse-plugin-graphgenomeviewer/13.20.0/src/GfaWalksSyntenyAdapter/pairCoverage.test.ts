import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

import { sharedNodeAligner } from './sharedNodePairs.ts'
import { lanePairAligner, lanePairReading } from './walkLanes.ts'

import type { WalkFragment, WalkNode } from '@gmod/gfa-tabix'

// Invariant of a lane pair's records: every base on a node both walks pass
// is under a ribbon, each node counted as many times as the walk passing it
// fewer times passes it, but for runs too short for a record (under 100 bp);
// and every ribbon base sits on the same node, direction and offset in both
// walks, no base under two ribbons.
const UNDRAWN_MAX_BP = 100

interface Drawn {
  queryStart: number
  queryEnd: number
  targetStart: number
  targetEnd: number
  strand: string
  edits: [string, number][]
}

interface Cut {
  nodes: [number, number][]
  fragments: { name: string; hapStart: number; ids: number[]; rev: number[] }[]
}

function fragmentOf(name: string, ids: number[], rev: number[]) {
  return {
    name,
    fragStart: 0,
    hapStart: 0,
    hapEnd: 0,
    ids: Int32Array.from(ids),
    rev: Uint8Array.from(rev),
    refStarts: new Float64Array(ids.length),
    against: new Uint8Array(ids.length),
    trimmedBefore: 0,
    trimmedAfter: 0,
  }
}

function nodesOf(lengths: [number, number][]) {
  return new Map<number, WalkNode>(
    lengths.map(([id, length]) => [
      id,
      {
        refName: 'chr1',
        start: 0,
        end: length,
        rank: 1,
        passes: 1,
        onWindow: true,
      },
    ]),
  )
}

// gfa-to-tabix's GRCh38 walk file of HPRC release 2, as the lanes fetch cuts
// it over chr1:103,610,000-103,760,000 for eight haplotypes
const cut: Cut = JSON.parse(
  gunzipSync(
    readFileSync(require.resolve('./test_data/amy1-cut.json.gz')),
  ).toString(),
)
const amy1Nodes = nodesOf(cut.nodes)
const amy1 = cut.fragments.map(({ name, ids, rev }) =>
  fragmentOf(name, ids, rev),
)

function stepStarts(nodes: Map<number, WalkNode>, ids: Int32Array) {
  const at = new Float64Array(ids.length + 1)
  ids.forEach((id, i) => {
    const node = nodes.get(id)
    at[i + 1] = at[i]! + (node ? node.end - node.start : 0)
  })
  return at
}

function stepAt(at: Float64Array, base: number) {
  let lo = 0
  let hi = at.length - 2
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (at[mid]! <= base) {
      lo = mid
    } else {
      hi = mid - 1
    }
  }
  return lo
}

function sharedBases(
  nodes: Map<number, WalkNode>,
  query: WalkFragment,
  target: WalkFragment,
) {
  const passes = (ids: Int32Array) => {
    const counts = new Map<number, number>()
    for (const id of ids) {
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return counts
  }
  const theirs = passes(target.ids)
  let bases = 0
  for (const [id, count] of passes(query.ids)) {
    const node = nodes.get(id)
    bases +=
      Math.min(count, theirs.get(id) ?? 0) * (node ? node.end - node.start : 0)
  }
  return bases
}

function ribbonCheck(
  nodes: Map<number, WalkNode>,
  query: WalkFragment,
  target: WalkFragment,
  records: Drawn[],
) {
  const queryAt = stepStarts(nodes, query.ids)
  const targetAt = stepStarts(nodes, target.ids)
  const queryUsed = new Uint8Array(queryAt.at(-1)!)
  const targetUsed = new Uint8Array(targetAt.at(-1)!)
  const nodeBase = (at: Float64Array, i: number, base: number, rev: number) =>
    rev ? at[i + 1]! - 1 - base : base - at[i]!
  let forward = 0
  let reversed = 0
  let misplaced = 0
  let reused = 0
  let unspanned = 0
  for (const {
    queryStart,
    queryEnd,
    targetStart,
    targetEnd,
    strand,
    edits,
  } of records) {
    const turned = strand === '-'
    let q = 0
    let t = 0
    for (const [op, n] of edits) {
      if (op === '=') {
        for (let k = 0; k < n; k++) {
          const tb = targetStart + t + k
          const qb = turned ? queryEnd - 1 - q - k : queryStart + q + k
          const ti = stepAt(targetAt, tb)
          const qi = stepAt(queryAt, qb)
          const placed =
            query.ids[qi] === target.ids[ti] &&
            (query.rev[qi] === target.rev[ti]) === !turned &&
            nodeBase(queryAt, qi, qb, query.rev[qi]!) ===
              nodeBase(targetAt, ti, tb, target.rev[ti]!)
          misplaced += placed ? 0 : 1
          reused += queryUsed[qb] || targetUsed[tb] ? 1 : 0
          queryUsed[qb] = 1
          targetUsed[tb] = 1
        }
        if (turned) {
          reversed += n
        } else {
          forward += n
        }
      }
      q += op === 'D' ? 0 : n
      t += op === 'I' ? 0 : n
    }
    unspanned +=
      q === queryEnd - queryStart && t === targetEnd - targetStart ? 0 : 1
  }
  return { forward, reversed, misplaced, reused, unspanned }
}

function breaches(
  nodes: Map<number, WalkNode>,
  query: WalkFragment,
  target: WalkFragment,
  records: Drawn[],
) {
  const { forward, reversed, misplaced, reused, unspanned } = ribbonCheck(
    nodes,
    query,
    target,
    records,
  )
  const shared = sharedBases(nodes, query, target)
  const undrawn = shared - forward - reversed
  return [
    ...(undrawn < UNDRAWN_MAX_BP
      ? []
      : [`${undrawn} of ${shared} shared bases under no ribbon`]),
    ...(misplaced ? [`${misplaced} misplaced`] : []),
    ...(reused ? [`${reused} reused`] : []),
    ...(unspanned ? [`${unspanned} records' edits miss their extents`] : []),
  ]
}

const haplotypeOf = (name: string) => name.split('#').slice(0, 2).join('#')
const amy1Pairs = amy1.flatMap((query, i) =>
  amy1
    .slice(0, i)
    .filter(target => haplotypeOf(target.name) !== haplotypeOf(query.name))
    .map(target => [query.name, target.name, query, target] as const),
)
const named = (prefix: string) =>
  amy1.find(fragment => fragment.name.startsWith(`${prefix}#`))!

test.each(amy1Pairs)(
  'AMY1: %s against %s draws every shared base but under 100 bp, each on its node, direction and offset in both walks',
  (_, __, query, target) => {
    const records = lanePairAligner(amy1Nodes)(query, target)
    expect(breaches(amy1Nodes, query, target, records)).toEqual([])
  },
)

test.each(amy1Pairs)(
  'AMY1: %s against %s counts as dropped exactly the shared bases its ribbons leave',
  (_, __, query, target) => {
    const { records, droppedBases } = sharedNodeAligner(amy1Nodes)(
      query,
      target,
    )
    const { forward, reversed } = ribbonCheck(amy1Nodes, query, target, records)
    expect(forward + reversed + droppedBases).toBe(
      sharedBases(amy1Nodes, query, target),
    )
  },
)

test('AMY1: HG02055#1 against HG01123#1, sharing stretches each way, draws reverse-strand records', () => {
  const query = named('HG02055#1')
  const target = named('HG01123#1')
  const records = lanePairAligner(amy1Nodes)(query, target)
  const { forward, reversed } = ribbonCheck(amy1Nodes, query, target, records)
  expect(forward + reversed).toBe(sharedBases(amy1Nodes, query, target))
  expect(reversed).toBeGreaterThan(10_000)
  expect(
    records.filter(record => record.strand === '-').length,
  ).toBeGreaterThan(0)
})

describe('planted breaks fail the check', () => {
  const query = named('HG02055#1')
  const target = named('HG01123#1')
  const records = lanePairAligner(amy1Nodes)(query, target)
  const check = (planted: Drawn[]) =>
    breaches(amy1Nodes, query, target, planted)
  const at = stepStarts(amy1Nodes, query.ids)
  const shiftedByANode = (record: Drawn) => {
    const i = stepAt(at, record.queryStart)
    const shift = at[i + 1]! - at[i]!
    return {
      ...record,
      queryStart: record.queryStart + shift,
      queryEnd: record.queryEnd + shift,
    }
  }

  test('as aligned, none', () => {
    expect(check(records)).toEqual([])
  })

  test('a record shifted by a node', () => {
    expect(
      check(records.map((r, k) => (k === 0 ? shiftedByANode(r) : r))),
    ).toContainEqual(expect.stringMatching(/misplaced/))
  })

  test("a record's strand flipped", () => {
    expect(
      check(
        records.map((r, k) =>
          k === 1 ? { ...r, strand: r.strand === '-' ? '+' : '-' } : r,
        ),
      ),
    ).toContainEqual(expect.stringMatching(/misplaced/))
  })

  test('a record dropped', () => {
    expect(check(records.slice(0, -1))).toContainEqual(
      expect.stringMatching(/under no ribbon/),
    )
  })
})

// Upper lane >1>2>3>4>5>2>3>4, a tandem copy of 2-4, and lower lane
// >1>2>3>4>5<4<3<2, the copy turned: 2-4 holds 1.5 kb, 1 and 5 2 kb each
const duplicationNodes = nodesOf([
  [1, 2000],
  [2, 500],
  [3, 500],
  [4, 500],
  [5, 2000],
])
const tandem = fragmentOf(
  'HG002#1#chr1',
  [1, 2, 3, 4, 5, 2, 3, 4],
  [0, 0, 0, 0, 0, 0, 0, 0],
)
const turnedCopy = fragmentOf(
  'HG002#2#chr1',
  [1, 2, 3, 4, 5, 4, 3, 2],
  [0, 0, 0, 0, 0, 1, 1, 1],
)
const drawn = (records: Drawn[]) =>
  records.map(({ queryStart, queryEnd, targetStart, targetEnd, strand }) => ({
    query: `${queryStart}-${queryEnd}`,
    target: `${targetStart}-${targetEnd}`,
    strand,
  }))

test('a turned copy of a stretch both walks pass twice is a reverse-strand record of its own', () => {
  const records = lanePairAligner(duplicationNodes)(turnedCopy, tandem)
  expect(drawn(records)).toEqual([
    { query: '0-5500', target: '0-5500', strand: '+' },
    { query: '5500-7000', target: '5500-7000', strand: '-' },
  ])
  expect(breaches(duplicationNodes, turnedCopy, tandem, records)).toEqual([])
})

test('a lane pair states each lane’s bases on nodes both lanes walk, either more than once, that no record pairs', () => {
  const lone = fragmentOf('HG002#2#chr1', [1, 2, 3, 4, 5], [0, 0, 0, 0, 0])
  const { records, queryBp, targetBp } = lanePairReading(
    duplicationNodes,
    [lone],
    [tandem],
  )
  expect(records.map(({ chain }) => drawn([chain])[0])).toEqual([
    { query: '0-5500', target: '0-5500', strand: '+' },
  ])
  expect({ queryBp, targetBp }).toEqual({ queryBp: 0, targetBp: 1500 })
})

test('a lane pair with no record still states its bases on nodes either lane walks twice', () => {
  const short = nodesOf([[1, 50]])
  const { records, queryBp, targetBp } = lanePairReading(
    short,
    [fragmentOf('HG002#2#chr1', [1], [0])],
    [fragmentOf('HG002#1#chr1', [1, 1], [0, 0])],
  )
  expect(records).toEqual([])
  expect({ queryBp, targetBp }).toEqual({ queryBp: 50, targetBp: 100 })
})
