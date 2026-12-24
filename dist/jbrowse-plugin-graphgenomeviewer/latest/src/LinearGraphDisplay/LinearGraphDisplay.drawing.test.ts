import { depthSqrtScale } from '@jbrowse/bandage-core/grammar/channels'
import { CURVE_PIECES } from '@jbrowse/bandage-core/layout/smoothPositions'
import { getConf, setConf } from '@jbrowse/core/configuration'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { HOLD_TIMES, hostWindow, snappedCut } from '../GraphGenomeView/host'
import { foldOf } from '../graphSpec/hostSpec'
import {
  SETTLE_MS,
  forceGraph,
  shownWalkIndexed,
  wait,
} from './displayTestSupport'

import type { SubgraphRegion } from '../GetSubgraph'
import type { LinearGraphDisplayModel } from './model'
import type { MenuItem } from '@jbrowse/core/ui'

const spans = (cuts: { region: SubgraphRegion }[]) =>
  cuts.map(({ region }) => [region.start, region.end])

const spanOf = (region: SubgraphRegion) => [region.start, region.end]

function ladder(pane: LinearGraphDisplayModel) {
  const seen = hostWindow(pane.host!)!
  return {
    wide: spanOf(snappedCut(seen, HOLD_TIMES)),
    snapped: spanOf(snappedCut(seen)),
  }
}

function drawingMenu(display: LinearGraphDisplayModel) {
  const row = display
    .trackMenuItems()
    .find(
      (item): item is Extract<MenuItem, { subMenu: unknown }> =>
        'subMenu' in item && String(item.label).startsWith('Drawing'),
    )
  const rows = Array.isArray(row?.subMenu) ? row.subMenu : []
  return {
    label: row?.label,
    rows: rows.flatMap(item =>
      'onClick' in item
        ? [
            {
              label: String(item.label),
              checked: 'checked' in item && item.checked,
              pick: () => {
                item.onClick()
              },
            },
          ]
        : [],
    ),
  }
}

test('a Bandage drawing folds no walks to threads, cuts only the snapped stretch around the view, and draws every node 12 px', async () => {
  const threads = await forceGraph({ paths: true })
  const bandage = await forceGraph({
    paths: true,
    display: { transform: [] },
  })
  expect(threads.pane.graph!.threadFold).toBeDefined()
  expect(bandage.pane.graph!.threadFold).toBeUndefined()
  expect(spans(threads.cuts)).toEqual([ladder(threads.pane).wide])
  expect(spans(bandage.cuts)).toEqual([ladder(bandage.pane).snapped])
  expect([
    bandage.pane.chosenNodeWidth,
    bandage.pane.contigThickness,
    bandage.pane.chosenLinkWidth,
  ]).toEqual(['uniform', 12, 'uniform'])
  expect([threads.pane.chosenNodeWidth, threads.pane.contigThickness]).toEqual([
    'walks',
    14,
  ])
})

test('haplotype threads are drawn as curves through every point the force layout placed, and a Bandage graph as the layout placed it', async () => {
  const threads = await forceGraph({ paths: true })
  const bandage = await forceGraph({
    paths: true,
    display: { transform: [] },
  })
  const laid = (pane: LinearGraphDisplayModel) =>
    Object.values(pane.nodePositions!).filter(line => line.length > 1)
  expect(laid(threads.pane).length).toBeGreaterThan(0)
  for (const line of laid(threads.pane)) {
    expect((line.length - 1) % CURVE_PIECES).toBe(0)
  }
  expect(
    laid(bandage.pane).some(line => (line.length - 1) % CURVE_PIECES !== 0),
  ).toBe(true)
})

test('picking the Bandage drawing cuts the window once, at the snapped stretch and unfolded, and picking threads again draws the wide folded cut kept from before, fetching nothing', async () => {
  const { pane, cuts } = await forceGraph({ paths: true })
  const { wide, snapped } = ladder(pane)
  pane.setDrawing('bandage')
  await wait(SETTLE_MS)
  expect(spans(cuts)).toEqual([wide, snapped])
  expect(pane.graph!.threadFold).toBeUndefined()
  pane.setDrawing('threads')
  await wait(SETTLE_MS)
  expect(spans(cuts)).toEqual([wide, snapped])
  expect(spanOf(pane.cutRegion!)).toEqual(wide)
  expect(pane.graph!.threadFold).toBeDefined()
})

