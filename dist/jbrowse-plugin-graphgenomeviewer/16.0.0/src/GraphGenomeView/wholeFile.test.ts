import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { ggvSpec } from '../graphSpec/hostSpec'
import { mockReadFile, mockRpcCall } from './modelTestMocks'
import {
  MOCK_LAYOUT,
  SIMPLE_GFA,
  attachedModel,
  createModel,
  fakeRenderer,
} from './modelTestSupport'

import type { TransformStep } from '@jbrowse/bandage-core/grammar/spec'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

const at = (uri: string) => ({ uri, locationType: 'UriLocation' as const })

const GFA_URL = at('https://example.com/whole.gfa')
const READS_URL = at('https://example.com/reads.gaf')

function answerLayouts() {
  let layouts = 0
  mockRpcCall.mockImplementation((_s: unknown, method: string, args: never) => {
    layouts++
    return method === 'GraphComputeLayout'
      ? Promise.resolve(layoutEngine(args))
      : Promise.reject(new Error(method))
  })
  return () => layouts
}

test('a URL load cancelled for another file names neither that file nor the view', async () => {
  const runs: ((layout: unknown) => void)[] = []
  mockRpcCall.mockImplementation(
    () =>
      new Promise(resolve => {
        runs.push(resolve)
      }),
  )
  mockReadFile.mockResolvedValue(SIMPLE_GFA)
  const model = createModel()
  const opened = model.openGfaLocation(GFA_URL)
  await vi.waitFor(() => {
    expect(runs).toHaveLength(1)
  })
  model.cancelLoad()
  void model.loadGFA('S\tx\tACGT\nS\ty\tAC\nL\tx\t+\ty\t+\t0M\n', 'picked.gfa')
  // the worker answers the layout it could not stop
  runs[0]!({ result: MOCK_LAYOUT, duration: 5 })
  await opened
  expect(model.graph?.name).toBe('picked.gfa')
  expect(getSnapshot(model).gfaLocation).toBeUndefined()
  expect(model.displayName).toBeUndefined()
})

test('a URL load that lands is the source a saved session reopens', async () => {
  answerLayouts()
  mockReadFile.mockResolvedValue(SIMPLE_GFA)
  const model = createModel()
  await model.openGfaLocation(GFA_URL)
  expect(getSnapshot(model).gfaLocation).toEqual(GFA_URL)
  expect(model.displayName).toBe('whole.gfa')
})

// two haplotypes on each side of a 120 bp bubble between 3 kb nodes
const BUBBLE_GFA = [
  'H\tVN:Z:1.1',
  'S\tb0\t*\tLN:i:3000',
  'S\tr1\t*\tLN:i:100',
  'S\ta1\t*\tLN:i:120',
  'S\tb1\t*\tLN:i:3000',
  'L\tb0\t+\tr1\t+\t0M',
  'L\tb0\t+\ta1\t+\t0M',
  'L\tr1\t+\tb1\t+\t0M',
  'L\ta1\t+\tb1\t+\t0M',
  'W\tGRCh38\t0\tchr1\t0\t6100\t>b0>r1>b1',
  'W\tB\t1\tctg\t0\t6100\t>b0>r1>b1',
  'W\tA\t1\tctg\t0\t6120\t>b0>a1>b1',
  'W\tA\t2\tctg\t0\t6120\t>b0>a1>b1',
  '',
].join('\n')

test('a whole file folds as the layout switched to folds it, as the same session does when opened again', async () => {
  answerLayouts()
  mockReadFile.mockResolvedValue(BUBBLE_GFA)
  const open = async (snapshot: object) => {
    const model = attachedModel(snapshot)
    await vi.waitFor(() => {
      expect(model.layoutResult).toBeDefined()
    })
    return model
  }
  const drawn = (model: Awaited<ReturnType<typeof open>>) => ({
    nodes: model.graph!.nodes.length,
    paths: model.graph!.paths!.length,
    foldedBelowBp: model.foldedBelowBp,
  })
  const model = await open({
    spec: ggvSpec({
      layout: { mode: 'tubemap' },
      transform: [{ type: 'fold', threshold: 1000 }, { type: 'merge' }],
    }),
    gfaLocation: GFA_URL,
  })
  const whole = { nodes: 4, paths: 4, foldedBelowBp: undefined }
  expect(drawn(model)).toEqual(whole)
  await model.switchLayout('force')
  const folded = drawn(model)
  expect(folded.foldedBelowBp).toBe(1000)
  expect(folded.nodes).toBeLessThan(whole.nodes)
  expect(drawn(await open(getSnapshot(model)))).toEqual(folded)
  await model.switchLayout('tubemap')
  expect(drawn(model)).toEqual(whole)
  expect(drawn(await open(getSnapshot(model)))).toEqual(whole)
})

