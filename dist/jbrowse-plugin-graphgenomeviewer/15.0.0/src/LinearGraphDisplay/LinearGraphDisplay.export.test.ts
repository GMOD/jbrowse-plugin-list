import { renderToStaticMarkup } from 'react-dom/server'

import { drawnLegendSections } from '../GraphGenomeView/legendSections'
import {
  SETTLE_MS,
  createEnvironment,
  fakeRenderer,
  shownGraph,
  wait,
} from './displayTestSupport'

import type { LinearGraphDisplayModel } from './model'

const exported = async (pane: LinearGraphDisplayModel) =>
  renderToStaticMarkup((await pane.renderSvg()) as React.ReactElement)

test('an SVG export draws the key only while the pane does', async () => {
  const { pane } = await shownGraph()
  const rows = drawnLegendSections(pane).flatMap(section => section.rows)
  const key = rows.length
  expect(key).toBeGreaterThan(0)
  const texts = async () => (await exported(pane)).match(/<text/g)?.length ?? 0
  const shown = await texts()
  pane.setShown(['legend'], false)
  expect(pane.legendShown).toBe(false)
  expect(await texts()).toBeLessThanOrEqual(shown - key)
})

test("a tube map's boxes keep their faint outlines in a vector export", async () => {
  const { pane } = await shownGraph({ paths: true })
  await pane.switchLayout('tubemap')
  await wait(SETTLE_MS)
  // far enough out that core fades the outlines of the narrow boxes
  pane.zoom(0.1, 300, 100)
  expect(await exported(pane)).toMatch(
    /stroke="rgb\(0,0,0\)" stroke-opacity="0\.\d+" stroke-width="2"/,
  )
})

test("a pinned leader is exported with its name, and the pointer's is not", async () => {
  const windowStart = 1_015_000
  const [bubble] = (await shownGraph({ windowStart, windowBp: 9000 })).pane
    .bubbles
  const { view } = createEnvironment()
  view.zoomTo(9)
  view.scrollTo(windowStart / 9)
  view.showTrack(
    'graph',
    {},
    {
      type: 'LinearGraphDisplay',
      layout: { mode: 'anchored' },
      pinnedLeaders: [
        {
          refName: 'chr1',
          start: bubble!.start,
          end: bubble!.end,
          label: 'pinned here',
        },
      ],
    },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  const markup = await exported(pane)
  expect(markup).toContain('pinned here')
  // the pointer's leader is the dashed one
  pane.setHoveredBubble(pane.bubbles.at(-1)!)
  expect(pane.leaderBubble).toBeDefined()
  expect(await exported(pane)).not.toContain('stroke-dasharray="5 3"')
})
