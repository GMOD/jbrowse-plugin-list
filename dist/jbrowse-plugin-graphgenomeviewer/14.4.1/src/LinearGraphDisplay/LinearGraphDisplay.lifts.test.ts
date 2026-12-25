import { getEnv } from '@jbrowse/core/util'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { trackAdapterSnapshot, trackAdapterSource } from '../graphTrackConfig'
import {
  REF,
  SETTLE_MS,
  createEnvironment,
  forceGraph,
  shownGraph,
  wait,
} from './displayTestSupport'

import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'
import type { AnyTrackConfig } from '@jbrowse/core/configuration'

// HG2 walks what HG1 does, so a fold makes the two one thread
test.each(['walk', 'sample'] as const)(
  'two haplotypes of one thread split by %s each take a panel',
  async field => {
    const { display } = await shownGraph({ paths: 'twins' })
    display.liftWalks(['HG1', 'HG2'])
    display.setFacet(field)
    expect(display.graph?.threadFold).toBeDefined()
    expect(display.facetPanels).toHaveLength(2)
    expect(display.facetPlacement).toMatchObject({ count: 2, cells: [0, 1] })
    display.writeSpec(['facet'], { field, sort: ['HG2'] })
    expect(display.facetPlacement).toMatchObject({ cells: [1, 0] })
  },
)

test('a lifted walk ramps over the span its spec states, until a bubble is opened', async () => {
  const stated = { domainMin: 1_010_000, domainMax: 1_020_000 }
  const { pane } = await forceGraph({
    paths: true,
    display: {
      walks: [
        {
          name: 'HG1',
          encoding: {
            color: {
              field: 'position',
              scale: { scheme: 'rainbow', ...stated },
            },
          },
        },
      ],
    },
  })
  const drawn = () => pane.resolvedSpec?.walks?.[0]?.encoding?.color?.scale
  expect(pane.specProblems).toEqual([])
  expect(drawn()).toMatchObject(stated)
  const names = pane.graph!.nodes.slice(0, 2).map(node => node.name)
  pane.toggleBubble({
    refName: REF,
    start: 1_012_000,
    end: 1_013_000,
    segments: names.join(','),
  } as MinigraphBubble)
  expect(drawn()).toMatchObject({ domainMin: 1_012_000, domainMax: 1_013_000 })
})

test('under extent view, neither a halo nor a highlight marks a node the drawing leaves out', async () => {
  const { pane } = await forceGraph({
    loopAtStart: true,
    paths: 'unfoldable',
    display: { extent: 'view', bubbles: { show: true } },
  })
  const { outsideView } = pane
  expect(outsideView.size).toBeGreaterThan(0)
  expect([...outsideView].filter(id => !pane.notDrawn.has(id))).toEqual([])
  expect(
    pane.bubbles.some(bubble =>
      bubble.segments.split(',').some(name => outsideView.has(`${name}+`)),
    ),
  ).toBe(true)
  expect(
    pane.bubbleHalos.filter(halo =>
      halo.nodeIds.every(id => outsideView.has(id)),
    ),
  ).toEqual([])
})

test('x put along another walk leaves the linear view, whose bp it is not, to place nothing', async () => {
  const { pane } = await shownGraph({ paths: 'repathable' })
  expect(pane.activeReferencePath).toBe(REF)
  expect(pane.hostPlacesX).toBe(true)
  pane.setReferencePath('HG1')
  await wait(SETTLE_MS)
  expect(pane.activeReferencePath).toBe('HG1')
  expect(pane.hostPlacesX).toBe(false)
  expect(pane.drawsLoadedReference).toBe(false)
  const xs = Object.values(pane.nodePositions!).flatMap(line =>
    line.map(p => pane.toScreen(p).x),
  )
  expect(xs.length).toBeGreaterThan(0)
  expect(xs.filter(x => x < 0 || x > pane.paneWidth)).toEqual([])
})

test("an edit of the track's adapter cuts the graph again from the files it names", async () => {
  const { session, cuts, rpcCall } = await forceGraph()
  expect(cuts).toHaveLength(1)
  const [track] = session.tracks as unknown as {
    setSubschema: (slot: string, value: object) => void
  }[]
  track!.setSubschema('adapter', { type: 'GfaTabixAdapter', uri: 'other' })
  await wait(SETTLE_MS)
  expect(cuts).toHaveLength(2)
  const [, , last] = rpcCall.mock.calls
    .filter(([, method]) => method === 'GetSubgraph')
    .at(-1)!
  expect(JSON.stringify(last)).toContain('other')
})

test('an adapter edited to have no coarse tier, on a view only that tier draws, sends no cut past the cap', async () => {
  const { pane, session, cuts } = await forceGraph({
    windowStart: 0,
    windowBp: 9_000_000,
  })
  expect(cuts.at(-1)!.tier).toBe('coarse')
  const before = cuts.length
  const [track] = session.tracks as unknown as {
    setSubschema: (slot: string, value: object) => void
  }[]
  track!.setSubschema('adapter', { type: 'GfaTabixAdapter', uri: 'other' })
  await wait(SETTLE_MS)
  expect(cuts.slice(before)).toEqual([])
  expect(pane.regionTooLarge).toBe(true)
})

test("a track's adapter reads the same from config.json's entry as from the live node, and an edit of it otherwise", () => {
  const { pluginManager } = getEnv(createEnvironment().session)
  const entry = (adapter: object) =>
    ({
      type: 'GraphTrack',
      trackId: 'written',
      name: 'written',
      assemblyNames: ['hg38'],
      adapter,
    }) as unknown as AnyTrackConfig
  const uri = 'https://example.com/graph'
  const written = entry({ type: 'GfaTabixAdapter', uri })
  const node = pluginManager
    .pluggableConfigSchemaType('track')
    .create(structuredClone(written), { pluginManager })
  const source = (track: AnyTrackConfig) =>
    JSON.stringify(trackAdapterSource(track, pluginManager))
  expect(trackAdapterSnapshot(written)).toHaveProperty('uri')
  expect(source(written)).toBe(source(node))
  expect(source(getSnapshot(node))).toBe(source(node))
  expect(
    source(entry({ type: 'GfaTabixAdapter', uri: 'https://example.com/b' })),
  ).not.toBe(source(node))
})
