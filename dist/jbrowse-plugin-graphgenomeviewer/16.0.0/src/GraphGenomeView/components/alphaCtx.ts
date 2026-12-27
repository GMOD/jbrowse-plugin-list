import { colord } from '@jbrowse/core/util/colord'

import type { Ctx2D } from '@jbrowse/core/util/paintLayer'

// the style each call that paints reads
const PAINTS: Partial<Record<PropertyKey, 'fillStyle' | 'strokeStyle'>> = {
  fill: 'fillStyle',
  fillRect: 'fillStyle',
  fillText: 'fillStyle',
  stroke: 'strokeStyle',
  strokeRect: 'strokeStyle',
  strokeText: 'strokeStyle',
}

const faded = (css: string, alpha: number) => {
  const color = colord(css)
  return color.alpha(color.alpha() * alpha).toRgbString()
}

/**
 * The context an SVG export paints into, as the canvas the painters of the
 * screen take. JBrowse's vector canvas has no `globalAlpha`, and one set on it
 * is a field nothing reads, so a drawing that fades its marks exports them
 * solid. Here it is folded into the colour each call paints with. A raster
 * export's context is a real canvas and comes back as it is.
 */
export function canvasCtx(ctx: Ctx2D): CanvasRenderingContext2D {
  if ('globalAlpha' in ctx) {
    return ctx
  }
  let alpha = 1
  const held: number[] = []
  const vector = ctx as Ctx2D & Record<PropertyKey, unknown>
  const adapted = new Proxy(vector, {
    get(target, key) {
      if (key === 'globalAlpha') {
        return alpha
      }
      const value = target[key]
      if (typeof value !== 'function') {
        return value
      }
      const style = PAINTS[key]
      return (...args: unknown[]) => {
        if (key === 'save') {
          held.push(alpha)
        } else if (key === 'restore') {
          alpha = held.pop() ?? alpha
        }
        const css = style && target[style]
        if (style && alpha < 1 && typeof css === 'string') {
          target[style] = faded(css, alpha)
        }
        const result: unknown = Reflect.apply(value, target, args)
        if (style && css !== undefined) {
          target[style] = css
        }
        return result
      }
    },
    set(target, key, value) {
      if (key === 'globalAlpha') {
        alpha = value as number
      } else {
        target[key as string] = value
      }
      return true
    },
  })
  return adapted as unknown as CanvasRenderingContext2D
}
