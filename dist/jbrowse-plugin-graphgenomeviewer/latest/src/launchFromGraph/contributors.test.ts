import { PathVisits } from '@jbrowse/bandage-core/pathVisits'
import { expect, test } from 'vitest'

import {
  contributingAssemblies,
  locString,
  nodeAssemblySpans,
  nodeOwnLocation,
  nodeVisitFields,
  offReferenceContigs,
  resolveContributors,
  resolveLocationAssembly,
} from './contributors'

import type { Graph, GraphNode } from '@jbrowse/bandage-core/types'

function node(
  id: string,
  refName: string,
  start: number,
  length: number,
  rank: number,
): GraphNode {
  return {
    id,
    name: id,
    length,
    depth: 1,
    stable: { refName, start, rank },
  }
}

function graph(nodes: GraphNode[]): Graph {
  return { name: 'test', nodes, edges: [] }
}

test('a node states its own assembly and coordinates', () => {
  expect(nodeOwnLocation(node('s1', 'CFT073#1#chr', 1044024, 226, 2))).toEqual({
    sample: 'CFT073',
    haplotype: 'CFT073#1',
    refName: 'chr',
    start: 1044024,
    end: 1044250,
  })
})

// A plain-GFA segment has no SN/SO at all, so it belongs to no assembly. The
// launch has nothing to offer for it, which is different from offering the
// reference by default.
test('an unanchored node has no location', () => {
  expect(
    nodeOwnLocation({ id: 's1', name: 's1', length: 10, depth: 1 }),
  ).toBeUndefined()
})

test('a node placed by a walk that states no start has no location, nor its assembly a span', () => {
  const unstated = node('s1', 'CFT073#1#chr', 1044024, 226, 2)
  unstated.stable = { ...unstated.stable!, startUnstated: true }
  expect(nodeOwnLocation(unstated)).toBeUndefined()
  expect(contributingAssemblies(graph([unstated]))).toEqual([])
})

test('contributors are the assemblies named on the segments, reference first', () => {
  const contributors = contributingAssemblies(
    graph([
      node('s1', 'K12#1#chr', 1000, 500, 0),
      node('s2', 'K12#1#chr', 2000, 500, 0),
      node('s3', 'Sakai#1#chr', 90000, 300, 1),
      node('s4', 'CFT073#1#chr', 5000, 100, 2),
    ]),
  )
  // reference first, then by name, matching the sample-rows layout's rows
  expect(contributors.map(c => c.sample)).toEqual(['K12', 'CFT073', 'Sakai'])
  expect(contributors[0]).toEqual({
    sample: 'K12',
    haplotype: 'K12#1',
    refName: 'chr',
    start: 1000,
    end: 2500,
    rank: 0,
    weight: 2,
  })
})

// A sample contributing sequence from a distant duplication would otherwise
// yield a locus spanning both, and a linear view opened on it shows neither.
test('a distant second locus does not widen a contributor to cover both', () => {
  const [sakai] = contributingAssemblies(
    graph([
      node('s1', 'K12#1#chr', 0, 10000, 0),
      node('s2', 'Sakai#1#chr', 50000, 400, 1),
      node('s3', 'Sakai#1#chr', 50600, 400, 1),
      node('s4', 'Sakai#1#chr', 3000000, 100, 1),
    ]),
    { maxGap: 10000 },
  ).filter(c => c.sample === 'Sakai')
  expect(sakai).toEqual({
    sample: 'Sakai',
    haplotype: 'Sakai#1',
    refName: 'chr',
    start: 50000,
    end: 51000,
    rank: 1,
    weight: 3,
  })
})

// A session that has loaded exactly these assemblies, under exactly these names.
const loaded =
  (...names: string[]) =>
  (sample: string) =>
    names.includes(sample) ? sample : undefined

// The HPRC case: hundreds of contributing haplotypes, one loaded assembly. Only
// the reference can be opened, and that is the honest answer rather than a menu
// full of items that would fail.
test('only contributors naming a loaded assembly are openable', () => {
  const contributors = contributingAssemblies(
    graph([
      node('s1', 'GRCh38#0#chr6', 31000000, 5000, 0),
      node('s2', 'HG02717#1#chr6', 12000, 300, 1),
      node('s3', 'HG00438#2#chr6', 900000, 300, 1),
    ]),
  )
  expect(contributors).toHaveLength(3)
  expect(resolveContributors(contributors, loaded('hg38'))).toEqual([])
  expect(
    resolveContributors(contributors, loaded('GRCh38', 'hg38')).map(
      c => c.sample,
    ),
  ).toEqual(['GRCh38'])
})

