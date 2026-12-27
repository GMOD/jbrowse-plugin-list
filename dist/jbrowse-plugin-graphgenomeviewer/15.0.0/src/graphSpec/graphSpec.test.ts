import { withDefaults } from '@jbrowse/bandage-core/grammar/defaults'
import { THREAD_CONTIG_THICKNESS } from '@jbrowse/bandage-core/nodeWidths'
import { refusingUndeclaredKeys, setConf } from '@jbrowse/core/configuration'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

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
import { configSpec, readKept } from './configSpec'
import { ggvSpec } from './hostSpec'
import { specWith, withSamples } from './specPath'

import type { LinearGraphDisplayModel } from '../LinearGraphDisplay/model'
import type { AnyConfigurationModel } from '@jbrowse/core/configuration'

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

test("a graph genome view snapshot stating the anchored layout's old name, auto, is refused and told the name is anchored", () => {
  expect(() => restoredView({ spec: { layout: { mode: 'auto' } } })).toThrow(
    'the anchored layout, which "auto" named, is "anchored"',
  )
})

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

const BOUNDARIES = [
  -1,
  0,
  0.5,
  1,
  2,
  '',
  'a',
  'auto',
  'all',
  'none',
  true,
  false,
  [],
  ['a'],
  [''],
]
const ONLY_BOUNDARIES = [
  { only: ['a'] },
  { only: [] },
  { only: [''] },
  { only: 'a' },
  { only: ['a'], also: 1 },
]
const bare = (value: unknown) => value
const ranged = (value: unknown) => ({ range: [value, value] })

const takes = (write: () => unknown) => {
  try {
    write()
    return true
  } catch {
    return false
  }
}

test.each([
  ['data.hops', bare],
  ['data.context', bare],
  ['data.limits.nodes', bare],
  ['data.limits.bp', bare],
  ['data.haplotypes', bare],
  ['data.unabridged', bare],
  ['facet.columns', bare],
  ['nodes.encoding.strokeWidth.value', bare],
  ['nodes.encoding.strokeWidth.scale.unknown', bare],
  ['nodes.encoding.strokeWidth.scale.invalid', bare],
  ['nodes.encoding.strokeWidth.scale', ranged],
  ['nodes.encoding.opacity.value', bare],
  ['nodes.encoding.opacity.scale.unknown', bare],
  ['nodes.encoding.opacity.scale.invalid', bare],
  ['nodes.encoding.opacity.scale', ranged],
  ['links.encoding.strokeWidth.value', bare],
  ['links.encoding.opacity.value', bare],
  ['links.encoding.opacity.scale.unknown', bare],
  ['links.encoding.opacity.scale', ranged],
  ['deletions.encoding.strokeWidth.value', bare],
  ['threads.encoding.strokeWidth.value', bare],
  ['threads.encoding.strokeWidth.scale', ranged],
])('a display config writes at %s what core reads there', (at, written) => {
  const path = at.split('.')
  const answers = (write: (value: unknown) => unknown) =>
    BOUNDARIES.map(value => takes(() => write(written(value))))
  expect(
    answers(value => {
      const conf: AnyConfigurationModel = configSchemaFactory().create({
        type: 'LinearGraphDisplay',
        displayId: 'bounds',
      })
      setConf(conf, path, value)
    }),
  ).toEqual(answers(value => specWith({}, path, value)))
})

test('a display config writes at data.unabridged the lists read with no others that core reads there', () => {
  const path = ['data', 'unabridged']
  const answers = (write: (value: unknown) => unknown) =>
    ONLY_BOUNDARIES.map(value => takes(() => write(value)))
  expect(
    answers(value => {
      const conf: AnyConfigurationModel = configSchemaFactory().create({
        type: 'LinearGraphDisplay',
        displayId: 'bounds',
      })
      setConf(conf, path, value)
    }),
  ).toEqual(answers(value => specWith({}, path, value)))
  expect(answers(value => specWith({}, path, value))).toEqual([
    true,
    true,
    false,
    false,
    false,
  ])
})

