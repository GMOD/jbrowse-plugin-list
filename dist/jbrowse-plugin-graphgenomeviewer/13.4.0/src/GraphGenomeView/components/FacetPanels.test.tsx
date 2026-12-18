import { act, render } from '@testing-library/react'
import { observable, runInAction } from 'mobx'

import FacetPanels from './FacetPanels'
import { wrappedKeyLine } from './PaneSvg'

import type { GraphPaneModel } from '../model'

const renderers = vi.hoisted(() => [] as { resize: ReturnType<typeof vi.fn> }[])
const uploads = vi.hoisted(() => ({ count: 0 }))
const walkRow = vi.hoisted(() => ({
  key: 'walk',
  label: 'HG01960#1',
  swatch: { kind: 'line', color: '#000' },
  under: 'JBHIHM010000036.1:101,012,517-101,203,930 (191 kb)',
}))
const keyLine = vi.hoisted(() => ({
  rows: [] as { key: string; label: string }[],
}))

vi.mock('@jbrowse/bandage-core/renderer/Canvas2DRenderer', () => ({
  Canvas2DRenderer: class {
    resize = vi.fn()
    uploadGeometry() {
      uploads.count += 1
    }
    dispose() {}
    constructor() {
      renderers.push(this)
    }
  },
}))
vi.mock('../legendSections', async importOriginal => ({
  ...(await importOriginal()),
  walkKeyRow: () => walkRow,
  facetKeyRows: () => keyLine.rows,
}))

vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
)

// a faceted key line of force_kiv2_facet's kind, longer than one row at that
// figure's width
const KIV2_FACET_KEY = [
  ['lift-faded', 'other haplotypes'],
  ['lift-off', "off GRCh38 chr6's path"],
  ['deletion', 'skips part of GRCh38 chr6'],
  ['site-pale', 'not every haplotype this long'],
  ['site-tick', 'tick: a length, within 334 bp'],
  ['exon', 'exon, from NCBI RefSeq genes (hg38)'],
  [
    'absent',
    'of 9 haplotypes, 2 have no step on GRCh38 chr6 here and 3 have no walk here',
  ],
].map(([key, label]) => ({ key: key!, label: label! }))
const KIV2_FACET_WIDTH = 1396

test('a facet grid resize keeps the renderers and the uploaded geometry', () => {
  const built = { batch: {} }
  const model = observable({
    facetPanels: [{ walks: [{ name: 'HG002#1' }] }],
    facetGrid: { columns: 1, width: 300, height: 200, total: 220 },
    facetPlacement: { cells: [0] },
    paneWidth: 800,
    canvasHeight: 400,
    hostPlacesX: false,
    facetDrawings: [built],
    graphKey: [],
    applySelection: () => {},
    paint: () => {},
    paintHover: () => {},
    walkLabel: (name: string) => name,
    hoveredOn: () => undefined,
    setFacetKeyHeight: () => {},
  })
  render(
    <FacetPanels
      model={model as unknown as GraphPaneModel}
      handlers={{} as never}
      canvasStyle={{}}
    />,
  )
  expect(renderers).toHaveLength(2)
  expect(uploads.count).toBe(1)

  act(() => {
    runInAction(() => {
      model.facetGrid = { columns: 1, width: 360, height: 240, total: 260 }
    })
  })
  expect(renderers).toHaveLength(2)
  expect(uploads.count).toBe(1)
  for (const r of renderers) {
    expect(r.resize).toHaveBeenLastCalledWith(360, 240)
  }
})

test("the key line wraps at the pane's width rather than squeezing an entry, and is measured for the pane's height", () => {
  keyLine.rows = KIV2_FACET_KEY
  const measured: number[] = []
  const model = observable({
    facetPanels: [{ walks: [{ name: 'HG002#1' }] }],
    facetGrid: { columns: 1, width: 300, height: 200, total: 220 },
    facetPlacement: { cells: [0] },
    paneWidth: KIV2_FACET_WIDTH,
    canvasHeight: 400,
    hostPlacesX: false,
    facetDrawings: [{ batch: {} }],
    graphKey: [],
    applySelection: () => {},
    paint: () => {},
    paintHover: () => {},
    walkLabel: (name: string) => name,
    hoveredOn: () => undefined,
    setFacetKeyHeight: (height: number) => {
      measured.push(height)
    },
  })
  const { getByTestId } = render(
    <FacetPanels
      model={model as unknown as GraphPaneModel}
      handlers={{} as never}
      canvasStyle={{}}
    />,
  )
  const key = getByTestId('graph-facet-key')
  expect(key.style.flexWrap).toBe('wrap')
  expect(key.style.height).toBe('')
  expect([key.style.alignSelf, key.style.alignContent]).toEqual([
    'start',
    'flex-start',
  ])
  const entries = [...key.children]
  expect(entries.map(entry => entry.textContent)).toEqual(
    KIV2_FACET_KEY.map(row => row.label),
  )
  for (const entry of entries) {
    expect((entry as HTMLElement).style.flexShrink).toBe('0')
  }
  expect(measured).toHaveLength(1)
  keyLine.rows = []
})

test("a panel's title keeps its walk's range on one line, as its box holds two lines and the length ends the second", () => {
  const model = observable({
    facetPanels: [{ walks: [{ name: 'HG01960#1' }] }],
    facetGrid: { columns: 1, width: 690, height: 200, total: 220 },
    facetPlacement: { cells: [0] },
    paneWidth: KIV2_FACET_WIDTH,
    canvasHeight: 400,
    facetDrawings: [{ batch: {} }],
    applySelection: () => {},
    paint: () => {},
    paintHover: () => {},
    walkLabel: (name: string) => name,
    hoveredOn: () => undefined,
    setFacetKeyHeight: () => {},
  })
  const { getByText } = render(
    <FacetPanels
      model={model as unknown as GraphPaneModel}
      handlers={{} as never}
      canvasStyle={{}}
    />,
  )
  const range = getByText(/191 kb/)
  expect(range.textContent).toBe(walkRow.under)
  expect(range.querySelector('wbr')).toBeNull()
  expect(range.style.whiteSpace).toBe('nowrap')
  expect(range.style.maxWidth).toBe('')
})

test("the exported key line places every entry whole inside the pane's width, wrapping to a new line", () => {
  const rows = KIV2_FACET_KEY.map(row => ({
    key: row.key,
    width: 23 + row.label.length * 6.2,
    height: 16,
    draw: () => null,
  }))
  const placed = wrappedKeyLine(rows, KIV2_FACET_WIDTH)
  expect(placed.map(p => p.row.key)).toEqual(rows.map(row => row.key))
  for (const { row, x } of placed) {
    expect(x + row.width).toBeLessThanOrEqual(KIV2_FACET_WIDTH - 6)
  }
  expect(placed.at(-1)!.line).toBeGreaterThan(0)
})
