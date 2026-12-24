import { SvgCanvas } from '@jbrowse/core/util/SvgCanvas'

import { canvasCtx } from './alphaCtx'

const drawn = (paint: (ctx: CanvasRenderingContext2D) => void) => {
  const svg = new SvgCanvas()
  paint(canvasCtx(svg))
  return svg.getSerializedSvg()
}

test('globalAlpha fades what a vector export draws while it is set, over any opacity of the colour', () => {
  const markup = drawn(ctx => {
    ctx.globalAlpha = 0.5
    ctx.fillStyle = '#ff0000'
    ctx.fillRect(0, 0, 1, 1)
    ctx.fillStyle = 'rgba(0,0,255,0.5)'
    ctx.fillRect(1, 0, 1, 1)
    ctx.strokeStyle = 'black'
    ctx.beginPath()
    ctx.moveTo(0, 0)
    ctx.lineTo(5, 5)
    ctx.stroke()
    ctx.globalAlpha = 1
    ctx.fillStyle = '#00ff00'
    ctx.fillRect(2, 0, 1, 1)
  })
  const opacities = [...markup.matchAll(/(?:fill|stroke)-opacity="([^"]+)"/g)]
  expect(opacities.map(m => Number(m[1]).toFixed(2))).toEqual([
    '0.50',
    '0.25',
    '0.50',
  ])
  expect(markup).toContain('#00ff00')
})

test('globalAlpha and the colours set are kept as a canvas keeps them', () => {
  const svg = new SvgCanvas()
  const ctx = canvasCtx(svg)
  ctx.fillStyle = '#ff0000'
  ctx.save()
  ctx.globalAlpha = 0.3
  ctx.fillRect(0, 0, 1, 1)
  expect(ctx.fillStyle).toBe('#ff0000')
  expect(ctx.globalAlpha).toBe(0.3)
  ctx.restore()
  expect(ctx.globalAlpha).toBe(1)
})

test("a raster export's canvas is painted as it is", () => {
  const canvas = { globalAlpha: 1 } as unknown as CanvasRenderingContext2D
  expect(canvasCtx(canvas)).toBe(canvas)
})