// The graph's spelling of an assembly and the session's need not agree: HPRC
// writes `CHM13` where the assembly is UCSC's `hs1`. The launch has to name the
// assembly, so the resolver's answer replaces the sample.
test('a contributor resolves through an assembly alias, under its own name', () => {
  const contributors = contributingAssemblies(
    graph([
      node('s1', 'GRCh38#0#chr17', 83000000, 5000, 0),
      node('s2', 'CHM13#0#chr17', 83899576, 142227, 61),
    ]),
  )
  const resolve = (sample: string) =>
    sample === 'CHM13' ? 'hs1' : sample === 'GRCh38' ? 'hg38' : undefined
  expect(resolveContributors(contributors, resolve).map(c => c.sample)).toEqual(
    ['hg38', 'hs1'],
  )
  // and the locus travels with it, rather than being dropped on rename
  expect(
    resolveContributors(contributors, resolve).find(c => c.sample === 'hs1'),
  ).toMatchObject({ refName: 'chr17', start: 83899576, end: 84041803 })
})

test('two haplotypes on one contig name do not share a bare-sample assembly', () => {
  const contributors = contributingAssemblies(
    graph([
      node('s1', 'GRCh38#0#chr6', 31000000, 5000, 0),
      node('s2', 'HG002#1#chr6', 31100000, 300, 1),
      node('s3', 'HG002#2#chr6', 31050000, 300, 1),
    ]),
  )
  const bySample = (sample: string) =>
    ({ HG002: 'HG002', 'HG002#2': 'HG002.2', GRCh38: 'hg38' })[sample]
  expect(
    resolveContributors(contributors, bySample).map(c => [
      c.sample,
      c.haplotype,
    ]),
  ).toEqual([
    ['hg38', 'GRCh38#0'],
    ['HG002.2', 'HG002#2'],
  ])
})

test('where a cut has walks, each opens on the whole stretch it covers, whether or not a node is named for it, and the reference once', () => {
  const g = {
    ...graph([
      node('s1', 'GRCh38#0#chr6', 31000, 5000, 0),
      node('s2', 'HG002#1#CM1', 700, 300, 1),
      node('s3', 'CHM13#0#chr6', 40, 10, 2),
    ]),
    referencePath: 'GRCh38#0#chr6',
  }
  const contributors = contributingAssemblies(g, {
    walks: [
      { name: 'GRCh38#0#chr6', sample: 'GRCh38', start: 31000, length: 5000 },
      { name: 'HG002#1#CM1', sample: 'HG002', start: 100, length: 5300 },
      { name: 'HG002#2#CM2', sample: 'HG002', start: 900, length: 5000 },
      {
        name: 'NA1#1#c',
        sample: 'NA1',
        start: 0,
        length: 5000,
        startUnstated: true,
      },
    ],
  })
  expect(
    contributors.map(c => [c.haplotype, c.refName, c.start, c.end, c.rank]),
  ).toEqual([
    ['GRCh38#0', 'chr6', 31000, 36000, 0],
    ['CHM13#0', 'chr6', 40, 50, 2],
    ['HG002#1', 'CM1', 100, 5400, 1],
    ['HG002#2', 'CM2', 900, 5900, 1],
  ])
})

test('a haplotype opens on no bare-sample assembly where the other passes a contig of the same name, though it opens on another', () => {
  const g = {
    ...graph([node('s1', 'GRCh38#0#chr6', 31000, 5000, 0)]),
    referencePath: 'GRCh38#0#chr6',
    paths: ['HG002#1#chr6', 'HG002#2#chr6', 'HG002#2#chr6_alt'].map(name => ({
      name,
      nodeIds: ['s1'],
    })),
  }
  const walk = (name: string, length: number) => ({
    name,
    sample: 'HG002',
    start: 100,
    length,
  })
  const contributors = contributingAssemblies(g, {
    walks: [
      walk('HG002#1#chr6', 5000),
      walk('HG002#2#chr6', 200),
      walk('HG002#2#chr6_alt', 4800),
    ],
  })
  const resolve = (sample: string) =>
    ({ HG002: 'hg002', GRCh38: 'hg38' })[sample]
  expect(
    resolveContributors(contributors, resolve, g).map(c => [
      c.sample,
      c.refName,
    ]),
  ).toEqual([
    ['hg38', 'chr6'],
    ['hg002', 'chr6_alt'],
  ])
})