test('reads that land once their tube map is left lay nothing out again, so the zoom made since stays', async () => {
  const layouts = answerLayouts()
  let land = (_gaf: string) => {}
  mockReadFile.mockImplementation((_options: unknown, location: unknown) =>
    (location as { uri: string }).uri === READS_URL.uri
      ? new Promise<string>(resolve => {
          land = resolve
        })
      : Promise.resolve(BUBBLE_GFA),
  )
  const model = attachedModel({
    spec: ggvSpec({ layout: { mode: 'force' }, transform: [] }),
  })
  model.setWidth(800)
  await model.openGfaLocation(GFA_URL, READS_URL)
  model.startRenderingBackend(fakeRenderer())
  const toTubeMap = model.switchLayout('tubemap')
  await model.switchLayout('force')
  model.zoom(4, 100, 100)
  const [before, scale] = [layouts(), model.scale]
  land('r1\t6\t0\t6\t+\t>b0>r1\t3100\t1\t7\t6\t6\t60')
  await toTubeMap
  expect(layouts()).toBe(before)
  expect(model.viewportOwner).toBe('user')
  expect(model.scale).toBe(scale)
})

test('a file whose drawing fails is still the source, which the graph is drawn from once a setting lets it', async () => {
  answerLayouts()
  mockReadFile.mockResolvedValue(BUBBLE_GFA)
  const model = attachedModel({
    spec: ggvSpec({
      layout: { mode: 'force' },
      data: { limits: { nodes: 2 } },
      transform: [],
    }),
  })
  model.setWidth(800)
  await model.openGfaLocation(GFA_URL)
  expect(String(model.error)).toMatch('Graph too large to draw')
  model.setMaxGraphNodes(100)
  await vi.waitFor(() => {
    expect(model.drawnLayoutMode).toBe('force')
  })
  expect(getSnapshot(model).gfaLocation).toEqual(GFA_URL)
  expect(model.displayName).toBe('whole.gfa')
})

const GAF = 'r1\t6\t0\t6\t+\t>b0>r1\t3100\t2997\t3003\t6\t6\t60'

test('a layout chosen while the reads of a tube map left are still loading is drawn', async () => {
  const runs: (() => void)[] = []
  mockRpcCall.mockImplementation(
    (_s: unknown, _method: string, args: never) =>
      new Promise(resolve => {
        runs.push(() => {
          resolve(layoutEngine(args))
        })
      }),
  )
  let land: ((gaf: string) => void) | undefined
  mockReadFile.mockImplementation((_options: unknown, location: unknown) =>
    (location as { uri: string }).uri === READS_URL.uri
      ? new Promise<string>(resolve => {
          land = resolve
        })
      : Promise.resolve(BUBBLE_GFA),
  )
  const model = attachedModel({
    spec: ggvSpec({ layout: { mode: 'anchored' }, transform: [] }),
  })
  model.setWidth(800)
  await model.openGfaLocation(GFA_URL, READS_URL)
  expect(model.drawnLayoutMode).toBe('anchored')
  const toTubeMap = model.switchLayout('tubemap')
  const toForce = model.switchLayout('force')
  await vi.waitFor(() => {
    expect(runs).toHaveLength(1)
    expect(land).toBeDefined()
  })
  // the reads land while the engine runs over the graph they are of
  land!(GAF)
  await toTubeMap
  runs[0]!()
  await toForce
  expect(model.drawnLayoutMode).toBe('force')
  expect(model.isLoading).toBe(false)
})

