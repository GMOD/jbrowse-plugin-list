import { ownRuns } from '@gmod/gfa-tabix'
import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { foldThreadRuns } from '@jbrowse/bandage-core/threadFoldRuns'
import PluginManager from '@jbrowse/core/PluginManager'
import { isRpcResult } from '@jbrowse/core/util/librpc'

import GetSubgraph from '../GetSubgraph'
import Adapter from '../GfaTabixAdapter/GfaTabixAdapter.ts'
import configSchema from '../GfaTabixAdapter/configSchema.ts'
import { ggvSpec } from '../graphSpec/hostSpec'
import stateModelFactory from './viewModel'

import type { SubgraphCutOptions } from '../GetSubgraph'
import type { MovedCopy } from '@gmod/gfa-tabix'
import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'
import type { Graph } from '@jbrowse/bandage-core/types'

const mockRpcCall = vi.fn()
const mockSession = {
  tracks: [] as Record<string, unknown>[],
  rpcManager: { call: mockRpcCall },
  assemblyManager: {
    has: () => false,
    get: () => undefined,
    assemblyList: [],
  },
}

vi.mock('@jbrowse/core/util', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getSession: () => mockSession,
  getRpcSessionId: () => 'test',
}))

vi.mock('../adapterImplementing', () => ({
  adapterImplementing: () =>
    Promise.resolve({ adapter: worker.adapter, name: 'GfaTabixAdapter' }),
}))

// Twelve 500 bp reference nodes over chr1:0-6000 in one 10 kb tile:
//   W GRCh38  0 chr1 >1>2>3>4>5>6>7>8>9>10>11>12
//   W HG002   1 chr1 >1>2>3>20>21>9>10>11>12   20 and 21, 2 kb each, replace 4-8
//   W HG002   2 chr1 >1>2>3>4>5>6>7>8>9>10>11>12
//   W HG003   1 chr1 >1>2>3>22                 the contig ends on 22, 300 bp
const prefix = require
  .resolve('../GfaTabixAdapter/test_data/walks8/rejoin.GRCh38.walks.gz')
  .replace(/\.walks\.gz$/, '')
const local = (path: string) => ({
  localPath: path,
  locationType: 'LocalPathLocation',
})
const adapter = new Adapter(
  configSchema.create({
    walksLocation: local(`${prefix}.walks.gz`),
    walksIndex: local(`${prefix}.walks.gz.idx`),
    assemblyNameToPanSN: { hg38: 'GRCh38' },
  }),
)
const TRACK = { trackId: 'walks', adapter: { type: 'GfaTabixAdapter' } }
const region = { refName: 'chr1', assemblyName: 'hg38', start: 0, end: 6000 }

const worker: {
  adapter: Pick<Adapter, 'getSubgraph' | 'getSubgraphRuns'> &
    Partial<Pick<Adapter, 'getMovedCopies'>>
} = {
  adapter,
}

// GetSubgraph itself, its answer cloned as postMessage clones it, which drops
// what a class holds in its prototype. `refuse` stands in for runs graph-fold
// will not fold, and `listed` for the lines of a list of moved copies
function answer({
  refuse = false,
  listed,
}: { refuse?: boolean; listed?: MovedCopy[] } = {}) {
  worker.adapter = {
    getMovedCopies: () => Promise.resolve(listed),
    getSubgraph: (cut, opts) => adapter.getSubgraph(cut, opts),
    getSubgraphRuns: async (cut, opts) => {
      const read = await adapter.getSubgraphRuns(cut, opts)
      return read && refuse
        ? { ...read, runs: { ...read.runs, revisited: Number.NaN } }
        : read
    },
  }
  const method = new GetSubgraph(new PluginManager([]))
  mockRpcCall.mockImplementation(
    async (
      _sid: unknown,
      name: string,
      args: EngineRequest & { opts?: SubgraphCutOptions },
    ) => {
      if (name === 'GraphComputeLayout') {
        return layoutEngine(args)
      }
      if (name !== 'GetSubgraph') {
        throw new Error(`Unexpected RPC: ${name}`)
      }
      const sent: unknown = await method.execute({
        adapterConfig: TRACK.adapter,
        region,
        sessionId: 'test',
        opts: args.opts,
      })
      return structuredClone(isRpcResult(sent) ? sent.value : sent)
    },
  )
}

const asked = () =>
  mockRpcCall.mock.calls
    .filter(([, method]) => method === 'GetSubgraph')
    .map(
      ([, , args]) => (args as { opts: SubgraphCutOptions }).opts.foldBelowBp,
    )