test("a haplotype x is drawn along is offered beside the cut's own reference", () => {
  const g = {
    ...graph([node('s1', 'HG002#1#CM1', 100, 5000, 0)]),
    referencePath: 'HG002#1#CM1',
  }
  const ranks = contributingAssemblies(g, {
    walks: [
      { name: 'GRCh38#0#chr6', sample: 'GRCh38', start: 31000, length: 5000 },
      { name: 'HG002#1#CM1', sample: 'HG002', start: 100, length: 5000 },
    ],
    reference: 'GRCh38#0#chr6',
  }).map(c => [c.haplotype, c.rank])
  expect(ranks).toEqual([
    ['GRCh38#0', 0],
    ['HG002#1', 1],
  ])
})

test('a node on both haplotypes of a contig name is placed on neither by the bare sample, and on the one an assembly is named for', () => {
  const shared = node('s7', 'B#1#chr1', 104, 6, 1)
  const g = {
    ...graph([shared]),
    pathVisits: PathVisits.from([
      [
        's7',
        [
          { path: 'B#1#chr1', sample: 'B', start: 104, strand: '+' },
          { path: 'B#2#chr1', sample: 'B', start: 9004, strand: '+' },
        ],
      ],
    ]),
    paths: [
      { name: 'B#1#chr1', nodeIds: ['s7'], start: 104, end: 110 },
      { name: 'B#2#chr1', nodeIds: ['s7'], start: 9004, end: 9010 },
    ],
  }
  const placed = (names: Record<string, string>) =>
    nodeAssemblySpans(g, shared, sample => names[sample]).map(
      ({ assemblyName, start }) => [assemblyName, start],
    )
  expect(placed({ B: 'B' })).toEqual([])
  expect(placed({ B: 'B', 'B#2': 'B.2' })).toEqual([['B.2', 9004]])
  expect(offReferenceContigs(g, sample => ({ B: 'B' })[sample])).toEqual([])
})

test('a locstring is 1-based inclusive', () => {
  expect(
    locString({
      sample: 'K12',
      haplotype: undefined,
      refName: 'chr',
      start: 0,
      end: 100,
    }),
  ).toBe('chr:1-100')
})

// HPRC release 2.1 names every node `sample#hap#contig`, so one sample is two
// contributors, and a session holding both haplotypes opens the right one; a
// haplotype loaded under its bare sample name still resolves, at sample depth.
test('a haplotype-named graph contributes per haplotype, resolved at that depth before the sample', () => {
  const contributors = contributingAssemblies(
    graph([
      node('s1', 'GRCh38#0#chr6', 32517112, 304, 0),
      node('s2', 'NA20809#2#CM094351.1', 32495296, 1780, 10),
      node('s3', 'NA20809#1#CM094300.1', 32495000, 900, 11),
    ]),
  )
  expect(contributors.map(c => [c.sample, c.haplotype])).toEqual([
    ['GRCh38', 'GRCh38#0'],
    ['NA20809', 'NA20809#1'],
    ['NA20809', 'NA20809#2'],
  ])
  const byHaplotype = (sample: string) =>
    ({ 'NA20809#2': 'NA20809.2', 'NA20809#1': 'NA20809.1', GRCh38: 'hg38' })[
      sample
    ]
  expect(
    resolveContributors(contributors, byHaplotype).map(c => c.sample),
  ).toEqual(['hg38', 'NA20809.1', 'NA20809.2'])
  const bySample = (sample: string) =>
    sample === 'NA20809' ? 'NA20809' : sample === 'GRCh38' ? 'hg38' : undefined
  expect(
    resolveContributors(contributors, bySample).map(c => [c.sample, c.refName]),
  ).toEqual([
    ['hg38', 'chr6'],
    ['NA20809', 'CM094300.1'],
    ['NA20809', 'CM094351.1'],
  ])
  expect(
    resolveLocationAssembly(byHaplotype, {
      sample: 'NA20809',
      haplotype: 'NA20809#2',
      refName: 'c',
    }),
  ).toBe('NA20809.2')
  expect(
    resolveLocationAssembly(bySample, {
      sample: 'NA20809',
      haplotype: 'NA20809#2',
      refName: 'c',
    }),
  ).toBe('NA20809')
  expect(
    resolveLocationAssembly(bySample, {
      sample: 'K12',
      haplotype: undefined,
      refName: 'c',
    }),
  ).toBeUndefined()
})

