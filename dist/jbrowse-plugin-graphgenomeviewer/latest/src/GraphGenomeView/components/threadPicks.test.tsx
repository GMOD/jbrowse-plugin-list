import { fireEvent, render, screen } from '@testing-library/react'

import FacetPanels from './FacetPanels'
import HighlightColorDialog from './HighlightColorDialog'

import type { GraphPaneModel } from '../model'

vi.mock('@jbrowse/bandage-core/renderer/Canvas2DRenderer', () => ({
  Canvas2DRenderer: class {
    resize() {}
    uploadGeometry() {}
    dispose() {}
  },
}))
vi.mock('../legendSections', async importOriginal => ({
  ...(await importOriginal()),
  walkKeyRow: () => ({ key: 'walk', label: 'B', swatch: { kind: 'none' } }),
  facetKeyRows: () => [],
}))
vi.stubGlobal(
  'ResizeObserver',
  class {
    observe() {}
    disconnect() {}
  },
)

// a thread named for its first haplotype, which holds the two picked
const thread = {
  name: 'A#1#ctg',
  picked: ['B#1#ctg', 'C#1#ctg'],
  encoding: { scheme: 'blue' },
}

test("a panel's title lifts the walks picked, not the haplotype its thread is named for", () => {
  const liftWalks = vi.fn()
  render(
    <FacetPanels
      model={
        {
          facetPanels: [{ walks: [thread] }],
          facetGrid: { columns: 1, width: 300, height: 200, total: 220 },
          facetPlacement: { cells: [0] },
          paneWidth: 800,
          canvasHeight: 400,
          facetDrawings: [undefined],
          graphKey: [],
          paintHover: () => {},
          walkLabel: (name: string) => name,
          hoveredOn: () => undefined,
          setFacetKeyHeight: () => {},
          setFacet: () => {},
          liftWalks,
        } as unknown as GraphPaneModel
      }
      handlers={{} as never}
      canvasStyle={{}}
    />,
  )
  fireEvent.click(screen.getByTestId('graph-facet-title'))
  expect(liftWalks).toHaveBeenCalledWith(['B#1#ctg', 'C#1#ctg'])
})

test('the colour dialog names and colours the walks picked', async () => {
  const setWalkColor = vi.fn()
  render(
    <HighlightColorDialog
      model={
        {
          drawnWalks: [thread],
          walkLabel: (name: string) => name.split('#')[0]!,
          setWalkColor,
        } as unknown as GraphPaneModel
      }
      onClose={() => {}}
    />,
  )
  expect(screen.getByText('B, C')).toBeTruthy()
  const palette = screen.getByLabelText('Palette for B, C')
  fireEvent.mouseDown(palette)
  fireEvent.click(await screen.findByRole('option', { name: /forest/i }))
  expect(setWalkColor.mock.calls).toEqual([
    ['B#1#ctg', { scheme: 'green' }],
    ['C#1#ctg', { scheme: 'green' }],
  ])
})
