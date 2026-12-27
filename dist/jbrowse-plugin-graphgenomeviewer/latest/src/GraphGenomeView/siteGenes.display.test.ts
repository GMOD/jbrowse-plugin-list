import { WALK_CONTEXT, WalkFile } from '@gmod/gfa-tabix'
import { genesOverNode } from '@jbrowse/bandage-core/genes/geneNames'
import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { readConfObject } from '@jbrowse/core/configuration'

import { foldedRuns } from '../foldedRuns'
import { ggvSpec } from '../graphSpec/hostSpec'
import { mockRpcCall, mockSession } from './modelTestMocks'
import stateModelFactory from './viewModel'

import type { SubgraphCutOptions } from '../GetSubgraph'
import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'
import type { GraphNode } from '@jbrowse/bandage-core/types'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)

// Twelve 500 bp reference nodes over chr1:0-6000, where HG002#1 leaves after
// node 3 for 4 kb of its own and rejoins before node 9
const walks =
  require.resolve('../GfaTabixAdapter/test_data/walks8/rejoin.GRCh38.walks.gz')
const REGION = { refName: 'chr1', assemblyName: 'hg38', start: 0, end: 6000 }
const ADAPTER = { type: 'GfaTabixAdapter' }
const GENES = {
  trackId: 'HG002.1_genes',
  name: 'HG002.1 genes',
  assemblyNames: ['HG002.1'],
  adapter: { type: 'BedTabixAdapter' },
}

interface Region {
  assemblyName: string
  refName: string
  start: number
  end: number
}

// A gene over the shares `from` to `to` of what is read, coding at both ends
const geneOver = (
  { refName, start, end }: Region,
  name: string,
  from: number,
  to: number,
  type = 'CDS',
) => {
  const at = (share: number) => start + share * (end - start)
  return {
    name,
    refName,
    start: at(from),
    end: at(to),
    strand: 1,
    subfeatures: [
      { type, start: at(from), end: at(from) + 100 },
      { type, start: at(to) - 100, end: at(to) },
    ],
  }
}

let genesIn: (region: Region) => unknown[]
// what takes the loop, as the fold gives it
let taken: <T extends { graph: { nodes: GraphNode[] } }>(fold: T) => T

beforeEach(() => {
  vi.mocked(readConfObject).mockImplementation(
    (obj: Record<string, unknown>, key?: unknown) => obj[String(key)],
  )
  mockSession.tracks = [
    { trackId: 'walks', assemblyNames: [], adapter: ADAPTER },
    GENES,
  ]
  mockSession.assemblyNames = ['hg38', 'HG002.1']
  mockSession.assemblyAliases = { 'HG002#1': 'HG002.1' }
  taken = fold => fold
  genesIn = region => [
    geneOver(region, 'GSTT1', 0.5, 0.7),
    geneOver(region, 'GSTT4', -0.5, 0.2),
    geneOver(region, 'ACTG1P4', 0.8, 0.9, 'exon'),
  ]
  mockRpcCall.mockReset()
  mockRpcCall.mockImplementation(
    async (
      _sid: unknown,
      method: string,
      args: EngineRequest & {
        region?: Region
        regions?: Region[]
        opts?: SubgraphCutOptions
      },
    ) => {
      if (method === 'GetSubgraph') {
        const { abridged, ...runs } = await new WalkFile({
          walksPath: walks,
        }).getRunsForRange('chr1', args.region!.start, args.region!.end, {
          context: WALK_CONTEXT,
          contained: true,
        })
        const fold = foldedRuns(runs, args.opts?.foldBelowBp ?? 0)
        return { fold: 'graph' in fold ? taken(fold) : fold, abridged }
      }
      if (method === 'GraphComputeLayout') {
        return layoutEngine(args)
      }
      if (method === 'CoreGetFeatures') {
        return genesIn(args.regions![0]!)
      }
      throw new Error(`Unexpected RPC: ${method}`)
    },
  )
})

afterEach(() => {
  mockSession.tracks = []
  mockSession.assemblyNames = []
  mockSession.assemblyAliases = {}
})

async function drawn(spec: GraphSpec = {}) {
  const model = stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: ggvSpec({ layout: { mode: 'anchored' }, ...spec }),
    loadedTrackId: 'walks',
  })
  model.setWidth(1600)
  await model.cutSubgraph(ADAPTER, REGION, {}, 500)
  model.refitView()
  await model.loadSiteGenes()
  return model
}

const site = (model: Awaited<ReturnType<typeof drawn>>) =>
  model.graph!.nodes.find(node => node.carriers?.length)!

