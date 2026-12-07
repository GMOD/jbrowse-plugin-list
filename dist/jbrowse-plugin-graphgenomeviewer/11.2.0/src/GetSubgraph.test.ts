import { gfaGraph } from '@jbrowse/bandage-core/gfa/gfaTables'
import { anchoredLayout } from '@jbrowse/bandage-core/layout/anchoredLayout'
import PluginManager from '@jbrowse/core/PluginManager'
import { getAdapter } from '@jbrowse/core/data_adapters/dataAdapterCache'
import { isRpcResult } from '@jbrowse/core/util/librpc'

import GetSubgraph from './GetSubgraph'
import GraphPlugin from './index'

import type { AbstractRootModel } from '@jbrowse/core/util'
import type { RpcResult } from '@jbrowse/core/util/librpc'

vi.mock('@jbrowse/core/data_adapters/dataAdapterCache')

const mockGetAdapter = vi.mocked(getAdapter)

function adapterWith(dataAdapter: object) {
  mockGetAdapter.mockResolvedValue({
    dataAdapter,
    sessionIds: new Set(),
  } as Awaited<ReturnType<typeof getAdapter>>)
}

const region = {
  refName: 'chr',
  assemblyName: 'K12',
  start: 993236,
  end: 997574,
}

function makeArgs(sessionId = 'graph') {
  return {
    adapterConfig: { type: 'GfaTabixAdapter' },
    region,
    sessionId,
  }
}

function makeMethod() {
  const pluginManager = new PluginManager([new GraphPlugin()])
  pluginManager.createPluggableElements()
  pluginManager.configure()
  return new GetSubgraph(pluginManager)
}

// The pane's cutSubgraph calls rpcManager by this exact string;
// nothing else checks that a method answers to it, and when the method went
// missing the view failed only at runtime.
test('the plugin registers GetSubgraph under the name the view calls', () => {
  const pluginManager = new PluginManager([new GraphPlugin()])
  pluginManager.createPluggableElements()
  pluginManager.configure()
  expect(pluginManager.getRpcMethodType('GetSubgraph').name).toBe('GetSubgraph')
})

test('forwards the region and context to the adapter', async () => {
  const getSubgraph = vi.fn().mockResolvedValue('H\tVN:Z:1.0')
  adapterWith({ getSubgraph })

  await makeMethod().execute({ ...makeArgs(), opts: { hops: 2 } })
  expect(getSubgraph).toHaveBeenCalledWith(region, { hops: 2 })
})

test('a cut for a fold to threads hands back the runs a walk-indexed adapter reads, buffers to transfer', async () => {
  const starts = new Float64Array([0, 100])
  const kinds = new Uint8Array([0, 3])
  const getSubgraph = vi.fn()
  const getSubgraphRuns = vi.fn().mockResolvedValue({
    runs: { stretches: { starts }, walks: { before: { kinds } } },
  })
  adapterWith({ getSubgraph, getSubgraphRuns })
  const result = await makeMethod().execute({
    ...makeArgs(),
    opts: { foldRuns: true },
  })
  expect(getSubgraphRuns).toHaveBeenCalledWith(region, { foldRuns: true })
  expect(getSubgraph).not.toHaveBeenCalled()
  expect(isRpcResult(result)).toBe(true)
  expect((result as RpcResult).transferables).toEqual([
    starts.buffer,
    kinds.buffer,
  ])
})

test('a cut for a fold to threads is cut where the adapter reads no runs, or has none to read', async () => {
  const getSubgraph = vi.fn().mockResolvedValue('H\tVN:Z:1.0')
  const getSubgraphRuns = vi.fn().mockResolvedValue(undefined)
  adapterWith({ getSubgraph, getSubgraphRuns })
  await makeMethod().execute({ ...makeArgs(), opts: { foldRuns: true } })
  expect(getSubgraph).toHaveBeenCalledWith(region, { foldRuns: true })
  adapterWith({ getSubgraph })
  await makeMethod().execute({ ...makeArgs(), opts: { foldRuns: true } })
  expect(getSubgraph).toHaveBeenCalledTimes(2)
})

