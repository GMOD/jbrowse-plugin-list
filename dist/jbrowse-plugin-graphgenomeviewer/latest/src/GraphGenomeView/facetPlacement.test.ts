import { layoutEngine } from '@jbrowse/bandage-core/layoutEngines'

import { ggvSpec } from '../graphSpec/hostSpec'
import { mockRpcCall, mockSession } from './modelTestMocks'
import { attachedModel } from './modelTestSupport'

vi.mock('@jbrowse/core/util', async () =>
  (await import('./modelTestMocks')).coreUtilMock(),
)
vi.mock(import('@jbrowse/core/configuration'), async importOriginal =>
  (await import('./modelTestMocks')).configurationMock(await importOriginal()),
)
vi.mock('@jbrowse/core/util/io', async () =>
  (await import('./modelTestMocks')).ioMock(),
)

// HG1's assembly breaks between b1 and b2, so it is in two records. Its first
// runs as HG2's does, so the two are one thread, named for HG2; its second is
// a thread of its own. HG3 takes neither allele.
const GFA = [
  'H\tVN:Z:1.1',
  'S\tb0\t*\tLN:i:3000',
  'S\tr1\t*\tLN:i:300',
  'S\ta1\t*\tLN:i:4000',
  'S\tb1\t*\tLN:i:3000',
  'S\tb2\t*\tLN:i:3000',
  'S\tr2\t*\tLN:i:300',
  'S\ta2\t*\tLN:i:5000',
  'S\tb3\t*\tLN:i:3000',
  'L\tb0\t+\tr1\t+\t0M',
  'L\tb0\t+\ta1\t+\t0M',
  'L\tr1\t+\tb1\t+\t0M',
  'L\ta1\t+\tb1\t+\t0M',
  'L\tb1\t+\tb2\t+\t0M',
  'L\tb2\t+\tr2\t+\t0M',
  'L\tb2\t+\ta2\t+\t0M',
  'L\tr2\t+\tb3\t+\t0M',
  'L\ta2\t+\tb3\t+\t0M',
  'W\tGRCh38\t0\tchr6\t1000\t13600\t>b0>r1>b1>b2>r2>b3',
  'W\tHG2\t1\tc2\t0\t10000\t>b0>a1>b1',
  'W\tHG2\t1\tc2b\t0\t6300\t>b2>r2>b3',
  'W\tHG1\t1\tc1\t0\t10000\t>b0>a1>b1',
  'W\tHG1\t1\tc1\t50000\t61000\t>b2>a2>b3',
  'W\tHG3\t1\tc3\t0\t12600\t>b0>r1>b1>b2>r2>b3',
  '',
].join('\n')

test.each(['walk', 'sample'] as const)(
  'a walk in pieces of two threads, split by %s, takes a cell for each beside the others',
  async field => {
    mockSession.tracks = [
      {
        trackId: 'graph',
        assemblyNames: ['hg38'],
        adapter: { type: 'GfaTabixAdapter' },
      },
    ]
    mockRpcCall.mockImplementation((_s: unknown, method: string, args: never) =>
      method === 'GetSubgraph'
        ? Promise.resolve(GFA)
        : method === 'GraphComputeLayout'
          ? Promise.resolve(layoutEngine(args))
          : Promise.resolve([]),
    )
    const model = attachedModel({
      spec: ggvSpec({
        layout: { mode: 'force' },
        transform: [{ type: 'fold', threshold: 1000 }],
        facet: { field },
        walks: [{ name: 'HG1#1#c1' }, { name: 'HG3#1#c3' }],
      }),
      loadedTrackId: 'graph',
      loadedRegion: {
        refName: 'chr6',
        assemblyName: 'hg38',
        start: 1000,
        end: 13_600,
      },
    } as never)
    // the first case loads the layout engine too, over a second on a busy machine
    await vi.waitFor(
      () => {
        expect(model.layoutResult).toBeDefined()
      },
      { timeout: 10_000 },
    )
    expect(
      model.facetPanels!.map(({ walks: [walk] }) => walk!.picked?.[0]),
    ).toEqual(['HG1#1#c1', 'HG1#1#c1', 'HG3#1#c3'])
    expect(model.facetPlacement!.cells).toEqual([0, 1, 2])
  },
)