test('a drawing written to the config by the config editor or a reset cuts as the menu does', async () => {
  const { pane, cuts } = await forceGraph({ paths: true })
  const { wide, snapped } = ladder(pane)
  setConf(pane, 'transform', [])
  await wait(SETTLE_MS)
  expect(spans(cuts)).toEqual([wide, snapped])
  expect(pane.graph!.threadFold).toBeUndefined()
})

test('threads keep their thickness zoomed in past the fold, where the graph with walks is drawn unfolded', async () => {
  const { pane } = await forceGraph({ paths: true, windowBp: 2_000 })
  expect(pane.graph!.threadFold).toBeUndefined()
  expect([pane.chosenNodeWidth, pane.contigThickness]).toEqual(['walks', 14])
})

test("a node width picked on threads stating none keeps the threads' 14 px", async () => {
  const { pane } = await forceGraph({ paths: true })
  expect(pane.contigThickness).toBe(14)
  pane.setNodeWidth('walks')
  expect(pane.hostSpec.nodes?.encoding?.strokeWidth?.scale?.range?.at(-1)).toBe(
    14,
  )
  expect(pane.contigThickness).toBe(14)
  pane.setNodeWidth('uniform')
  expect(pane.hostSpec.nodes?.encoding?.strokeWidth).toEqual({ value: 14 })
})

test("a node or link width picked writes the track's stated thickness, not the drawing's own default", async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: { transform: [] },
  })
  pane.setNodeWidth('depth')
  expect(pane.hostSpec.nodes?.encoding?.strokeWidth).toMatchObject({
    field: 'depth',
    scale: { type: 'sqrt' },
  })
  pane.setLinkWidth('walks')
  expect(pane.hostSpec.links?.encoding?.strokeWidth).toMatchObject({
    field: 'depth',
    scale: { type: 'linear' },
  })
})

test("a size the track states wins over Bandage's 12 px", async () => {
  const { pane } = await forceGraph({
    paths: true,
    display: {
      transform: [],
      nodes: {
        encoding: {
          strokeWidth: { field: 'depth', scale: depthSqrtScale(1, 4) },
        },
      },
    },
  })
  expect([pane.chosenNodeWidth, pane.contigThickness]).toEqual(['depth', 4])
})

test("a layout's own transform is left unset, so a layout switched to and back states none", async () => {
  const { pane } = await forceGraph({ paths: true })
  await pane.switchLayout('tubemap')
  expect(foldOf(pane.statedSpec)).toBeDefined()
  expect(pane.statedSpec.transform?.map(step => step.type)).toEqual([
    'fold',
    'merge',
  ])
  await pane.switchLayout('force')
  expect(getConf(pane, 'transform')).toBeUndefined()
  // a tube map with its fold and no merge is not a tube map's own
  await pane.switchLayout('tubemap')
  pane.writeSpec(['transform'], [{ type: 'fold', threshold: 'auto' }])
  expect(pane.statedSpec.transform).toEqual([
    { type: 'fold', threshold: 'auto' },
  ])
})

test('the drawing is saved in the track config, so a saved session reopens on it', async () => {
  const { pane } = await forceGraph({ paths: true })
  // unset, which is haplotype threads
  expect(getConf(pane, 'transform')).toBeUndefined()
  expect(pane.chosenDrawing).toBe('threads')
  pane.setDrawing('bandage')
  expect(getConf(pane, 'transform')).toEqual([])
  expect(getSnapshot(pane.configuration)).toMatchObject({ transform: [] })
})

test("a walk file's menu names the drawing in plain words, checks the one drawn, and greys the settings only haplotype threads use under Bandage's", async () => {
  const { display } = await shownWalkIndexed()
  const menu = drawingMenu(display)
  expect(menu.label).toBe('Drawing: Haplotype threads')
  expect(menu.rows.map(row => [row.label, row.checked])).toEqual([
    [
      'Haplotype threads: small differences folded into the reference, one line per route',
      true,
    ],
    [
      'Bandage graph: the variation graph itself, laid out as Bandage does',
      false,
    ],
  ])
  const sitesDisabled = () =>
    display
      .trackMenuItems()
      .filter(item => 'label' in item && item.label === 'Sites')
      .map(item => 'disabled' in item && item.disabled)
  expect(sitesDisabled()).toEqual([false])
  menu.rows[1]!.pick()
  expect(drawingMenu(display).label).toBe('Drawing: Bandage graph')
  expect(sitesDisabled()).toEqual([true])
})
