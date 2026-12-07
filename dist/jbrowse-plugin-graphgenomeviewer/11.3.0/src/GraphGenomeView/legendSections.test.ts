import { COMPRESSED_KEY } from '@jbrowse/bandage-core/bubbleSpreads'
import { resolvedSpecOf } from '@jbrowse/bandage-core/grammar/resolve'
import { drawnMarks, graphKey } from '@jbrowse/bandage-core/graphKey'
import { LIFT_BACKDROP_CSS } from '@jbrowse/bandage-core/renderer/GeometryBuilder'
import { keyMotif } from '@jbrowse/bandage-core/renderer/keyMotifs'
import { walkLift } from '@jbrowse/bandage-core/walkHighlight'

import {
  legendSections,
  rowPitch,
  swatchHeight,
  swatchWidth,
  tubeMapRows,
  walkRowSwatch,
} from './legendSections'

import type { GraphPaneModel } from './model'
import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { GraphKeyOptions } from '@jbrowse/bandage-core/graphKey'
import type { Graph } from '@jbrowse/bandage-core/types'

function labels(
  readsShown: { shown: number; total: number } | undefined,
  backwards = false,
) {
  const model = {
    tubeMapKeys: {
      backwards,
      haplotypeTube: '#7ad',
      logWidths: false,
      foldBp: undefined,
      forwardReads: true,
      reverseReads: false,
      substitution: false,
      insertion: false,
      deletion: false,
    },
    readsShown,
  }
  return tubeMapRows(model as unknown as GraphPaneModel).map(r => r.label)
}

test('a sampled read set says how many of its reads are drawn', () => {
  expect(labels({ shown: 5000, total: 12_345 })).toContain(
    '5,000 of 12,345 reads shown',
  )
})

test('a read set drawn whole says nothing of its count', () => {
  expect(labels({ shown: 40, total: 40 }).join()).not.toMatch(/reads shown/)
})

test('a tube map keys its backwards heads only while a walk runs a node backwards', () => {
  expect(labels(undefined, true)).toContain(
    'walk runs backwards along the node',
  )
  expect(labels(undefined, false)).not.toContain(
    'walk runs backwards along the node',
  )
})

// a drawing of nodes of more than one thickness, and plain links, and no
// other mark
const MARKS = {
  ...drawnMarks([]),
  plainNode: true,
  plainLink: true,
  widthsVary: true,
}

// A pane model holding bandage-core's key for `graph`, as model.graphKey
// builds it
function keyModel(
  graph: Graph,
  options: Partial<Omit<GraphKeyOptions, 'spec'>> & { spec?: GraphSpec } = {},
  layout: { compressed?: true } = {},
) {
  const { spec = NODES_BY_DEPTH, ...keyOptions } = options
  return {
    walkLift: undefined,
    bubbleHalos: [],
    pathLegend: [],
    askedInFullChips: [],
    tubeMapKeys: {},
    drawnGraph: graph,
    graphKey: graphKey(graph, layout, {
      marks: MARKS,
      spec: resolvedSpecOf(spec, graph),
      ...keyOptions,
    }),
  } as unknown as GraphPaneModel
}

const RAMP_SPEC = (domainMin: number, domainMax: number): GraphSpec => ({
  nodes: {
    encoding: { color: { field: 'position', scale: { domainMin, domainMax } } },
  },
})

const NODES_BY_DEPTH: GraphSpec = {
  links: { encoding: { strokeWidth: { value: 2 } } },
  nodes: {
    encoding: { strokeWidth: { field: 'depth', scale: { type: 'sqrt' } } },
  },
}

const LINKS_BY_WALKS: GraphSpec = {
  links: {
    encoding: { strokeWidth: { field: 'depth', scale: { type: 'linear' } } },
  },
}

const node = (id: string, depth: number) => ({
  id,
  name: id,
  length: 10,
  depth,
})

const DEPTHS: Graph = {
  name: 'depths',
  nodes: [node('a', 1), node('b', 26)],
  edges: [{ from: 'a', to: 'b', pathIds: ['p', 'q'] }],
  paths: Array.from({ length: 26 }, (_, i) => ({
    name: `w${i}`,
    nodeIds: ['a'],
  })),
}

function rowsOf(model: GraphPaneModel, testid: string) {
  return legendSections(model).find(s => s.testid === testid)?.rows
}

// toLocaleString with no locale writes 1.000 for a German viewer
test("the ramp key's bp read the same in every locale", () => {
  const format = Number.prototype.toLocaleString
  const german = vi
    .spyOn(Number.prototype, 'toLocaleString')
    .mockImplementation(function (this: number, locales, options) {
      return format.call(this, locales ?? 'de-DE', options)
    })
  const model = keyModel(
    { name: 'empty', nodes: [], edges: [] },
    {
      spec: RAMP_SPEC(999.5, 123_456.5),
    },
  )
  const [ramp] = legendSections(model)
  german.mockRestore()
  expect(ramp!.rows[0]!.under).toBe('1,001-123,457 (122 kb)')
})