test("a node's spans are where each walk through it passes it, on loaded assemblies", () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  const g = {
    ...graph([allele]),
    pathVisits: PathVisits.from([
      [
        's7',
        [
          {
            path: 'GRCh38#0#chr6',
            sample: 'GRCh38',
            start: 31000,
            strand: '+',
          },
          { path: 'HG002#1#CM1', sample: 'HG002', start: 500, strand: '+' },
          { path: 'HG002#2#CM2', sample: 'HG002', start: 9100, strand: '-' },
          { path: 'NA1#1#chr6', sample: 'NA1', start: 40, strand: '+' },
        ],
      ],
    ]),
  }
  const resolve = (sample: string) =>
    ({ GRCh38: 'hg38', 'HG002#1': 'HG002.1', 'HG002#2': 'HG002.2' })[sample]
  expect(nodeAssemblySpans(g, allele, resolve, 'hg38')).toEqual([
    { assemblyName: 'HG002.1', refName: 'CM1', start: 500, end: 800 },
    { assemblyName: 'HG002.2', refName: 'CM2', start: 9100, end: 9400 },
  ])
})

test('on a graph folded to threads, a node is placed only by its own location, since the walks passing it are not placed by their own bp', () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  const g = {
    ...graph([allele]),
    threadFold: {
      belowBp: 1000,
      haplotypes: 2,
      walks: 2,
      stepless: 0,
      departing: [],
    },
    pathVisits: PathVisits.from([
      [
        's7',
        [
          { path: 'HG002#1#CM1', sample: 'HG002', start: 500, strand: '+' },
          { path: 'HG002#2#CM2', sample: 'HG002', start: 9100, strand: '-' },
        ],
      ],
    ]),
  }
  const resolve = (sample: string) =>
    ({ 'HG002#1': 'HG002.1', 'HG002#2': 'HG002.2' })[sample]
  expect(nodeAssemblySpans(g, allele, resolve, 'hg38')).toEqual([
    { assemblyName: 'HG002.1', refName: 'CM1', start: 500, end: 800 },
  ])
})

test('a folded walk-read graph places a node on no haplotype, since its own location is one walk picked by name', () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  const g = {
    ...graph([allele]),
    anchoredBy: 'paths' as const,
    threadFold: {
      belowBp: 1000,
      haplotypes: 2,
      walks: 2,
      stepless: 0,
      departing: [],
    },
    pathVisits: PathVisits.from([
      [
        's7',
        [
          { path: 'HG002#1#CM1', sample: 'HG002', start: 500, strand: '+' },
          { path: 'HG002#2#CM2', sample: 'HG002', start: 9100, strand: '-' },
        ],
      ],
    ]),
  }
  const resolve = (sample: string) =>
    ({ 'HG002#1': 'HG002.1', 'HG002#2': 'HG002.2' })[sample]
  expect(nodeAssemblySpans(g, allele, resolve, 'hg38')).toEqual([])
})

