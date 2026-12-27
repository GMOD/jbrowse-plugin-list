import { deletionEdges } from '@jbrowse/bandage-core/deletionEdges'
import { loadGraph } from '@jbrowse/bandage-core/pipeline'
import { withWalkedSwaps } from '@jbrowse/bandage-core/rearrangements'
import { foldThreads } from '@jbrowse/bandage-core/threadFold'
import { cleanup, render, screen } from '@testing-library/react'

import { geneKey } from '../genes/geneNameThinning'
import HoverTooltip from './HoverTooltip'

import type { GraphPaneModel } from '../model'
import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'

function shown(state: Record<string, unknown>) {
  const model = {
    hoveredNode: null,
    hoveredEdge: null,
    hoveredWalkRowText: undefined,
    hoveredTubeText: undefined,
    tooltipRightPx: 8,
    deletions: [],
    genePins: [],
    ...state,
  } as unknown as GraphPaneModel
  render(<HoverTooltip model={model} chip={undefined} />)
  return screen.queryAllByText(/—/).map(el => el.textContent)
}

test('a point on both a tube and a walk row reads out one of them', () => {
  expect(
    shown({
      hoveredTubeText: { label: 'HG002#1', readout: 'node 12' },
      hoveredWalkRowText: { label: 'HG002#2', readout: '3 copies' },
    }),
  ).toEqual(['HG002#2 — 3 copies'])
})

test('a node outranks the walk row under it', () => {
  const node = { id: '7', name: 's7', length: 1200, depth: 2 }
  expect(
    shown({
      hoveredNode: '7',
      hoverNodeById: new Map([['7', node]]),
      hoveredWalkRowText: { label: 'HG002#2', readout: '3 copies' },
    }),
  ).toEqual(['s7 — 1,200 bp'])
})

const region = {
  assemblyName: 'GRCh38',
  refName: 'chr6',
  start: 0,
  end: 10_000,
}

test('a node off the reference also says where it sits on the reference', () => {
  const node = {
    id: '7',
    name: 's7',
    length: 1200,
    depth: 1,
    stable: { refName: 'HG002#1#h1tg01', start: 500, rank: 1 },
  }
  expect(
    shown({
      hoveredNode: '7',
      hoverNodeById: new Map([['7', node]]),
      graphRegion: region,
      hoveredSpan: { start: 1000, end: 2000 },
    }),
  ).toEqual([
    's7 — 1,200 bpHG002 h1tg01:501-1,700between GRCh38 chr6:1,000 and 2,001',
  ])
})

test('a backbone node reads its own location only', () => {
  const node = {
    id: '7',
    name: 's7',
    length: 1000,
    depth: 1,
    stable: { refName: 'GRCh38#0#chr6', start: 1000, rank: 0 },
  }
  expect(
    shown({
      hoveredNode: '7',
      hoverNodeById: new Map([['7', node]]),
      graphRegion: region,
      hoveredSpan: { start: 1000, end: 2000 },
    }),
  ).toEqual(['s7 — 1,000 bpGRCh38 chr6:1,001-2,000'])
})

test("a node's hover states its depth only where the file stated depths", () => {
  const node = { id: '7', name: 's7', length: 1200, depth: 2.5 }
  const hover = (depthStated: boolean) =>
    shown({
      graph: { name: 'g', nodes: [node], edges: [], depthStated },
      hoveredNode: '7',
      hoverNodeById: new Map([['7', node]]),
    })
  expect(hover(true)).toEqual(['s7 — 1,200 bp, depth 2.5'])
  cleanup()
  expect(hover(false)).toEqual(['s7 — 1,200 bp'])
})

const pinOver = (
  name: string,
  refName: string,
  onReference: boolean,
): GenePin => ({
  gene: { name, refName, start: 0, end: 100, strand: 1, exons: [] },
  exons: '',
  exonsByNode: [],
  nodeIds: new Set(['7']),
  at: { x: 0, y: 0 },
  covered: 1,
  anchored: 1,
  body: [],
  onReference,
  walks: 1,
})

