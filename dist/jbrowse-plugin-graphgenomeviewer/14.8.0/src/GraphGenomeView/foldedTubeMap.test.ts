import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'
import { observable, runInAction } from 'mobx'

import { ggvSpec } from '../graphSpec/hostSpec'
import { mockRpcCall, mockSession } from './modelTestMocks'
import { attachedModel, fakeRenderer } from './modelTestSupport'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

const hovered = observable.box<unknown>(undefined, { deep: false })
Object.defineProperty(mockSession, 'hovered', { get: () => hovered.get() })

// 40 SNPs 99 bp apart, FWD on the other allele of each: more columns than the
// pane holds, so a tube map at its defaults folds them into one box
const SNPS = Array.from({ length: 40 }, (_, i) => i)
const walk = (allele: string) =>
  `${SNPS.map(i => `>b${i}>${allele}${i}`).join('')}>b40`
const GFA = [
  'H\tVN:Z:1.1',
  ...SNPS.flatMap(i => [
    `S\tb${i}\t*\tLN:i:99`,
    `S\tr${i}\t*\tLN:i:1`,
    `S\ta${i}\t*\tLN:i:1`,
  ]),
  'S\tb40\t*\tLN:i:100',
  ...SNPS.flatMap(i => [
    `L\tb${i}\t+\tr${i}\t+\t0M`,
    `L\tb${i}\t+\ta${i}\t+\t0M`,
    `L\tr${i}\t+\tb${i + 1}\t+\t0M`,
    `L\ta${i}\t+\tb${i + 1}\t+\t0M`,
  ]),
  `W\tGRCh38\t0\tchr6\t1000\t5100\t${walk('r')}`,
  `W\tFWD\t1\tctgF\t900000\t904100\t${walk('a')}`,
  '',
].join('\n')

async function folded() {
  mockSession.tracks = [
    {
      trackId: 'graph',
      assemblyNames: ['hg38'],
      adapter: {
        type: 'GfaTabixAdapter',
        assemblyNameToPanSN: { hg38: 'GRCh38' },
      },
    },
  ]
  mockSession.assemblyNames = ['hg38', 'FWD']
  mockRpcCall.mockImplementation((_s: unknown, method: string, args: never) =>
    method === 'GetSubgraph'
      ? Promise.resolve(GFA)
      : method === 'GraphComputeLayout'
        ? Promise.resolve(layoutEngine(args))
        : Promise.resolve([]),
  )
  const model = attachedModel({
    spec: ggvSpec({ layout: { mode: 'tubemap' }, hover: 'everything' }),
    loadedTrackId: 'graph',
    loadedRegion: {
      refName: 'chr6',
      assemblyName: 'hg38',
      start: 1000,
      end: 5100,
    },
  } as never)
  await vi.waitFor(() => {
    expect(model.layoutResult).toBeDefined()
  })
  model.setWidth(800)
  model.startRenderingBackend(fakeRenderer())
  expect(model.layoutResult!.tubeMap!.fold).toBeDefined()
  expect(model.drawnGraph!.nodes).toHaveLength(1)
  return { model, box: model.drawnGraph!.nodes[0]!.id }
}

const at = (l: { refName: string; start: number; end: number }) =>
  `${l.refName}:${l.start}-${l.end}`

test("a folded box is banded and opened on each haplotype's own bp, its other alleles among them", async () => {
  const { model, box } = await folded()
  model.setHoveredNode(box)
  expect(model.assemblyHoverHighlights.map(at)).toEqual(['ctgF:900000-904100'])
  expect(
    model.nodeLaunchTargets(box).own.map(({ location }) => at(location)),
  ).toEqual(['ctgF:900000-904100', 'chr6:1000-5100'])
})

test('a linear view hovered over a node a tube map folded lights the box holding it', async () => {
  const { model, box } = await folded()
  runInAction(() => {
    hovered.set({
      hoverPosition: {
        refName: 'chr6',
        assemblyName: 'hg38',
        coord0: 1550,
        coord: 1551,
      },
    })
  })
  expect(model.hoveredNode).toBe(box)
  expect(model.hoveredSpan).toEqual({ start: 1000, end: 5100 })
})