test("a loop's gene read is its carrier's gene track over its own sequence there", async () => {
  const model = await drawn()
  const [carrier] = site(model).carriers!
  expect(model.siteGeneReads).toEqual([
    {
      nodeId: site(model).id,
      carrier,
      trackId: 'HG002.1_genes',
      region: {
        assemblyName: 'HG002.1',
        refName: 'chr1',
        start: carrier!.start,
        end: carrier!.start + 4000,
      },
    },
  ])
})

test('a coding gene the loop holds most of is outlined and named on it, and hovering says whose it is', async () => {
  const model = await drawn()
  const pins = model.genePins.filter(pin => pin.onSite)
  expect(pins.map(pin => [pin.gene.name, [...pin.nodeIds]])).toEqual([
    ['GSTT1', [site(model).id]],
  ])
  expect(pins[0]!.exonsByNode[0]!.stretches).toHaveLength(2)
  expect(genesOverNode(pins, site(model).id)).toEqual(['GSTT1 · HG002#1'])
  expect(model.overlayLabels.genes.map(label => label.text)).toEqual([
    'GSTT1, 1 hap.',
  ])
})

// Eight haplotypes on the loop, of which `having` have FCGR3B there
async function drawnWithEight(having: readonly number[]) {
  const names = Array.from({ length: 8 }, (_, i) => `HG0${i}`)
  mockSession.assemblyNames = ['hg38', ...names.map(n => `${n}.1`)]
  mockSession.assemblyAliases = Object.fromEntries(
    names.map(n => [`${n}#1`, `${n}.1`]),
  )
  mockSession.tracks = [
    { trackId: 'walks', assemblyNames: [], adapter: ADAPTER },
    ...names.map(n => ({
      ...GENES,
      trackId: `${n}.1_genes`,
      assemblyNames: [`${n}.1`],
    })),
  ]
  taken = fold => ({
    ...fold,
    graph: {
      ...fold.graph,
      nodes: fold.graph.nodes.map(node => {
        const [carrier] = node.carriers ?? []
        return carrier
          ? {
              ...node,
              carriers: names.map(n => ({ ...carrier, path: `${n}#1#chr1` })),
            }
          : node
      }),
    },
  })
  const read: string[] = []
  genesIn = region => {
    read.push(region.assemblyName)
    return having.some(i => region.assemblyName === `HG0${i}.1`)
      ? [geneOver(region, 'FCGR3B', 0.1, 0.3)]
      : []
  }
  const model = await drawn()
  return {
    labels: model.genePins.map(pin => [pin.gene.name, pin.onSite]),
    read: new Set(read).size,
    times: read.length,
  }
}

test("a loop whose haplotypes read do not have the same genes has every one's read, and its label says how many have each", async () => {
  // five of the eight are read at first: 0, 2, 4, 5 and 7
  const some = await drawnWithEight([0, 1, 4, 6])
  expect(some.labels).toEqual([['FCGR3B', { haplotypes: 4, of: 8 }]])
  expect(some).toMatchObject({ read: 8, times: 8 })
  const all = await drawnWithEight([0, 2, 4, 5, 7])
  expect(all.labels).toEqual([['FCGR3B', { haplotypes: 1 }]])
  expect(all).toMatchObject({ read: 5, times: 5 })
})

test("the SVG export draws a loop's genes", async () => {
  const model = await drawn()
  expect(model.figure()).toContain('>GSTT1</tspan>, 1 hap.<')
  genesIn = () => []
  expect((await drawn()).figure()).not.toContain('GSTT1')
})

test("the spec's gene names pick by the name annotated, where a loop gives both copies'", async () => {
  // the loop's ends cut C4A and C4B, which are one gene between them
  genesIn = region => [
    geneOver(region, 'C4A', 0.6, 1.1),
    geneOver(region, 'C4B', -0.4, 0.1),
    geneOver(region, 'GSTT1', 0.2, 0.4),
  ]
  const named = async (names?: string[]) =>
    (await drawn(names && { genes: { data: { names } } })).genePins.map(
      pin => pin.gene.name,
    )
  expect(await named()).toEqual(['GSTT1', 'C4A/B'])
  expect(await named(['C4A', 'C4B'])).toEqual(['C4A/B'])
  expect(await named(['C4A'])).toEqual(['C4A'])
})

test('no gene is read while genes are off, and a failed read names none', async () => {
  genesIn = () => {
    throw new Error('404')
  }
  const model = await drawn()
  expect(model.siteGeneFeatures).toBeUndefined()
  expect(model.genePins).toEqual([])
  const off = await drawn({ genes: { show: false } })
  expect(off.siteGeneReads).toEqual([])
})