test("a folded site's node is placed by each carrier the walk file states, at that carrier's own start and length", () => {
  const allele = {
    ...node('ins:163319511:1769:163324573', 'GRCh38#0#chr6', 0, 1769, 1),
    carriers: [
      { path: 'NA20809#2#CM094351.1', start: 32_495_297, bp: 1780 },
      { path: 'HG00097#1#CM1', start: 900, bp: 1769 },
    ],
  }
  const g = {
    ...graph([allele]),
    anchoredBy: 'paths' as const,
    threadFold: {
      belowBp: 1000,
      haplotypes: 2,
      walks: 2,
      stepless: 0,
      departing: [],
    },
  }
  const resolve = (sample: string) =>
    ({ 'NA20809#2': 'NA20809.2', 'HG00097#1': 'HG00097.1' })[sample]
  expect(nodeAssemblySpans(g, allele, resolve, 'hg38')).toEqual([
    {
      assemblyName: 'NA20809.2',
      refName: 'CM094351.1',
      start: 32_495_297,
      end: 32_497_077,
    },
    { assemblyName: 'HG00097.1', refName: 'CM1', start: 900, end: 2669 },
  ])
})

test('a walk whose record states no start places no node on its assembly, as its visits count from a 0 it does not state', () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  const g = {
    ...graph([allele]),
    paths: [
      { name: 'HG002#1#CM1', nodeIds: ['s7'], start: 500, end: 800 },
      { name: 'HG002#2#CM2', nodeIds: ['s7'], start: 0 },
    ],
    pathVisits: PathVisits.from([
      [
        's7',
        [
          { path: 'HG002#1#CM1', sample: 'HG002', start: 500, strand: '+' },
          { path: 'HG002#2#CM2', sample: 'HG002', start: 0, strand: '+' },
        ],
      ],
    ]),
  }
  const resolve = (sample: string) =>
    ({ 'HG002#1': 'HG002.1', 'HG002#2': 'HG002.2' })[sample]
  expect(nodeAssemblySpans(g, allele, resolve, 'hg38')).toEqual([
    { assemblyName: 'HG002.1', refName: 'CM1', start: 500, end: 800 },
  ])
})

test('a walk whose record states a span its own steps do not fill places no node on its assembly, as its visits count bp the record does not state', () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  const g = {
    ...graph([allele]),
    paths: [
      { name: 'HG002#1#CM1', nodeIds: ['s7'], start: 500, end: 800 },
      { name: 'HG002#2#CM2', nodeIds: ['s7'], start: 9100, end: 9200 },
    ],
    pathVisits: PathVisits.from([
      [
        's7',
        [
          { path: 'HG002#1#CM1', sample: 'HG002', start: 500, strand: '+' },
          { path: 'HG002#2#CM2', sample: 'HG002', start: 9100, strand: '-' },
        ],
      ],
    ]),
  }
  const resolve = (sample: string) =>
    ({ 'HG002#1': 'HG002.1', 'HG002#2': 'HG002.2' })[sample]
  expect(nodeAssemblySpans(g, allele, resolve, 'hg38')).toEqual([
    { assemblyName: 'HG002.1', refName: 'CM1', start: 500, end: 800 },
  ])
})

test("a node's details list every walk's pass through it, loaded assembly or not, with its strand and each revisit", () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  const g = {
    ...graph([allele]),
    pathVisits: PathVisits.from([
      [
        's7',
        [
          { path: 'HG002#2#CM2', sample: 'HG002', start: 9100, strand: '-' },
          { path: 'NA1#1#chr6', sample: 'NA1', start: 40, strand: '+' },
          { path: 'NA1#1#chr6', sample: 'NA1', start: 2040, strand: '+' },
        ],
      ],
    ]),
  }
  expect(nodeVisitFields(g, allele)).toEqual({
    visitCount: 3,
    visits: [
      'HG002#2 CM2:9,101-9,400 (-)',
      'NA1#1 chr6:41-340 (+)',
      'NA1#1 chr6:2,041-2,340 (+)',
    ],
  })
})

test("a folded site's details list each carrier at its own length, with no strand", () => {
  const allele = {
    ...node('ins:1', 'GRCh38#0#chr6', 0, 1769, 1),
    carriers: [{ path: 'NA20809#2#CM094351.1', start: 100, bp: 1780 }],
  }
  const g = {
    ...graph([allele]),
    threadFold: {
      belowBp: 1000,
      haplotypes: 1,
      walks: 1,
      stepless: 0,
      departing: [],
    },
  }
  expect(nodeVisitFields(g, allele)).toEqual({
    visitCount: 1,
    visits: ['NA20809#2 CM094351.1:101-1,880'],
  })
})