test("the legend draws bandage-core's key, each section under the plugin's testid", () => {
  const model = keyModel(
    DEPTHS,
    { spec: { ...NODES_BY_DEPTH, ...LINKS_BY_WALKS } },
    { compressed: true },
  )
  expect(rowsOf(model, 'graph-width-legend')!.map(r => r.label)).toEqual([
    'depth 26',
    'depth 1',
  ])
  expect(
    rowsOf(model, 'graph-width-legend')!.map(r => swatchHeight(r.swatch!)),
  ).toEqual(
    model.graphKey[0]!.entries.map(e =>
      e.swatch?.kind === 'width' ? e.swatch.px : 0,
    ),
  )
  // the link key reads the links' passes, not the nodes' depths
  expect(rowsOf(model, 'graph-link-width-legend')!.map(r => r.label)).toEqual([
    '2 walks',
    '1 walk',
  ])
  expect(rowsOf(model, 'graph-compressed-legend')!.map(r => r.label)).toEqual([
    COMPRESSED_KEY,
  ])
})

test('a plain link has no key row, with walks or without', () => {
  const { paths: _, ...rgfa } = DEPTHS
  for (const graph of [DEPTHS, rgfa]) {
    expect(
      legendSections(keyModel(graph)).flatMap(s => s.rows.map(r => r.label)),
    ).not.toContain('link')
  }
})

test('a tip drawn where a line continues outside the region has its key row among the marks, and none drawn has none', () => {
  const drawn = keyModel(DEPTHS, { marks: { ...MARKS, ends: true } })
  expect(drawn.graphKey.map(section => section.id)).toContain('line-ends')
  expect(rowsOf(drawn, 'graph-line-end-legend')).toMatchObject([
    {
      label: 'continues outside the region',
      swatch: {
        kind: 'motif',
        motif: expect.objectContaining({
          width: keyMotif({ kind: 'lineEnd', ink: 0, node: 0 }).width,
        }),
      },
    },
  ])
  expect(
    legendSections(drawn).find(s => s.testid === 'graph-line-end-legend')
      ?.group,
  ).toBe('Marks')
  expect(rowsOf(keyModel(DEPTHS), 'graph-line-end-legend')).toBeUndefined()
})

test('colour keys are square chips, unlike the thickness bars', () => {
  const model = keyModel(
    { name: 'off', nodes: [node('x', 1)], edges: [] },
    {
      spec: RAMP_SPEC(0, 1000),
      marks: { ...MARKS, offReference: true },
    },
  )
  const [ramp] = legendSections(model)
  const off = ramp!.rows.find(r => r.key === 'off')!.swatch!
  expect(swatchWidth(off)).toBe(swatchHeight(off))
})

// with no link drawn, so the Marks group holds nothing
const NO_LINK = { marks: { ...MARKS, plainLink: false } }

test('a key of several groups heads each once, a key of one stays bare', () => {
  const both = legendSections(
    keyModel(DEPTHS, {
      spec: { ...NODES_BY_DEPTH, ...LINKS_BY_WALKS },
      ...NO_LINK,
    }),
  )
  expect(both.map(s => s.heading)).toEqual(['Node thickness', 'Link thickness'])
  const one = legendSections(keyModel(DEPTHS, NO_LINK))
  expect(one.map(s => s.heading)).toEqual([undefined])
})

test("nodes and links by walks are one thickness, under core's heading", () => {
  const sections = legendSections(
    keyModel(DEPTHS, {
      spec: {
        ...LINKS_BY_WALKS,
        nodes: {
          encoding: {
            strokeWidth: { field: 'depth', scale: { type: 'linear' } },
          },
        },
      },
      ...NO_LINK,
    }),
  )
  expect(sections.map(s => [s.testid, s.heading])).toEqual([
    ['graph-width-legend', undefined],
  ])
  expect(sections[0]!.group).toBe('Thickness')
})

test('every row of a key shares one pitch, roomy enough for its tallest', () => {
  const rows = rowsOf(keyModel(DEPTHS), 'graph-width-legend')!
  for (const row of rows) {
    expect(rowPitch(rows)).toBeGreaterThanOrEqual(swatchHeight(row.swatch!) + 2)
  }
  expect(rowPitch([{ key: 'a', label: 'a' }])).toBe(15)
})