test('a walk picked for x keeps the fold of a layout switched to, as of one opened, and the reads for the tube map', async () => {
  answerLayouts()
  mockReadFile.mockImplementation((_options: unknown, location: unknown) =>
    Promise.resolve(
      (location as { uri: string }).uri === READS_URL.uri ? GAF : BUBBLE_GFA,
    ),
  )
  const model = attachedModel({
    spec: ggvSpec({
      layout: { mode: 'tubemap' },
      transform: [{ type: 'fold', threshold: 1000 }, { type: 'merge' }],
    }),
  })
  model.setWidth(800)
  await model.openGfaLocation(GFA_URL, READS_URL)
  expect(model.graph!.reads).toHaveLength(1)
  await model.switchLayout('force')
  expect(model.foldedBelowBp).toBe(1000)
  model.setReferencePath('A#1#ctg')
  await model.recomputeLayout()
  expect(model.activeReferencePath).toBe('A#1#ctg')
  expect(model.foldedBelowBp).toBe(1000)
  await model.switchLayout('tubemap')
  expect(model.foldedBelowBp).toBeUndefined()
  expect(model.graph!.reads).toHaveLength(1)
})

// b0 and b00 are passed as one by both walks, so a merge joins them
const CHAIN_GFA = [
  'H\tVN:Z:1.1',
  'S\tb0\t*\tLN:i:3000',
  'S\tb00\t*\tLN:i:3000',
  'S\tr1\t*\tLN:i:100',
  'S\ta1\t*\tLN:i:120',
  'S\tb1\t*\tLN:i:3000',
  'L\tb0\t+\tb00\t+\t0M',
  'L\tb00\t+\tr1\t+\t0M',
  'L\tb00\t+\ta1\t+\t0M',
  'L\tr1\t+\tb1\t+\t0M',
  'L\ta1\t+\tb1\t+\t0M',
  'W\tGRCh38\t0\tchr1\t0\t9100\t>b0>b00>r1>b1',
  'W\tA\t1\tctg\t0\t9120\t>b0>b00>a1>b1',
  '',
].join('\n')

const MERGED = ['a1', 'b0', 'b1', 'r1']
const UNMERGED = ['a1', 'b0', 'b00', 'b1', 'r1']

describe("a force layout's merge", () => {
  // `reads` on b00, which a merge joins to b0
  const openMerged = async (
    transform: readonly TransformStep[],
    reads?: typeof READS_URL,
  ) => {
    answerLayouts()
    mockReadFile.mockImplementation((_options: unknown, location: unknown) =>
      Promise.resolve(
        (location as { uri: string }).uri === READS_URL.uri
          ? 'r1\t6\t0\t6\t+\t>b00>r1\t3100\t2997\t3003\t6\t6\t60'
          : CHAIN_GFA,
      ),
    )
    const model = attachedModel({
      spec: ggvSpec({ layout: { mode: 'force' }, transform }),
    })
    model.setWidth(800)
    await model.openGfaLocation(GFA_URL, reads)
    return model
  }
  const names = (model: Awaited<ReturnType<typeof openMerged>>) =>
    model.graph!.nodes.map(node => node.name).toSorted()

  test.each<[string, readonly TransformStep[]]>([
    ['alone', [{ type: 'merge' }]],
    ['under a fold', [{ type: 'fold', threshold: 1000 }, { type: 'merge' }]],
  ])(
    '%s is left behind in a tube map, and is back in force',
    async (_, steps) => {
      const model = await openMerged(steps)
      const merged = names(model)
      expect(merged).not.toContain('b00')
      await model.switchLayout('tubemap')
      expect(names(model)).toEqual(UNMERGED)
      await model.switchLayout('force')
      expect(names(model)).toEqual(merged)
    },
  )

  test('is left behind after a walk is picked for x', async () => {
    const model = await openMerged([{ type: 'merge' }])
    model.setReferencePath('A#1#ctg')
    await model.recomputeLayout()
    expect(model.activeReferencePath).toBe('A#1#ctg')
    expect(names(model)).toEqual(MERGED)
    await model.switchLayout('tubemap')
    expect(model.activeReferencePath).toBe('A#1#ctg')
    expect(names(model)).toEqual(UNMERGED)
  })

  test('takes no reads off the tube map', async () => {
    const model = await openMerged([{ type: 'merge' }], READS_URL)
    const toTubeMapAndBack = async () => {
      await model.switchLayout('tubemap')
      expect(model.graph!.reads!.map(read => read.name)).toEqual(['r1'])
      expect(names(model)).toEqual(UNMERGED)
      await model.switchLayout('force')
      expect(names(model)).toEqual(MERGED)
    }
    await toTubeMapAndBack()
    await toTubeMapAndBack()
  })
})