function createView() {
  return stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: ggvSpec({ layout: { mode: 'anchored' } }),
  })
}

beforeEach(() => {
  mockRpcCall.mockReset()
  mockSession.tracks = [TRACK]
})

test("a cut folded to threads reads the window's walks as runs, and lists the cut's walks from them", async () => {
  answer()
  const model = createView()
  await model.cutSubgraph(TRACK.adapter, region, {}, 500)
  expect(model.error).toBeUndefined()
  expect(asked()).toEqual([500])
  expect(model.foldedBelowBp).toBe(500)
  expect(model.unfoldedGraph).toBeUndefined()
  expect(model.cutWalks?.map(walk => walk.name)).toEqual([
    'GRCh38#0#chr1',
    'HG002#1#chr1',
    'HG002#2#chr1',
    'HG003#1#chr1',
  ])
  expect(model.walkChoices.map(choice => choice.name)).toEqual(
    model.cutWalks?.map(walk => walk.name),
  )
  expect(model.pathCount).toBe(4)
  expect(model.notLoadedNames.size).toBe(0)
  expect(model.graph?.threadFold?.haplotypes).toBe(4)
})

test('the graph a view is sent is the one core folds of the same runs, its visits still read by segment', async () => {
  answer()
  const model = createView()
  await model.cutSubgraph(TRACK.adapter, region, {}, 500)
  const read = await adapter.getSubgraphRuns(region)
  const { runs } = read!
  const folded = foldThreadRuns(runs, 500, {
    name: model.graph?.name,
    encoding: model.chosenSite,
    ownRuns: ownRuns(runs),
    // the session's assembly has no sequence
    referenceGaps: 'unread',
  })
  expect(folded.folded).toBe(true)
  // a clone's typed arrays are another realm's, which toEqual tells apart
  const plain = (graph?: Graph) =>
    graph && { ...graph, pathVisits: [...(graph.pathVisits ?? [])] }
  expect(plain(model.graph)).toEqual(
    folded.folded ? plain(folded.graph) : undefined,
  )
  expect(model.graph?.pathVisits?.size).toBeGreaterThan(0)
  expect(model.graph?.name).toBe('chr1:1-6,000')
})

test('the list of moved copies reaches the fold in the worker and the fold of a cut in the view', async () => {
  // HG002#1 has 4 kb in place of 1,500-4,000, less than the fold draws
  const place = { start: 1500, end: 4000 }
  const listed = [{ ...place, copies: [place], haplotypes: ['HG002#1'] }]
  const said = async (opts: Parameters<typeof answer>[0]) => {
    answer(opts)
    const model = createView()
    await model.cutSubgraph(TRACK.adapter, region, {}, 3000)
    return {
      foldedInView: model.unfoldedGraph !== undefined,
      label: model.graph?.threadEvents?.at(-1)?.label,
    }
  }
  const label = 'skips 2.5 kb, adds 4 kb, 1 of 2 spanning haplotypes'
  expect(await said({ listed })).toEqual({ foldedInView: false, label })
  expect(await said({ listed, refuse: true })).toEqual({
    foldedInView: true,
    label,
  })
  expect(await said({})).toEqual({
    foldedInView: false,
    label: '4 kb in place of 2.5 kb, 1 of 2 spanning haplotypes',
  })
})

test.each([
  ['the worker', false],
  ['the view', true],
])(
  'a cut folded in %s whose list of moved copies did not load is read again when next asked for',
  async (_, refuse) => {
    const place = { start: 1500, end: 4000 }
    const listed = [{ ...place, copies: [place], haplotypes: [] }]
    answer({ refuse, listed })
    vi.spyOn(console, 'warn').mockImplementationOnce(() => {})
    vi.spyOn(worker.adapter, 'getMovedCopies').mockRejectedValueOnce(
      new TypeError('Failed to fetch'),
    )
    const model = createView()
    const look = async () => {
      await model.cutSubgraph(TRACK.adapter, region, {}, 3000, true)
      return model.graph?.threadEvents?.at(-1)?.label
    }
    const added = '4 kb in place of 2.5 kb, 1 of 2 spanning haplotypes'
    expect(await look()).toBe(
      'skips 2.5 kb, adds 4 kb, 1 of 2 spanning haplotypes',
    )
    expect(await look()).toBe(added)
    expect(await look()).toBe(added)
    expect(asked()).toHaveLength(2)
  },
)

