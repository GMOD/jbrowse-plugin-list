import { forceGraph, wait } from './displayTestSupport'

const noticesOf = async (display: Record<string, unknown>, paths = false) => {
  const { pane } = await forceGraph({ display, paths })
  await wait(0)
  expect(pane.drawnGraph).toBeDefined()
  return pane.notices
}

const nodes = (channel: string, stated: object) => ({
  nodes: { encoding: { [channel]: stated } },
})

test.each<[string, Record<string, unknown>, string]>([
  [
    'a scale beside a value',
    nodes('strokeWidth', { value: 12, scale: { type: 'log' } }),
    'nodes.encoding.strokeWidth.scale maps a field',
  ],
  [
    'an ordinal key on a ramp',
    nodes('color', { field: 'position', scale: { unknown: '#cccccc' } }),
    'nodes.encoding.color.scale.unknown paints a value outside an ordinal scale',
  ],
  [
    'a threshold scale with no cuts',
    nodes('color', { field: 'depth', scale: { type: 'threshold' } }),
    'nodes.encoding.color.scale is a threshold scale and states no domain',
  ],
  [
    'an order of panels with no panels',
    { facet: { sort: ['HG002#1'] } },
    'facet.sort arranges panels',
  ],
])(
  'a track names a config key that changes nothing: %s',
  async (_, display, says) => {
    expect(await noticesOf(display)).toEqual([expect.stringContaining(says)])
  },
)

test.each<[string, Record<string, unknown>]>([
  ['layout.along', { layout: { along: 'HG002#1#chr1' } }],
  ['data.frequencies', { data: { frequencies: { s1: 0.5 } } }],
  ['axis.show', { axis: { show: true } }],
  ['legend.compact', { legend: { compact: true } }],
])(
  'a track names %s, which it keeps for the tools that share its spec',
  async (path, display) => {
    expect(await noticesOf(display)).toEqual([
      `${path} is not drawn by the graph track`,
    ])
  },
)

test.each<[string, Record<string, unknown>]>([
  ['nothing stated', {}],
  [
    'a scale bar and a compact key left off',
    {
      axis: { show: false },
      legend: { compact: false },
    },
  ],
  ['a key of a layout not picked', { tubes: { stat: 'route' } }],
  ['a key of a part switched off', { rows: { sort: 'shared' } }],
  ['a walk this window lacks', { walks: [{ name: 'HG002#1#chr1' }] }],
  ['haplotypes this window lacks', { data: { haplotypes: ['HG002#1'] } }],
])(
  'a track says nothing of what a menu or the next window reads: %s',
  async (_, display) => {
    expect(await noticesOf(display)).toEqual([])
    expect(await noticesOf(display, true)).toEqual([])
  },
)

test("panels taken from walks to samples in the menu leave no notice of the columns they keep, and a colour picked in the menu replaces the config's idle one", async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: {
      ...nodes('color', { value: '#1f77b4', scale: { scheme: 'depth' } }),
      facet: { field: 'walk', columns: 2 },
    },
  })
  await wait(0)
  expect(pane.notices).toEqual([
    expect.stringContaining('nodes.encoding.color.scale maps a field'),
  ])
  pane.setNodeColor('depth')
  pane.setFacet('sample')
  expect(pane.hostSpec.facet).toEqual({ field: 'sample', columns: 2 })
  expect(pane.notices).toEqual([])
})