test('a display config takes haplotypes as the field of a node or link colour, width and opacity, and lifted for a node opacity alone', () => {
  const display = (stated: object) =>
    configSchemaFactory().create({
      type: 'LinearGraphDisplay',
      displayId: 'fields',
      ...stated,
    })
  const byHaplotypes = { field: 'haplotypes' }
  const stated = {
    nodes: {
      encoding: {
        color: byHaplotypes,
        strokeWidth: byHaplotypes,
        opacity: { field: 'lifted' },
      },
    },
    links: {
      encoding: {
        color: byHaplotypes,
        strokeWidth: byHaplotypes,
        opacity: byHaplotypes,
      },
    },
  }
  expect(configSpec(display(stated))).toEqual({ spec: stated, problems: [] })
  expect(() =>
    display({ nodes: { encoding: { strokeWidth: { field: 'lifted' } } } }),
  ).toThrow('/nodes/encoding/strokeWidth/field')
})

test('configSpec leaves out only the key the reader refuses, keeping the rest of its slot, and names it', () => {
  const read = configSpec(
    configSchemaFactory().create({
      type: 'LinearGraphDisplay',
      displayId: 'invalid',
      links: { encoding: { strokeWidth: { value: 3, scale: { invalid: 2 } } } },
    }),
  )
  expect(read.spec.links?.encoding?.strokeWidth).toEqual({ value: 3 })
  expect(read.problems.map(problem => problem.path)).toEqual([
    'links.encoding.strokeWidth.scale.invalid',
  ])
})

test('names that are all digits stay names, and a width range is px numbers', () => {
  const conf = configSchemaFactory().create({
    type: 'LinearGraphDisplay',
    displayId: 'd',
    data: { haplotypes: ['6909', '9533'] },
    rows: { kept: ['6909'] },
    nodes: { encoding: { strokeWidth: { scale: { range: [2, 9] } } } },
  })
  const { spec, problems } = configSpec(conf)
  expect(problems).toEqual([])
  expect(spec.data?.haplotypes).toEqual(['6909', '9533'])
  expect(spec.rows?.kept).toEqual(['6909'])
  expect(spec.nodes?.encoding?.strokeWidth).toMatchObject({
    scale: { range: [2, 9] },
  })
})

test.each([
  [
    { data: { context: -1, haplotypes: ['HG002#1'], limits: { nodes: 500 } } },
    ['data.context'],
    { data: { haplotypes: ['HG002#1'], limits: { nodes: 500 } } },
  ],
  [{ data: { format: { type: 'bam' } } }, ['data.format.type'], {}],
  [
    {
      nodes: { encoding: { color: { field: 'depth', value: '#ff0000' } } },
      links: { show: false },
    },
    ['nodes.encoding.color'],
    { links: { show: false } },
  ],
  [
    {
      data: { haplotypes: ['a', ''], reference: 'GRCh38' },
      transform: [{ type: 'fold', threshold: -5 }, { type: 'merge' }],
    },
    ['data.haplotypes[1]', 'transform[0].threshold'],
    { data: { reference: 'GRCh38' }, transform: [{ type: 'merge' }] },
  ],
])(
  'a spec stating %j reads less the narrowest member holding each of %j',
  (stated, paths, spec) => {
    const read = readKept(stated)
    expect(read.spec).toEqual(spec)
    expect(read.problems.map(problem => problem.path)).toEqual(paths)
  },
)

test("a view's spec turns a site's lightness and the nodes' opacity off with null, and the band a cut folds takes no lightness", () => {
  const view = restoredView({
    spec: {
      sites: { encoding: { lightness: null } },
      nodes: { encoding: { opacity: null } },
    },
  })
  expect(view.spec.nodes?.encoding?.opacity).toBeNull()
  expect(view.chosenSite).toEqual({
    strokeWidth: { field: 'haplotypes' },
    lightness: null,
  })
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
    THREADS,
    { type: 'merge' },
  ])
  expect(ggvSpec({ layout: { mode: 'tubemapref' } }).frame).toBe('view')
})