test("on a cut folded to threads, a hovered node on a lifted thread says nothing of where it lies on the thread's contig, and one off it says it is not on it", async () => {
  answer()
  const model = createView()
  await model.cutSubgraph(TRACK.adapter, region, {}, 500)
  model.liftWalks(['HG002#1#chr1'])
  const walk = model.walkLift?.walks[0]
  const on = model.graph?.nodes.find(node => walk?.nodeIds.has(node.id))
  const off = model.graph?.nodes.find(node => !walk?.nodeIds.has(node.id))
  expect(walk?.members).toEqual(['HG002#1#chr1'])
  expect([on, off].every(Boolean)).toBe(true)
  model.setHoveredNode(on?.id ?? null)
  expect(walk && model.hoveredOn(walk)).toBeUndefined()
  model.setHoveredNode(off?.id ?? null)
  expect(walk && model.hoveredOn(walk)).toBe('not on this walk')
})

test("a strip under a graph folded to threads draws each of the cut's walks at its own length", async () => {
  answer()
  const stripUnder = async (foldBelowBp: number) => {
    const model = stateModelFactory().create({
      type: 'GraphGenomeView',
      spec: ggvSpec({
        layout: { mode: 'anchored' },
        transform: [{ type: 'fold', threshold: foldBelowBp }],
        rows: { show: true },
      }),
    })
    await model.cutSubgraph(TRACK.adapter, region, {}, model.statedCutFoldBp)
    return {
      threads: model.graph?.threadFold !== undefined,
      rows: model.walkStripRows?.rows.map(row => [row.label, row.bp]),
    }
  }
  const rows = [
    ['HG002#1', 7500],
    ['HG002#2', 6000],
    ['HG003#1', 1500],
  ]
  expect(await stripUnder(0)).toEqual({ threads: false, rows })
  expect(await stripUnder(5000)).toEqual({ threads: true, rows })
})

test('over a graph folded to threads, a point on any row of the strip hovers the node that draws it, and that node is marked on each row whose walk passes it', async () => {
  answer()
  const model = stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: ggvSpec({
      layout: { mode: 'anchored' },
      transform: [{ type: 'fold', threshold: 5000 }],
      rows: { show: true },
    }),
  })
  await model.cutSubgraph(TRACK.adapter, region, {}, model.statedCutFoldBp)
  model.setWidth(800)
  expect(model.graph?.threadFold).toBeDefined()
  const bars = model.walkStripRows!
  const rows = [bars.reference, ...bars.rows]
  const drawn = new Set(model.graph?.nodes.map(node => node.id))
  for (const row of rows) {
    model.setStripHover({ row: row.name, offset: row.bp / 2 })
    expect(drawn).toContain(model.hoveredNode)
    expect(model.walkStripMarks.map(mark => mark.row)).toContain(row.name)
  }
})

test('the strip switched on over a cut folded in the worker cuts again, for the walks the fold dropped', () => {
  const model = stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: ggvSpec({
      layout: { mode: 'anchored' },
      transform: [{ type: 'fold', threshold: 5000 }],
    }),
  })
  model.markCut()
  model.setShown(['rows'], true)
  expect(model.cutStale).toBe(true)
  model.setShown(['rows'], false)
  expect(model.cutStale).toBe(false)
})

test('runs graph-fold refuses are cut instead, and the cut folds as before', async () => {
  answer({ refuse: true })
  const model = createView()
  await model.cutSubgraph(TRACK.adapter, region, {}, 500)
  expect(model.error).toBeUndefined()
  expect(asked()).toEqual([500])
  expect(model.cutWalks).toBeUndefined()
  expect(model.unfoldedGraph?.paths).toHaveLength(4)
  expect(model.graph?.threadFold?.haplotypes).toBe(4)
})

test('a cut under the size walks fold from, or anchored on a path the user picked, is cut as before', async () => {
  answer()
  const model = createView()
  await model.cutSubgraph(TRACK.adapter, region, {}, 0)
  // the file's nodes keep their own reference, so no other is offered
  expect(model.anchorPaths.length).toBeGreaterThan(1)
  expect(model.referenceChoosable).toBe(false)
  model.setReferencePath('HG002#2#chr1')
  await model.cutSubgraph(TRACK.adapter, region, {}, 500)
  expect(asked()).toEqual([undefined, undefined])
  expect(model.cutWalks).toBeUndefined()
})
