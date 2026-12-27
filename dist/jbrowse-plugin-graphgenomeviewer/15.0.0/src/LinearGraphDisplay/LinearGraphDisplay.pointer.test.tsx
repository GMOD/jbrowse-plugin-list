import { act, fireEvent, render, screen } from '@testing-library/react'

import GraphCanvas from '../GraphGenomeView/components/GraphCanvas'
import { shownGraph, wait } from './displayTestSupport'

beforeEach(() => {
  // jsdom draws no text to measure and has no pointer events
  const fields: Record<PropertyKey, unknown> = {}
  const ctx = new Proxy(fields, {
    get: (held, key) =>
      key in held
        ? held[key]
        : key === 'measureText'
          ? (text: string) => ({ width: 6 * text.length })
          : () => {},
  })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ctx as never,
  )
  vi.stubGlobal(
    'PointerEvent',
    class extends MouseEvent {
      pointerId = 1
      pointerType = 'mouse'
    },
  )
})

async function mounted() {
  // the gene lane's filter being stated is what adds a gene track
  const env = await shownGraph({ geneLaneFilter: [] })
  const handle = { canvasRef: () => {}, canvas: null }
  const ui = render(<GraphCanvas model={env.pane} handle={handle} />)
  await act(() => wait(300))
  return { ...env, ui, canvas: screen.getByTestId('graph-genome-canvas') }
}

test("a gene name's tooltip goes once the drawing moves from under a still pointer", async () => {
  const { pane, view, canvas } = await mounted()
  const [chip] = pane.overlayLabels.genes
  await act(async () => {
    fireEvent.pointerMove(canvas, { clientX: chip!.x, clientY: chip!.y - 3 })
    await wait(60)
  })
  expect(screen.getByTestId('graph-chip-tooltip').textContent).toContain(
    chip!.item.name,
  )
  await act(async () => {
    view.horizontalScroll(400)
    await wait(300)
  })
  expect(screen.queryByTestId('graph-chip-tooltip')).toBeNull()
})

test('a pane taken down under the pointer no longer holds it, so the linear view lights the graph again', async () => {
  const { pane, ui, canvas } = await mounted()
  act(() => {
    fireEvent.mouseEnter(canvas.parentElement!)
  })
  expect(pane.pointerInPane).toBe(true)
  ui.unmount()
  expect(pane.pointerInPane).toBe(false)
})