test("a node's details list 500 passes of a node visited more often, and count them all", () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 10, 1)
  const passes = Array.from({ length: 501 }, (_, i) => ({
    path: 'HG002#1#CM1',
    sample: 'HG002',
    start: i * 10,
    strand: '+' as const,
  }))
  const fields = nodeVisitFields(
    { ...graph([allele]), pathVisits: PathVisits.from([['s7', passes]]) },
    allele,
  )
  expect(fields.visitCount).toBe(501)
  expect(fields.visits).toHaveLength(500)
})

test('the steps of the walks are summed once a graph, not once a node read', () => {
  const nodes = [
    node('s1', 'GRCh38#0#chr6', 0, 100, 0),
    node('s2', 'GRCh38#0#chr6', 100, 100, 0),
  ]
  let summed = 0
  const g: Graph = {
    ...graph(nodes),
    paths: [
      {
        name: 'HG002#1#CM1:1-200',
        get nodeIds() {
          summed++
          return ['s1', 's2']
        },
      },
    ],
  }
  nodeVisitFields(g, nodes[0]!)
  const once = summed
  expect(once).toBeGreaterThan(0)
  nodeVisitFields(g, nodes[1]!)
  expect(summed).toBe(once)
})

test('a node no walk visits adds no visit fields to its details', () => {
  const allele = node('s7', 'HG002#1#CM1', 500, 300, 1)
  expect(nodeVisitFields(graph([allele]), allele)).toEqual({})
})

test("a cut with walks reads genes only off its shown haplotypes' sequence", () => {
  const g = {
    ...graph([
      node('s1', 'GRCh38#0#chr17', 63_488_000, 500, 0),
      node('s2', 'HG00099#2#CM2', 1000, 289, 1),
      node('s3', 'HG00097#1#CM1', 2000, 289, 1),
    ]),
    paths: [
      { name: 'GRCh38#0#chr17', nodeIds: ['s1'] },
      { name: 'HG00097#1#CM1', nodeIds: ['s1', 's3'] },
    ],
  }
  const resolve = (sample: string) =>
    ({ GRCh38: 'hg38', 'HG00097#1': 'HG00097.1', 'HG00099#2': 'HG00099.2' })[
      sample
    ]
  expect(
    offReferenceContigs(g, resolve, 'hg38').map(c => c.stableRefName),
  ).toEqual(['HG00097#1#CM1'])
  expect(
    offReferenceContigs({ ...g, paths: [] }, resolve, 'hg38').map(
      c => c.stableRefName,
    ),
  ).toEqual(['HG00099#2#CM2', 'HG00097#1#CM1'])
})

// a tube map draws s1 and s2 as one box named for s1, and keeps its visits
test('a merged box is placed over every member each walk passes, whichever way it runs', () => {
  const members = [
    node('s1', 'ref', 0, 1000, 0),
    node('s2', 'ref', 1000, 500, 0),
  ]
  const box = node('s1', 'ref', 0, 1500, 0)
  const pass = (path: string, start: number, strand: '+' | '-') => ({
    path,
    sample: path.split('#')[0]!,
    start,
    strand,
  })
  const g = {
    ...graph(members),
    pathVisits: PathVisits.from([
      [
        's1',
        [
          pass('FWD#1#f', 0, '+'),
          pass('REV#1#r', 1000, '-'),
          pass('TWICE#1#t', 0, '+'),
          pass('TWICE#1#t', 9000, '+'),
        ],
      ],
      [
        's2',
        [
          pass('FWD#1#f', 1000, '+'),
          pass('REV#1#r', 500, '-'),
          pass('PART#1#p', 40, '+'),
          pass('TWICE#1#t', 1000, '+'),
          pass('TWICE#1#t', 10_000, '+'),
        ],
      ],
    ]),
  }
  const spans = nodeAssemblySpans(g, box, name => name, 'ref', members).map(
    s => [s.assemblyName, s.start, s.end],
  )
  expect(spans.sort()).toEqual([
    ['FWD#1', 0, 1500],
    ['PART#1', 40, 540],
    ['REV#1', 500, 2000],
    ['TWICE#1', 0, 1500],
    ['TWICE#1', 9000, 10_500],
  ])
  expect(nodeVisitFields(g, box, members)).toMatchObject({ visitCount: 5 })
})