test('a node and a folded node both list the genes over them, a copy off the reference with its haplotype, and count those not named at this zoom', () => {
  const tipOf = (
    node: Record<string, unknown>,
    abridged?: unknown,
    genesNotNamed: ReadonlySet<string> = new Set(),
  ) => {
    const model = {
      genesNotNamed,
      abridged,
      hoveredNode: '7',
      hoveredEdge: null,
      hoveredWalkRowText: undefined,
      hoveredTubeText: undefined,
      tooltipRightPx: 8,
      deletions: [],
      hoverNodeById: new Map([['7', node]]),
      genePins: [
        pinOver('CFH', 'GRCh38#0#chr1', true),
        pinOver('ENSG00000289697', 'HG00097#1#CM1', false),
      ],
    } as unknown as GraphPaneModel
    const { container, unmount } = render(
      <HoverTooltip model={model} chip={undefined} />,
    )
    const text = container.textContent
    unmount()
    return text
  }
  const node = { id: '7', name: 's7', length: 1200, depth: 2 }
  const genes = 'CFH, ENSG00000289697 · HG00097#1'
  expect(tipOf(node)).toContain(genes)
  const folded = tipOf({
    ...node,
    placeholder: true,
    stable: { refName: 'HG00097#1#CM1', start: 500, rank: 1 },
  })
  expect(folded).toContain(`HG00097#1: 1.2 kb here, not read yet`)
  expect(folded).not.toContain('Right-click')
  expect(folded).toContain(genes)
  const cfh = pinOver('CFH', 'GRCh38#0#chr1', true).gene
  expect(tipOf(node, undefined, new Set([geneKey(cfh)]))).toContain(
    `${genes} (1 not named at this zoom)`,
  )
})

test.each([
  [
    'can load says where the action is',
    'loadable',
    'HG00097#1: 1.2 kb here, not read yetRight-click to load HG00097#1 in full',
  ],
  [
    'is too large to read here says so, and offers nothing',
    'tooLarge',
    'HG00097#1: 1.2 kb here, too large to read in this region',
  ],
  [
    'could not be read says so, and offers nothing',
    'failed',
    'HG00097#1: 1.2 kb here, sequence could not be read',
  ],
])('a hollow node whose walk the cut %s', (_, status, text) => {
  const model = {
    abridged: {
      walks: [
        {
          name: 'HG00097#1#CM1',
          haplotype: 'HG00097#1',
          bp: 1200,
          status,
        },
      ],
    },
    hoveredNode: '7',
    hoveredEdge: null,
    hoveredWalkRowText: undefined,
    hoveredTubeText: undefined,
    tooltipRightPx: 8,
    deletions: [],
    genePins: [],
    hoverNodeById: new Map([
      [
        '7',
        {
          id: '7',
          name: 'HG00097#1#CM1:500-1700',
          length: 1200,
          depth: 1,
          placeholder: true,
          stable: { refName: 'HG00097#1#CM1', start: 500, rank: 1 },
        },
      ],
    ]),
  } as unknown as GraphPaneModel
  const { container } = render(<HoverTooltip model={model} chip={undefined} />)
  expect(container.textContent).toBe(text)
})

// HG002 takes the 1 to 3 link past node 2, 50 bp of GRCh38 chr1
const SKIP_GFA = [
  'H\tVN:Z:1.1',
  `S\t1\t${'A'.repeat(100)}`,
  `S\t2\t${'C'.repeat(50)}`,
  `S\t3\t${'G'.repeat(100)}`,
  'L\t1\t+\t2\t+\t0M',
  'L\t2\t+\t3\t+\t0M',
  'L\t1\t+\t3\t+\t0M',
  'W\tGRCh38\t0\tchr1\t0\t250\t>1>2>3',
  'W\tHG002\t1\tchr1\t0\t200\t>1>3',
].join('\n')

