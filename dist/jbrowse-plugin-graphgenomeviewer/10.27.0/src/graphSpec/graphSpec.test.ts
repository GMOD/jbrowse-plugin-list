import { THREAD_CONTIG_THICKNESS } from '@jbrowse/bandage-core/nodeWidths'
import { refusingUndeclaredKeys } from '@jbrowse/core/configuration'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { configSpec } from './configSpec'
import { ggvSpec } from './hostSpec'
import { specWith, withSamples } from './specPath'
import {
  SIMPLE_GFA,
  WALKED_GFA,
  createModel,
  restoredView,
  rpcRespond,
} from '../GraphGenomeView/modelTestSupport'
import stateModelFactory from '../GraphGenomeView/viewModel'
import { configSchemaFactory } from '../LinearGraphDisplay/configSchema'
import {
  SETTLE_MS,
  WIDTH_PX,
  createEnvironment,
  fakeRenderer,
  forceGraph,
  shownGraph,
  wait,
} from '../LinearGraphDisplay/displayTestSupport'

import type { LinearGraphDisplayModel } from '../LinearGraphDisplay/model'

const THREADS = { type: 'fold', threshold: 'auto' }

test.each(['layoutMode', 'color', 'layers', 'subgraphHaplotypes'])(
  'a graph genome view snapshot holding the old %s is refused naming it',
  key => {
    expect(() => restoredView({ [key]: 'x' })).toThrow(key)
  },
)

test.each(['layoutMode', 'encoding', 'size', 'layers', 'drawing', 'key'])(
  'a display config writing the old %s slot is refused naming it',
  key => {
    expect(() =>
      refusingUndeclaredKeys(() =>
        configSchemaFactory().create({
          type: 'LinearGraphDisplay',
          displayId: 'old',
          [key]: 'x',
        }),
      ),
    ).toThrow(key)
  },
)

test.each([
  [{ layout: { mood: 'ordered' } }, 'mood'],
  [{ layout: { mode: 'sideways' } }, 'sideways'],
])(
  'a graph genome view snapshot whose spec is %j is refused naming %s',
  (spec, named) => {
    expect(() => restoredView({ spec })).toThrow(named)
  },
)

test('withSamples adds the sample table beside a facet or tube colour naming a column, and leaves any other spec as it is', () => {
  const table = { url: 'samples.tsv' }
  expect(
    withSamples({ facet: { field: 'population' } }, 'samples.tsv'),
  ).toEqual({
    facet: { field: 'population' },
    data: { samples: table },
  })
  expect(
    withSamples(
      { tubes: { encoding: { color: { field: 'population' } } } },
      'samples.tsv',
    ),
  ).toMatchObject({ data: { samples: table } })
  const own = {
    facet: { field: 'population' },
    data: { samples: { url: 'a' } },
  }
  expect(withSamples(own, 'samples.tsv')).toBe(own)
  const built = { facet: { field: 'walk' } }
  expect(withSamples(built, 'samples.tsv')).toBe(built)
  const column = { facet: { field: 'population' } }
  expect(withSamples(column, undefined)).toBe(column)
})

test('specWith writes a value at its path, unsets it with undefined and drops what that empties, and refuses what the grammar lacks', () => {
  const spec = specWith({}, ['layout', 'quality'], 3)
  expect(spec).toEqual({ layout: { quality: 3 } })
  expect(specWith(spec, ['layout', 'mode'], 'ordered')).toEqual({
    layout: { quality: 3, mode: 'ordered' },
  })
  expect(specWith(spec, ['layout', 'quality'], undefined)).toEqual({})
  expect(() => specWith(spec, ['layout', 'mode'], 'sideways')).toThrow(
    'sideways',
  )
  expect(
    specWith({}, ['facet', 'field'], 'population', 'samples.tsv'),
  ).toMatchObject({ data: { samples: { url: 'samples.tsv' } } })
})

test('configSpec reads the slots a config states, a facet column beside the sample table, and names a slot the reader refuses', () => {
  const config = configSchemaFactory().create({
    type: 'LinearGraphDisplay',
    displayId: 'spec',
    layout: { mode: 'ordered' },
    facet: { field: 'population' },
  })
  const withTable = configSpec(config, 'samples.tsv')
  expect(withTable.problems).toEqual([])
  expect(withTable.spec).toMatchObject({
    layout: { mode: 'ordered' },
    facet: { field: 'population' },
    data: { samples: { url: 'samples.tsv' } },
  })
  const without = configSpec(config)
  expect(without.spec.layout?.mode).toBe('ordered')
  expect(without.spec.facet).toBeUndefined()
  expect(without.problems.map(problem => problem.path)).toEqual(['facet.field'])
})

test('ggvSpec states GGV defaults where a spec states none: threads folded, Bandage widths under transform [], merge under a tube map, and the view frame', () => {
  const threads = ggvSpec({})
  expect(threads.transform).toEqual([THREADS])
  expect(threads.frame).toBe('view')
  expect(threads.nodes?.encoding?.strokeWidth).toBeUndefined()
  const bandage = ggvSpec({ transform: [] })
  expect(bandage.transform).toEqual([])
  expect(bandage.nodes?.encoding?.strokeWidth).toEqual({ value: 12 })
  expect(bandage.links?.encoding?.strokeWidth).toEqual({ value: 2 })
  expect(ggvSpec({ layout: { mode: 'tubemap' } }).transform).toEqual([
    { type: 'merge' },
  ])
  expect(ggvSpec({ layout: { mode: 'tubemapref' } }).frame).toBe('view')
})