// A GBZ cut of every haplotype is tens of MB of W lines, read here in the
// worker rather than on the main thread
test('reads a text cut into tables, buffers to transfer', async () => {
  const getSubgraph = vi
    .fn()
    .mockResolvedValue('S\t1\tACGT\nW\tGRCh38\t0\tchr1\t0\t4\t>1\n')
  adapterWith({ getSubgraph })

  const result = await makeMethod().execute(makeArgs())
  expect(isRpcResult(result)).toBe(true)
  const { value, transferables } = result as RpcResult
  expect(value).toMatchObject({
    nodes: { names: ['1'] },
    walks: { names: ['GRCh38#0#chr1'] },
  })
  expect(transferables.length).toBeGreaterThan(0)
})

test('reads every text cut into tables, the tags a drawing reads included', async () => {
  const text = 'S\t1\tACGT\tSM:Z:K12.1\n'
  adapterWith({ getSubgraph: vi.fn().mockResolvedValue(text) })

  const result = await makeMethod().execute(makeArgs())
  expect(isRpcResult(result)).toBe(true)
  expect((result as RpcResult).value).toMatchObject({
    nodes: { names: ['1'], samples: [['K12.1']] },
  })
})

// A walk-indexed cut's tables go to postMessage with their buffers listed, so
// the steps move to the main thread instead of being copied
test('hands a cut of tables back with its buffers to transfer', async () => {
  const steps = new Int32Array([0, 1])
  const lengths = new Int32Array([10, 20])
  const getSubgraph = vi.fn().mockResolvedValue({
    nodes: { names: ['1', '2'], lengths },
    walks: { names: ['GRCh38#0#chr1'], steps },
  })
  adapterWith({ getSubgraph })

  const result = await makeMethod().execute(makeArgs())
  expect(isRpcResult(result)).toBe(true)
  expect((result as RpcResult).transferables).toEqual([
    lengths.buffer,
    steps.buffer,
  ])
})

// The signal is the call's, not the payload's, so it reaches `execute` beside
// `opts` rather than in it and has to be handed on by name. Dropped there, a
// cut the view had replaced went on reading to the end.
test('hands the call its signal on to the adapter', async () => {
  const getSubgraph = vi.fn().mockResolvedValue('')
  adapterWith({ getSubgraph })
  const { signal } = new AbortController()

  await makeMethod().execute({ ...makeArgs(), opts: { hops: 1 }, signal })
  expect(getSubgraph.mock.calls[0]![1].signal).toBe(signal)
})

// The set rides in `opts` as plain JSON: serializeArguments renames the region
// and leaves the rest alone, so what the view sends is what the adapter gets.
test('forwards the haplotype set to the adapter', async () => {
  const getSubgraph = vi.fn().mockResolvedValue('H\tVN:Z:1.1')
  adapterWith({ getSubgraph })

  await makeMethod().execute({
    ...makeArgs(),
    opts: { hops: 1, haplotypes: ['HG002#1', 'HG005'] },
  })
  expect(getSubgraph).toHaveBeenCalledWith(region, {
    hops: 1,
    haplotypes: ['HG002#1', 'HG005'],
  })
})

// The bug this pins: a launch passes the region in the *assembly's* spelling,
// and hg38 on every GRCh38 FASTA jbrowse.org hosts calls chr6 `6`, while an HPRC
// graph's stable names are `GRCh38#0#chr6`. Renaming is what closes that gap, and
// it happens in the base class's serializeArguments, so a GetSubgraph extending
// the plain RpcMethodType asked the adapter for `GRCh38#0#6`, matched nothing,
// and opened an empty graph view with no error at all.
//
// The fake root model carries only what renameRegionsIfNeeded reaches for. Its
// one cast is the price of not building an entire session to assert a refName.
test('renames the region onto the adapter spelling before the call', async () => {
  const assembly = {
    getRefNameMapForAdapter: async () => ({ '6': 'chr6' }),
    getSeqAdapterRefName: (refName: string) => refName,
  }
  // requireAssembly as well as waitForAssembly: renameRegionsIfNeeded resolves
  // through require (a named assembly that will not resolve is a rename that
  // cannot be done, not a no-op), and a fake carrying only the wait form throws
  // at the call rather than failing a type check, since the cast below is what
  // gets it past one.
  const assemblyManager = {
    confByName: new Map(),
    waitForAssembly: async () => assembly,
    requireAssembly: async () => assembly,
  }
  const method = makeMethod()
  method.pluginManager.rootModel = {
    session: { assemblyManager },
  } as unknown as AbstractRootModel

  const serialized = await method.serializeArguments({
    adapterConfig: { type: 'GfaTabixAdapter' },
    region: { refName: '6', assemblyName: 'hg38', start: 0, end: 100 },
    sessionId: 'graph',
  })
  expect(serialized.region).toMatchObject({ refName: 'chr6' })
})