test("a link skipping reference sequence says how many bp of the named reference it skips, in the key's words", () => {
  const graph = loadGraph(SKIP_GFA, 'skip', { referencePath: 'GRCh38#0#chr1' })
  const deletions = deletionEdges(graph)
  const hoveredEdge = deletions[0]!.edgeIndex
  render(
    <HoverTooltip
      model={
        {
          hoveredNode: null,
          hoveredEdge,
          hoveredWalkRowText: undefined,
          hoveredTubeText: undefined,
          tooltipRightPx: 8,
          graph,
          deletions,
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(screen.getByText(/^skips /).textContent).toBe(
    'skips 50 bp of GRCh38 chr1GRCh38#0#chr1:101-15050% of the 2 haplotypes drawn',
  )
})

// HG002 reads the second and third segments in the other order
const SWAP_GFA = [
  'S\t1\t*\tLN:i:20000',
  'S\t2\t*\tLN:i:30000',
  'S\t3\t*\tLN:i:50000',
  'S\t4\t*\tLN:i:20000',
  'L\t1\t+\t2\t+\t0M',
  'L\t2\t+\t3\t+\t0M',
  'L\t3\t+\t4\t+\t0M',
  'L\t1\t+\t3\t+\t0M',
  'L\t3\t+\t2\t+\t0M',
  'L\t2\t+\t4\t+\t0M',
  'W\tGRCh38\t0\tchr1\t0\t120000\t>1>2>3>4',
  'W\tHG002\t1\tchr1\t0\t120000\t>1>3>2>4',
].join('\n')

test('a link over a block some haplotypes read in swapped order says so, and not that it skips it', () => {
  const graph = withWalkedSwaps(
    loadGraph(SWAP_GFA, 'swap', { referencePath: 'GRCh38#0#chr1' }),
  )
  const deletions = deletionEdges(graph)
  const said = deletions.map(({ edgeIndex }) => {
    const { container, unmount } = render(
      <HoverTooltip
        model={
          {
            hoveredNode: null,
            hoveredEdge: edgeIndex,
            hoveredWalkRowText: undefined,
            hoveredTubeText: undefined,
            tooltipRightPx: 8,
            graph,
            deletions,
          } as unknown as GraphPaneModel
        }
        chip={undefined}
      />,
    )
    const text = container.ownerDocument.body.textContent
    unmount()
    return text
  })
  expect(said).toEqual([
    '30,000 bp of GRCh38 chr1, swapped with the 50,000 bp after itGRCh38#0#chr1:20,001-50,00050% of the 2 haplotypes drawn',
    '50,000 bp of GRCh38 chr1, swapped with the 30,000 bp before itGRCh38#0#chr1:50,001-100,00050% of the 2 haplotypes drawn',
  ])
})

test("a link a fold drew across a haplotype's own sequence the graph leaves out says how much of whose, ahead of its ends", () => {
  const plain = loadGraph(SKIP_GFA, 'skip', { referencePath: 'GRCh38#0#chr1' })
  const hoveredEdge = plain.edges.findIndex(
    e =>
      plain.nodes.find(n => n.id === e.to)?.name === '3' &&
      plain.nodes.find(n => n.id === e.from)?.name === '1',
  )
  const graph = {
    ...plain,
    edges: plain.edges.map((e, i) =>
      i === hoveredEdge
        ? { ...e, ownNotInGraph: [{ haplotype: 'HG01123#1', bp: 167_005 }] }
        : e,
    ),
  }
  const { container } = render(
    <HoverTooltip
      model={
        {
          hoveredNode: null,
          hoveredEdge,
          hoveredWalkRowText: undefined,
          hoveredTubeText: undefined,
          tooltipRightPx: 8,
          graph,
          deletions: [],
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(container.textContent).toMatch(
    /^HG01123#1: 167 kb of its sequence here is not in the graphEdge: /,
  )
})

// SV-rep-1k-10k: HG01109's 2 bp in place of 1,839 bp of GRCh38, whose
// routed feet draw in a skip's ink, hovered as "Edge: r1 → x"
test("a padded foot a force layout routed says what its walk's run skips", () => {
  const graph = loadGraph(
    [
      `S\tr1\t${'A'.repeat(2000)}`,
      `S\tr2\t${'C'.repeat(1839)}`,
      `S\tr3\t${'G'.repeat(2000)}`,
      'S\tx\tTT',
      'L\tr1\t+\tr2\t+\t0M',
      'L\tr2\t+\tr3\t+\t0M',
      'L\tr1\t+\tx\t+\t0M',
      'L\tx\t+\tr3\t+\t0M',
      'W\tGRCh38\t0\tchr5\t0\t5839\t>r1>r2>r3',
      'W\tHG01109\t1\tc\t0\t4002\t>r1>x>r3',
    ].join('\n'),
    'replacement',
    { referencePath: 'GRCh38#0#chr5' },
  )
  const id = (name: string) => graph.nodes.find(n => n.name === name)!.id
  const hoveredEdge = graph.edges.findIndex(
    e => e.from === id('r1') && e.to === id('x'),
  )
  render(
    <HoverTooltip
      model={
        {
          hoveredNode: null,
          hoveredEdge,
          hoveredWalkRowText: undefined,
          hoveredTubeText: undefined,
          tooltipRightPx: 8,
          graph,
          deletions: deletionEdges(graph),
          deletionRoutes: { [hoveredEdge]: [{ x: 0, y: 0 }] },
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(screen.queryByText(/^skips/)?.textContent).toBe(
    'skips 1,839 bp of GRCh38 chr5GRCh38#0#chr5:2,001-3,83950% of the 2 haplotypes drawn',
  )
})

// a coarse tier's inversion of 8p23.1 hovered as "Edge: s3069+ → s3726-"
test('a link that turns strand on the reference says it is an inversion, how long and where', () => {
  const graph = loadGraph(
    [
      'S\ta\t*\tLN:i:2000\tSN:Z:GRCh38#0#chr8\tSO:i:0\tSR:i:0',
      'S\tb\t*\tLN:i:5000\tSN:Z:GRCh38#0#chr8\tSO:i:2000\tSR:i:0',
      'S\tc\t*\tLN:i:2000\tSN:Z:GRCh38#0#chr8\tSO:i:7000\tSR:i:0',
      'L\ta\t+\tb\t+\t0M',
      'L\tb\t+\tc\t+\t0M',
      'L\ta\t+\tb\t-\t0M',
      'L\tb\t-\tc\t+\t0M',
    ].join('\n'),
    'inversion',
  )
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]))
  const hover = (hoveredEdge: number) => {
    shown({ graph, nodeById, hoveredEdge, deletions: deletionEdges(graph) })
    return screen.queryByText(/^(inversion|Edge)/)?.textContent
  }
  expect(hover(2)).toBe(
    'inversion, 5,000 bp of GRCh38 chr8GRCh38#0#chr8:2,001-7,000',
  )
  cleanup()
  expect(hover(3)).toBe(
    'inversion, 5,000 bp of GRCh38 chr8GRCh38#0#chr8:2,001-7,000',
  )
  cleanup()
  expect(hover(0)).toMatch(/^Edge: /)
})

// walks >r1>x>r3 and >r1>x>y>r4 share r1→x but skip different stretches
test('a padded foot whose walks skip different stretches says only that it skips part of the reference', () => {
  const graph = loadGraph(
    [
      `S\tr1\t${'A'.repeat(2000)}`,
      `S\tr2\t${'C'.repeat(1839)}`,
      `S\tr3\t${'G'.repeat(2000)}`,
      `S\tr4\t${'G'.repeat(2000)}`,
      'S\tx\tTT',
      `S\ty\t${'T'.repeat(500)}`,
      'L\tr1\t+\tr2\t+\t0M',
      'L\tr2\t+\tr3\t+\t0M',
      'L\tr3\t+\tr4\t+\t0M',
      'L\tr1\t+\tx\t+\t0M',
      'L\tx\t+\tr3\t+\t0M',
      'L\tx\t+\ty\t+\t0M',
      'L\ty\t+\tr4\t+\t0M',
      'W\tGRCh38\t0\tchr5\t0\t7839\t>r1>r2>r3>r4',
      'W\tHG01109\t1\tc\t0\t6002\t>r1>x>r3>r4',
      'W\tHG002\t1\tc\t0\t4502\t>r1>x>y>r4',
    ].join('\n'),
    'replacements',
    { referencePath: 'GRCh38#0#chr5' },
  )
  const id = (name: string) => graph.nodes.find(n => n.name === name)!.id
  const hoveredEdge = graph.edges.findIndex(
    e => e.from === id('r1') && e.to === id('x'),
  )
  render(
    <HoverTooltip
      model={
        {
          hoveredNode: null,
          hoveredEdge,
          hoveredWalkRowText: undefined,
          hoveredTubeText: undefined,
          tooltipRightPx: 8,
          graph,
          deletions: deletionEdges(graph),
          deletionRoutes: { [hoveredEdge]: [{ x: 0, y: 0 }] },
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(screen.queryByText(/^skips/)?.textContent).toBe(
    'skips part of GRCh38 chr567% of the 3 haplotypes drawn',
  )
})

// SV-inv-1k-10k: the heads along an inverted stretch name no walk, so the
// hover counts the walks reading the node against the reference
test('a reference node some walk reads against the reference says which walks do', () => {
  const graph = loadGraph(
    [
      'S\t1\tAAAAAAAAAA',
      'S\t2\tCCCCCCCCCC',
      'S\t3\tGGGGGGGGGG',
      'L\t1\t+\t2\t+\t0M',
      'L\t2\t+\t3\t+\t0M',
      'L\t1\t+\t2\t-\t0M',
      'L\t2\t-\t3\t+\t0M',
      'W\tGRCh38\t0\tchr6\t0\t30\t>1>2>3',
      'W\tinv\t1\tc\t0\t30\t>1<2>3',
    ].join('\n'),
    'inversion',
  )
  const node = graph.nodes.find(n => n.name === '2')!
  render(
    <HoverTooltip
      model={
        {
          hoveredNode: node.id,
          hoverNodeById: new Map(graph.nodes.map(n => [n.id, n])),
          hoveredEdge: null,
          tooltipRightPx: 8,
          deletions: [],
          genePins: [],
          drawnGraph: graph,
          graphRegion: region,
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(
    screen.getByText(/walked against .+'s direction by 1 haplotype: inv#1/),
  ).toBeTruthy()
})

// reference nodes either side of a folded node, so it does not touch the
// first or last base the fold read
const flanks = [
  {
    id: 'l+',
    name: 'l',
    length: 100,
    depth: 2,
    stable: { refName: 'GRCh38#0#chr1', start: 0, rank: 0 },
  },
  {
    id: 'r+',
    name: 'r',
    length: 100,
    depth: 2,
    stable: { refName: 'GRCh38#0#chr1', start: 2100, rank: 0 },
  },
]

const foldedModel = (
  node: { id: string },
  nodes: object[],
  paths: object[],
  rest: object = {},
) =>
  ({
    hoveredNode: node.id,
    hoverNodeById: new Map([[node.id, node]]),
    hoveredEdge: null,
    hoveredWalkRowText: undefined,
    hoveredTubeText: undefined,
    tooltipRightPx: 8,
    deletions: [],
    genePins: [],
    graph: {
      name: 'fold',
      nodes,
      edges: [],
      paths,
      referencePath: 'GRCh38#0#chr1',
      threadFold: { belowBp: 500, haplotypes: 6, walks: 6, stepless: 0 },
    },
    notLoadedNames: new Set(),
    walkLabel: (name: string) => name,
    siteNameLines: () => [],
    ...rest,
  }) as unknown as GraphPaneModel

const tipLines = (container: HTMLElement) =>
  [...container.querySelectorAll('div > strong, div > span')].map(
    e => e.textContent,
  )

test("a folded node's hover states its length and span, how many haplotypes walk it and who, and no node id, rank or folded-node count", () => {
  const node = {
    id: 'a~c+',
    name: 'a~c',
    length: 2000,
    depth: 6,
    members: ['a', 'b', 'c'],
    stable: { refName: 'GRCh38#0#chr1', start: 100, rank: 0 },
    walkedBy: [
      'GRCh38',
      'HG002#1',
      'HG002#2',
      'HG005#1',
      'HG005#2',
      'HG00097#1',
    ],
  }
  const paths = [
    {
      name: 'GRCh38#0#chr1',
      nodeIds: ['a~c+'],
      count: 1,
      members: ['GRCh38#0#chr1'],
    },
    {
      name: 'HG002#1#c',
      nodeIds: ['a~c+'],
      count: 4,
      members: ['HG002#1#c', 'HG002#2#c', 'HG005#1#c', 'HG005#2#c'],
    },
    {
      name: 'HG00097#1#CM098671.1',
      nodeIds: ['a~c+'],
      count: 1,
      members: ['HG00097#1#CM098671.1'],
    },
  ]
  const { container } = render(
    <HoverTooltip
      model={foldedModel(node, [node, ...flanks], paths)}
      chip={undefined}
    />,
  )
  expect(tipLines(container)).toEqual([
    '2,000 bp, GRCh38 chr1:101-2,100',
    '6 haplotypes',
    'all of the haplotypes drawn',
    'GRCh38, HG00097#1, HG002#1, HG002#2, HG005#1, HG005#2',
  ])
  expect(container.textContent).not.toMatch(/a~c|rank|folded into it|depth/)
})

test("a Bandage graph's node hovers as a folded node does: its length, and the haplotypes whose walks step it, with no node id, depth or rank, where its layout draws nodes", () => {
  const node = {
    id: '163281828',
    name: '163281828',
    length: 1024,
    depth: 3,
    stable: {
      refName: 'HG00099#1#JBHDWO010000057.1',
      start: 31_941_662,
      rank: 1,
    },
  }
  const paths = [
    { name: 'GRCh38#0#chr1', nodeIds: ['l+', 'r+'] },
    { name: 'HG00099#1#JBHDWO010000057.1', nodeIds: ['l+', node.id, 'r+'] },
    { name: 'HG01109#1#JBHDWO0100003.1', nodeIds: ['l+', node.id, 'r+'] },
  ]
  const modelIn = (modeDrawsNodes: boolean) =>
    foldedModel(node, [node, ...flanks], paths, {
      chosenDrawing: 'bandage',
      modeDrawsNodes,
      graph: {
        name: 'cut',
        nodes: [node, ...flanks],
        edges: [],
        paths,
        referencePath: 'GRCh38#0#chr1',
        depthStated: true,
      },
    })
  const { container } = render(
    <HoverTooltip model={modelIn(true)} chip={undefined} />,
  )
  expect(tipLines(container)).toEqual([
    '1,024 bp',
    '2 haplotypes',
    '67% of the 3 haplotypes drawn',
    'HG00099#1, HG01109#1',
  ])
  expect(container.textContent).not.toMatch(/163281828|rank|depth/)
  const rows = render(<HoverTooltip model={modelIn(false)} chip={undefined} />)
  expect(rows.container.textContent).toMatch(/depth 3/)
})

test("a named site's hover ends with its name's lines, after what the fold says of it", () => {
  const node = {
    id: 's+',
    name: 's',
    length: 2921,
    depth: 1,
    walkedBy: ['HG00642#2'],
  }
  const lines = [
    'RepeatMasker: SVA_F, Retroposon/SVA',
    "2,521 of HG00642#2's 2,921 bp",
    'HG00642#2#CM086618.1:26,051,785-26,054,705',
    'Assembly GCA_042028155.1',
    'Other haplotypes here are not named',
  ]
  const { container } = render(
    <HoverTooltip
      model={foldedModel(
        node,
        [node, ...flanks],
        [
          {
            name: 'HG00642#2#c',
            nodeIds: ['s+'],
            count: 1,
            members: ['HG00642#2#c'],
          },
        ],
        { siteNameLines: (id: string) => (id === 's+' ? lines : []) },
      )}
      chip={undefined}
    />,
  )
  expect(tipLines(container).slice(-lines.length)).toEqual(lines)
})

// a folded reference node at the first or last base the fold read stops where
// the read stopped, so its hover states no length and only the end the read
// did not stop at
test('a folded node at the edge of the read states only its other end', () => {
  const node = {
    id: 'a~c+',
    name: 'a~c',
    length: 2000,
    depth: 1,
    stable: { refName: 'GRCh38#0#chr1', start: 0, rank: 0 },
    walkedBy: ['GRCh38'],
  }
  const { container } = render(
    <HoverTooltip
      model={foldedModel(
        node,
        [node, flanks[1]!],
        [
          {
            name: 'GRCh38#0#chr1',
            nodeIds: ['a~c+'],
            count: 1,
            members: ['GRCh38#0#chr1'],
          },
        ],
      )}
      chip={undefined}
    />,
  )
  expect(tipLines(container)).toEqual([
    'GRCh38 chr1, up to 2,000; starts left of the view',
    '1 haplotype',
    '17% of the 6 haplotypes drawn',
    'GRCh38',
  ])
})

test('a hover lists at most eight names and counts the rest as haplotypes', () => {
  const names = Array.from({ length: 10 }, (_, i) => `HG0${i}#1`)
  const node = {
    id: 'a~c+',
    name: 'a~c',
    length: 2000,
    depth: 10,
    stable: { refName: 'GRCh38#0#chr1', start: 100, rank: 0 },
    walkedBy: names,
  }
  const paths = names.map(name => ({
    name: `${name}#c`,
    nodeIds: ['a~c+'],
    count: 1,
    members: [`${name}#c`],
  }))
  const { container } = render(
    <HoverTooltip
      model={foldedModel(node, [node, ...flanks], paths)}
      chip={undefined}
    />,
  )
  expect(tipLines(container).slice(1)).toEqual([
    '10 haplotypes',
    'all of the haplotypes drawn',
    names.slice(0, 8).join(', '),
    'and 2 more haplotypes',
  ])
})

test("a fold's own sequence is hovered by its length, the range of its alleles where it holds several, and where on the reference it lies", () => {
  const node = {
    id: 'open:9:right:74532:900+',
    name: 'open:9:right:74532:900',
    length: 74532,
    depth: 2,
    lengthSpan: { least: 74532, most: 75207 },
    walkedBy: ['HG01960#1', 'HG00133#2'],
    replaces: { start: 196892389, end: 196911638 },
  }
  const { container } = render(
    <HoverTooltip
      model={foldedModel(node, [node, ...flanks], [], {
        graphRegion: region,
      })}
      chip={undefined}
    />,
  )
  expect(tipLines(container)[0]).toBe(
    '74.5–75.2 kb, between GRCh38 chr1:196,892,389 and 196,911,639',
  )
  expect(container.textContent).not.toContain('open:')
})

const fold = {
  threadFold: {
    belowBp: 944,
    haplotypes: 464,
    walks: 464,
    stepless: 0,
    departing: [],
  },
  nodes: [],
  edges: [],
}

test("a link's ends on a fold are places on the reference, and a fold's own sequence by its length", () => {
  const reference = {
    id: '8~9+',
    name: '8~9',
    length: 10,
    depth: 464,
    stable: { refName: 'GRCh38#0#chr6', start: 0, rank: 0 },
  }
  const branch = {
    id: 'open:9:right:8014:900+',
    name: 'open:9:right:8014:900',
    length: 8014,
    depth: 11,
  }
  render(
    <HoverTooltip
      model={
        {
          hoveredNode: null,
          hoveredEdge: 0,
          graph: {
            ...fold,
            edges: [
              {
                from: reference.id,
                fromStrand: '+',
                to: branch.id,
                toStrand: '+',
              },
            ],
          },
          nodeById: new Map([reference, branch].map(n => [n.id, n])),
          tooltipRightPx: 8,
          deletions: [],
          genePins: [],
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(screen.getByText(/^Edge/).textContent).toBe(
    'Edge: GRCh38 chr6:10 → 8,014 bp',
  )
})

// GRCh38 reads a, b, c; HG002#1 skips b's 100 bp, HG002#2 reads it and
// HG005#1 reads 300 bp of its own in place of it
const EVENTS_GFA = [
  'S\ta\t*\tLN:i:1000',
  'S\tb\t*\tLN:i:100',
  'S\tc\t*\tLN:i:1000',
  'S\td\t*\tLN:i:300',
  'L\ta\t+\tb\t+\t0M',
  'L\tb\t+\tc\t+\t0M',
  'L\ta\t+\tc\t+\t0M',
  'L\ta\t+\td\t+\t0M',
  'L\td\t+\tc\t+\t0M',
  'W\tGRCh38\t0\tchr1\t0\t2100\t>a>b>c',
  'W\tHG002\t1\tchr1\t0\t2000\t>a>c',
  'W\tHG002\t2\tchr1\t0\t2100\t>a>b>c',
  'W\tHG005\t1\tchr1\t0\t2300\t>a>d>c',
].join('\n')

test('a folded node and a skip the fold kept are headed by the label of their event', () => {
  const result = foldThreads(
    loadGraph(EVENTS_GFA, 'events', { referencePath: 'GRCh38#0#chr1' }),
    50,
  )
  if (!result.folded) {
    throw new Error(result.reason)
  }
  const { graph, events } = result
  const nodeById = new Map(graph.nodes.map(node => [node.id, node]))
  const inserted = graph.nodes.find(node => node.id.startsWith('ins:'))!
  const base = {
    hoveredWalkRowText: undefined,
    hoveredTubeText: undefined,
    tooltipRightPx: 8,
    genePins: [],
    graph,
    threadEvents: events,
    nodeById,
    hoverNodeById: nodeById,
    notLoadedNames: new Set(),
    walkLabel: (name: string) => name,
    siteNameLines: () => [],
  }
  const { container } = render(
    <HoverTooltip
      model={
        {
          ...base,
          hoveredNode: inserted.id,
          hoveredEdge: null,
          deletions: [],
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(tipLines(container).slice(0, 3)).toEqual([
    '300 bp, between GRCh38 chr1:1,000 and 1,101',
    'skips 100 bp, adds 300 bp, 1 haplotype',
    '1 haplotype',
  ])
  cleanup()
  const deletions = deletionEdges(graph)
  const skip = graph.edges.findIndex(
    edge => edge.from === 'a+' && edge.to === 'c+',
  )
  render(
    <HoverTooltip
      model={
        {
          ...base,
          hoveredNode: null,
          hoveredEdge: skip,
          deletions,
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(screen.getByText('skips 100 bp, 1 haplotype').tagName).toBe('STRONG')
  // which says how much, so only where it is follows
  expect(document.body.textContent).toBe(
    'skips 100 bp, 1 haplotypeGRCh38#0#chr1:1,001-1,100',
  )
  // the label counts its haplotypes, so no share of those drawn counts them
  // again among another total
  expect(screen.queryAllByText(/haplotypes drawn/)).toEqual([])
  cleanup()
  // a link no event was drawn for has no such line
  render(
    <HoverTooltip
      model={
        {
          ...base,
          hoveredNode: null,
          hoveredEdge: graph.edges.findIndex(edge => edge.from === 'a+'),
          deletions,
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  expect(screen.queryByText(/haplotypes?$/)).toBeNull()
  expect(screen.queryAllByText(/haplotypes drawn/)).not.toEqual([])
})

// chr1:116-126 Mb on the hosted HPRC tier: 136 haplotypes rejoin at
// 120,930,987 and one at 120,935,572, under a px apart, so the cut draws the
// two skips as one stroke, and the card says each at its own breakpoints
test('a walk-event link says every change drawn on its stroke, each at its own breakpoints, and where it is read from', () => {
  const mark = (rejoinPos: number, haplotypes: number) => ({
    refName: 'GRCh38#0#chr1',
    leavePos: 120_456_995,
    rejoinPos,
    kind: 'link' as const,
    haplotypes,
    ownBp: { least: 151_626, most: 158_356 },
    rows: [],
  })
  const edges = [
    { from: 'a', to: 'b', walkEvent: mark(120_930_987, 136) },
    { from: 'a', to: 'b', walkEvent: mark(120_935_572, 1) },
    { from: 'a', to: 'c' },
  ]
  render(
    <HoverTooltip
      model={
        {
          hoveredNode: null,
          hoveredEdge: 1,
          graph: { name: 'g', nodes: [], edges },
          graphRegion: { ...region, refName: 'chr1' },
          tooltipRightPx: 8,
          genePins: [],
        } as unknown as GraphPaneModel
      }
      chip={undefined}
    />,
  )
  const card = screen.getByTestId('graph-walk-event-tooltip').textContent
  expect(card).toContain(
    'skips 473,992 bp, adds 151,626 to 158,356 bp, 136 haplotypes',
  )
  expect(card).toContain('between chr1:120,456,995 and 120,930,988')
  expect(card).toContain(
    'skips 478,577 bp, adds 151,626 to 158,356 bp, 1 haplotype',
  )
  expect(card).toContain('between chr1:120,456,995 and 120,935,573')
  expect(card).toContain('from the walk files')
})