test('ggvSpec leaves what a spec states', () => {
  const stated = ggvSpec({
    frame: 'cut',
    transform: [{ type: 'fold', threshold: 500 }],
    nodes: { encoding: { strokeWidth: { value: 3 } } },
  })
  expect(stated.frame).toBe('cut')
  expect(stated.transform).toEqual([{ type: 'fold', threshold: 500 }])
  expect(stated.nodes?.encoding?.strokeWidth).toEqual({ value: 3 })
  expect(
    ggvSpec({ layout: { mode: 'tubemap' }, transform: [] }).transform,
  ).toEqual([])
})

test('a display holds GGV defaults in its hostSpec, so the spec it hands a graph view states them', async () => {
  const { display } = await shownGraph()
  expect(display.hostSpec.transform).toEqual(
    ggvSpec(display.configSpecRead.spec).transform,
  )
  expect(display.hostSpec.transform).toEqual([THREADS])
  expect(display.hostSpec.frame).toBe('view')
  expect(display.graphViewSpec?.spec.transform).toEqual([THREADS])
  expect(display.graphViewSpec?.spec.frame).toBe('view')
  expect(display.graphViewSpec?.spec.nodes?.encoding?.strokeWidth).toEqual(
    display.hostSpec.nodes?.encoding?.strokeWidth,
  )
})

test('a view created with no spec keeps GGV defaults in its snapshot', () => {
  expect(getSnapshot(restoredView()).spec).toEqual(ggvSpec({}))
})

test("a view draws a graph with walks as core's thick threads and one without at core's widths by depth, stating neither", async () => {
  rpcRespond()
  const walked = createModel()
  await walked.loadGFA(WALKED_GFA, 'walks')
  expect(walked.spec.nodes?.encoding?.strokeWidth).toBeUndefined()
  expect(
    walked.resolvedSpec?.nodes?.encoding?.strokeWidth?.scale?.range?.at(-1),
  ).toBe(THREAD_CONTIG_THICKNESS)
  const plain = createModel()
  await plain.loadGFA(SIMPLE_GFA, 'plain')
  expect(plain.spec.nodes?.encoding?.strokeWidth).toBeUndefined()
  expect(plain.resolvedSpec?.nodes?.encoding?.strokeWidth?.scale?.type).toBe(
    'sqrt',
  )
})

test('a view created with a spec takes it as it is', () => {
  const view = restoredView({ spec: { layout: { mode: 'ordered' } } })
  expect(view.spec.transform).toBeUndefined()
  expect(view.spec.frame).toBeUndefined()
})

async function displayStating(display: Record<string, unknown>) {
  const { view } = createEnvironment()
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph', {}, { type: 'LinearGraphDisplay', ...display })
  const shown = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  shown.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  return shown
}

const WINDOW = {
  refName: 'chr1',
  assemblyName: 'hg38',
  start: 1_000_000,
  end: 1_060_000,
  bpPerPx: 60,
  span: 60_000,
  regionStart: 0,
  regionEnd: 10_000_000,
}

test('a stated numeric fold threshold sets the cut fold under a node layout, and not under a tube map', async () => {
  const transform = [{ type: 'fold', threshold: 500 }]
  const forced = await displayStating({ layout: { mode: 'force' }, transform })
  expect(forced.wantedFoldBp(forced.cutRung, WINDOW)).toBe(500)
  expect(forced.foldFor(forced.cutRung, WINDOW)).toBe(500)
  const unstated = await displayStating({ layout: { mode: 'force' } })
  expect(unstated.wantedFoldBp(unstated.cutRung, WINDOW)).not.toBe(500)
  const tubes = await displayStating({ layout: { mode: 'tubemap' }, transform })
  expect(tubes.wantedFoldBp(tubes.cutRung, WINDOW)).not.toBe(500)
  expect(tubes.foldFor(tubes.cutRung, WINDOW)).not.toBe(500)
})

test('a display config refuses a bare string facet', () => {
  expect(() =>
    refusingUndeclaredKeys(() =>
      configSchemaFactory().create({
        type: 'LinearGraphDisplay',
        displayId: 'bare',
        facet: 'walk',
      }),
    ),
  ).toThrow()
})

test('switching a view to a tube map drops an auto fold and states merge, and back states the threads fold again', async () => {
  const { pane } = await forceGraph()
  expect(pane.statedSpec.transform).toEqual([THREADS])
  pane.setLayoutMode('tubemap')
  expect(pane.statedSpec.transform).toEqual([{ type: 'merge' }])
  expect(pane.hostSpec.transform).toEqual([{ type: 'merge' }])
  pane.setLayoutMode('force')
  expect(pane.statedSpec.transform).toEqual([THREADS])
  expect(pane.hostSpec.transform).toEqual([THREADS])
})

test('a view switched to a tube map and back keeps the transform its node layout had, Bandage drawing included', () => {
  const view = stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: ggvSpec({ transform: [] }),
  })
  view.setLayoutMode('tubemap')
  expect(view.spec.transform).toEqual([{ type: 'merge' }])
  view.setLayoutMode('force')
  expect(view.spec.transform).toEqual([])
})

test('rows keep the names listed beside lifted, in order, and the lifted walks where it stands', () => {
  const view = stateModelFactory().create({
    type: 'GraphGenomeView',
    spec: { rows: { kept: ['HG2', 'lifted', 'HG1#1'] } },
  })
  expect(view.keptRowSamples).toEqual(['HG2', 'HG1#1'])
  expect(view.walkRowsFollowLift).toBe(true)
})