// An adapter without getSubgraph is the normal case for a PAF-backed synteny
// track, so it returns empty rather than throwing; the view turns that into a
// message.
test('returns empty for an adapter that cannot cut subgraphs', async () => {
  adapterWith({ getFeatures: vi.fn() })

  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const result = await makeMethod().execute(makeArgs())
  expect(result).toBe('')
  expect(warn).toHaveBeenCalled()
  warn.mockRestore()
})

// The GFA an rGFA-backed adapter returns: no sequence, spans as LN, and the
// SN/SO/SR tags that let the view lay the subgraph out from the file rather
// than from a force simulation. Byte-for-byte what GfaTabixAdapter emits for
// the region above (see its test).
const SUBGRAPH_GFA = [
  'H\tVN:Z:1.0',
  'S\ts1727\t*\tLN:i:226\tSN:Z:CFT073#1#chr\tSO:i:1044024\tSR:i:2',
  'S\ts1728\t*\tLN:i:75\tSN:Z:CFT073#1#chr\tSO:i:1048515\tSR:i:2',
  'S\ts322\t*\tLN:i:74\tSN:Z:K12#1#chr\tSO:i:993236\tSR:i:0',
  'S\ts323\t*\tLN:i:4264\tSN:Z:K12#1#chr\tSO:i:993310\tSR:i:0',
  'S\ts324\t*\tLN:i:7093\tSN:Z:K12#1#chr\tSO:i:997574\tSR:i:0',
  'L\ts1727\t+\ts323\t+\t0M',
  'L\ts322\t+\ts323\t+\t0M',
  'L\ts323\t+\ts1728\t+\t0M',
  'L\ts323\t+\ts324\t+\t0M',
].join('\n')

test('a sequenceless subgraph keeps its lengths and stable coordinates', () => {
  const graph = gfaGraph(SUBGRAPH_GFA)
  expect(graph.nodes.map(n => n.length)).toEqual([226, 75, 74, 4264, 7093])
  expect(graph.nodes.map(n => n.stable)).toEqual([
    { refName: 'CFT073#1#chr', start: 1044024, rank: 2 },
    { refName: 'CFT073#1#chr', start: 1048515, rank: 2 },
    { refName: 'K12#1#chr', start: 993236, rank: 0 },
    { refName: 'K12#1#chr', start: 993310, rank: 0 },
    { refName: 'K12#1#chr', start: 997574, rank: 0 },
  ])
})

test('a subgraph lays out anchored, without the layout WASM', () => {
  const graph = gfaGraph(SUBGRAPH_GFA, 'test')
  const layout = anchoredLayout(graph)
  expect(layout).toBeDefined()
  // node ids carry the canonical strand, so `s322` becomes `s322+`
  const at = (id: string) => layout!.nodePositions[id]![0]!
  // rank-0 segments sit at the offset they declare, all on row 0
  expect(at('s322+')).toEqual({ x: 993236, y: 0 })
  expect(at('s323+')).toEqual({ x: 993310, y: 0 })
  expect(at('s324+')).toEqual({ x: 997574, y: 0 })
  // rank 2 hangs off the backbone on a row of its own, from where it branches
  expect(at('s1727+').y).toBeGreaterThan(0)
  expect(at('s1727+').y).toBe(at('s1728+').y)
})