test("a width stating only its scale maps core's default field through it, where the one width Bandage draws unfolded was laid under the scale and won", () => {
  const { nodes, links } = withDefaults(
    ggvSpec({
      transform: [],
      nodes: { encoding: { strokeWidth: { scale: { range: [1, 10] } } } },
      links: { encoding: { strokeWidth: { scale: { range: [1, 3] } } } },
    }),
  )
  expect(nodes?.encoding?.strokeWidth).toEqual({
    field: 'depth',
    scale: { type: 'linear', range: [1, 10] },
  })
  expect(links?.encoding?.strokeWidth).toEqual({
    field: 'depth',
    scale: { type: 'linear', range: [1, 3] },
  })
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

test('switching a view to a tube map keeps an auto fold and states merge, and back states the threads fold alone', async () => {
  const { pane } = await forceGraph()
  expect(pane.statedSpec.transform).toEqual([THREADS])
  pane.setLayoutMode('tubemap')
  expect(pane.statedSpec.transform).toEqual([THREADS, { type: 'merge' }])
  expect(pane.hostSpec.transform).toEqual([THREADS, { type: 'merge' }])
  expect(pane.tubeMapFold).toBe('auto')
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

test('a display config holding a value core refuses still draws, the value unset and named once', async () => {
  const { view } = createEnvironment({
    display: {
      data: {
        hops: 0.5,
        context: -2,
        haplotypes: ['HG1#1', ''],
        limits: { nodes: 2.5 },
      },
      facet: { field: 'walk', columns: 1.5 },
      nodes: {
        encoding: {
          opacity: { value: 3 },
          strokeWidth: { scale: { range: [-2, 4], unknown: -3 } },
        },
      },
    },
  })
  const notices = vi
    .mocked(console.warn)
    .mock.calls.map(([notice]) => String(notice))
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('graph')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  expect(notices).toEqual(
    [
      'GraphData.hops takes a whole number of 0 or more, not 0.5',
      'GraphData.context takes a whole number of 0 or more, not -2',
      'GraphData.haplotypes takes a list of names, not ["HG1#1",""]',
      'GraphDataLimits.nodes takes a whole number of 1 or more, not 2.5',
      'GraphNodeStrokeWidthScale.range takes a list, each a number of 0 or more, not ["-2","4"]',
      'GraphNodeStrokeWidthScale.unknown takes a number of 0 or more, not -3',
      'GraphNodeOpacity.value takes a number from 0 to 1, not 3',
      'GraphFacet.columns takes a whole number of 1 or more, not 1.5',
    ].map(notice => `${notice}: loading without it`),
  )
  expect(display.configSpecRead.spec).toEqual({ facet: { field: 'walk' } })
  expect(display.graph).toBeDefined()
})

test('a display config passes the slots that state core spec keys into the spec it renders', () => {
  const stated = {
    layout: { spacing: 2, separation: 3, along: 'GRCh38#0#chr6' },
    resolve: { scale: { color: 'shared', strokeWidth: 'independent' } },
    data: { frequencies: { '146684935': 0.5, '2': 1.25 } },
    nodes: { encoding: { width: { scale: { type: 'identity' } } } },
    axis: { show: true },
    genes: { data: { names: ['HLA-A', 'HLA-B'] } },
    threads: {
      reversed: 'step',
      encoding: {
        strokeWidth: { field: 'count', scale: { type: 'linear', rangeMin: 3 } },
      },
    },
    tubes: {
      encoding: { strokeWidth: { field: 'count', scale: { type: 'log' } } },
    },
    labels: {
      shares: { show: true },
      loops: {
        show: false,
        field: 'sample',
        max: 5,
        encoding: { color: { field: 'haplotype' } },
      },
      reference: { value: 'hg38 chr6' },
    },
    legend: { compact: true, counts: false },
  }
  const read = configSpec(
    configSchemaFactory().create({
      type: 'LinearGraphDisplay',
      displayId: 'passthrough',
      ...stated,
    }),
  )
  expect(read.problems).toEqual([])
  expect(read.spec).toMatchObject(stated)
})

test.each([
  [{ labels: { loops: { encoding: { color: { value: '#ff0000' } } } } }],
  [{ labels: { reference: { field: 'walk' } } }],
  [{ threads: { reversed: 'heads' } }],
  [{ tubes: { encoding: { strokeWidth: { value: 4 } } } }],
  [{ nodes: { encoding: { width: { scale: { type: 'linear' } } } } }],
  [{ nodes: { encoding: { width: { value: 84 } } } }],
  [
    {
      nodes: {
        encoding: {
          width: { scale: { type: 'linear', domain: [0, 50], range: [0, 1] } },
        },
      },
    },
  ],
  [
    {
      tubes: {
        encoding: {
          strokeWidth: {
            field: 'count',
            scale: { type: 'linear', domain: [0, 2], range: [0, 9] },
          },
        },
      },
    },
  ],
  [
    {
      tubes: {
        encoding: { strokeWidth: { scale: { type: 'log', invalid: 9 } } },
      },
    },
  ],
  [{ axis: { ticks: { show: true } } }],
  [{ axis: { ticks: { show: true, interval: 10_000 } } }],
  [
    {
      genes: {
        copies: 'reference',
        encoding: { strokeWidth: { value: 1.5 }, opacity: { value: 0.6 } },
      },
    },
  ],
])('a display config passes %j into the spec', stated => {
  const read = configSpec(
    configSchemaFactory().create({
      type: 'LinearGraphDisplay',
      displayId: 'passthrough',
      ...stated,
    }),
  )
  expect(read.problems).toEqual([])
  expect(read.spec).toMatchObject(stated)
})

test('a display config leaves the new spec keys out of the spec while it states none', () => {
  const read = configSchemaFactory().create({
    type: 'LinearGraphDisplay',
    displayId: 'unstated',
  })
  expect(configSpec(read).spec).toEqual(
    configSpec(
      configSchemaFactory().create({
        type: 'LinearGraphDisplay',
        displayId: 'unstated',
      }),
    ).spec,
  )
  const { spec } = configSpec(read)
  expect(spec.resolve).toBeUndefined()
  expect(spec.axis).toBeUndefined()
  expect(spec.layout?.spacing).toBeUndefined()
  expect(spec.data?.frequencies).toBeUndefined()
  expect(spec.legend?.compact).toBeUndefined()
})

test.each([
  ['layout.spacing', 0],
  ['layout.separation', -1],
  ['threads.encoding.strokeWidth.scale.rangeMin', -1],
  ['tubes.encoding.strokeWidth.scale.range', [1, 5]],
  ['nodes.encoding.width.scale.domain', [0, 0]],
  ['labels.loops.max', 0],
  ['axis.ticks.interval', 0.5],
  ['genes.data.names', ['']],
  ['genes.copies', 'some'],
  ['genes.encoding.strokeWidth.value', -1],
  ['genes.encoding.opacity.value', 1.5],
  ['data.frequencies', { a: -1 }],
])(
  'a display config writes at %s what core reads there: %j is refused',
  (at, value) => {
    const conf: AnyConfigurationModel = configSchemaFactory().create({
      type: 'LinearGraphDisplay',
      displayId: 'bounds',
    })
    expect(
      takes(() => {
        setConf(conf, at.split('.'), value)
      }),
    ).toBe(false)
    expect(
      takes(() => {
        specWith({}, at.split('.'), value)
      }),
    ).toBe(false)
  },
)

// a slot at its default is left out of the config, so one whose default is a
// setting the user can state cannot be told from unset
test('a display config keeps a setting stated as its layout would have it unset', () => {
  const read = (stated: object) =>
    configSpec(
      configSchemaFactory().create({
        type: 'LinearGraphDisplay',
        displayId: 'stated',
        ...stated,
      }),
    ).spec
  const ticks = { show: false, interval: 10_000 }
  expect(read({ axis: { ticks } }).axis).toEqual({ ticks })
  const fold = { type: 'fold', threshold: 'auto' }
  const unmerged = read({ layout: { mode: 'tubemap' }, transform: [fold] })
  expect(ggvSpec(unmerged).transform).toEqual([fold])
  expect(ggvSpec(read({ layout: { mode: 'tubemap' } })).transform).toEqual([
    fold,
    { type: 'merge' },
  ])
  expect(ggvSpec(read({})).transform).toEqual([fold])
})