test("a lifted lane's heads are keyed with a swatch of the lane and its head", () => {
  const lift = walkLift(DEPTHS, { walks: [{ name: 'w0' }] })
  for (const haloed of [false, true]) {
    const rows = rowsOf(
      keyModel(DEPTHS, {
        lift,
        marks: { ...MARKS, headsAlong: true, headsHaloed: haloed },
      }),
      'graph-walk-readout',
    )!
    const heads = rows.find(r => r.key === 'lane-heads')!
    expect(heads.swatch).toMatchObject({
      kind: 'heads',
      heads: expect.stringMatching(haloed ? /^M[^M]+ZM[^M]+Z$/ : /^M[^M]+Z$/),
    })
    expect(swatchHeight(heads.swatch!)).toBeGreaterThan(0)
    expect(rowPitch(rows)).toBeGreaterThanOrEqual(swatchHeight(heads.swatch!))
  }
})

test("a walk row key's hollow bar keeps its rim round its fill", () => {
  expect(
    walkRowSwatch({
      kind: 'bar',
      fill: 'rgb(250, 240, 214)',
      rim: 'rgb(217, 164, 65)',
    }),
  ).toEqual({
    kind: 'fill',
    stops: [{ offset: 0, color: 'rgb(250, 240, 214)' }],
    height: expect.any(Number),
    rim: 'rgb(217, 164, 65)',
  })
  expect(walkRowSwatch({ kind: 'bar', fill: '#3c4148' })).not.toHaveProperty(
    'rim',
  )
})

test("a walk row key's swatch for a stretch walked against the reference carries the rows' chevrons", () => {
  expect(
    walkRowSwatch({ kind: 'bar', fill: '#9e9e9e', chevrons: true }),
  ).toMatchObject({ kind: 'fill', chevrons: true })
  expect(walkRowSwatch({ kind: 'bar', fill: '#3c4148' })).not.toHaveProperty(
    'chevrons',
  )
})

function stripLegend(over: Record<string, unknown>) {
  return rowsOf(
    Object.assign(keyModel(DEPTHS), {
      referenceStripShown: true,
      referenceStripFaded: true,
      ...over,
    }),
    'graph-reference-strip-legend',
  )
}

test('a strip of several walks keys its grey in the colour of a row that breaks', () => {
  const walk = (reference: boolean) => ({
    name: reference ? 'ref' : 'alt',
    reference,
    encoding: { field: 'walk', scheme: 'blues' },
    colors: new Map(),
    nodeIds: new Set(),
  })
  const rows = stripLegend({
    walkLift: { walks: [walk(true), walk(false)] },
    walkLabel: (name: string) => name,
    graph: undefined,
    referenceStripBlocks: [
      { colors: ['red', 'blue'] },
      { colors: ['red', LIFT_BACKDROP_CSS] },
    ],
  })
  expect(rows?.map(r => r.label)).toEqual([
    'grey where a walk does not pass through',
  ])
  const swatch = rows?.[0]?.swatch
  expect(
    swatch?.kind === 'bands' ? swatch.bands[0]?.map(s => s.color) : undefined,
  ).toEqual([
    'blue',
    'blue',
    LIFT_BACKDROP_CSS,
    LIFT_BACKDROP_CSS,
    'blue',
    'blue',
  ])
})

test('a strip of one lifted walk names no haplotype, which a thread of several stands for', () => {
  const rows = stripLegend({
    walkLift: {
      walks: [
        {
          name: 'HG00097#1#chr',
          reference: false,
          encoding: { field: 'walk', scheme: 'blues' },
          colors: new Map(),
          nodeIds: new Set(),
        },
      ],
    },
    walkLabel: (name: string) => name,
    graph: undefined,
    referenceStripBlocks: [{ colors: ['red', LIFT_BACKDROP_CSS] }],
  })
  expect(rows?.map(r => r.label)).toEqual([
    'grey where the walk does not pass through',
  ])
})

// the strip in the ramp's colours repeated the Color group's "position on"
// rainbow as "reference"
test('a strip in the reference ramp keys no row of its own, its grey still keyed', () => {
  const rows = stripLegend({
    referenceRampDomain: { start: 0, end: 100 },
    referenceStripBlocks: [{ colors: ['red'] }],
  })
  expect(rows?.map(r => r.label)).toEqual(['reference outside the open bubble'])
  expect(
    stripLegend({
      referenceRampDomain: { start: 0, end: 100 },
      referenceStripFaded: false,
    }),
  ).toBeUndefined()
})

test('a strip with no walk lifted keys its grey as outside the open bubble', () => {
  const rows = stripLegend({
    referenceRampDomain: undefined,
    referenceStripBlocks: [{ colors: ['red'] }],
  })
  expect(rows?.map(r => r.label)).toEqual([
    'reference',
    'reference outside the open bubble',
  ])
})
