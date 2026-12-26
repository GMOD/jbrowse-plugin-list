import { colord } from '@jbrowse/core/util/colord'

export function normalizedRgbOf(css: string): [number, number, number] {
  const { r, g, b } = colord(css).toRgb()
  return [r / 255, g / 255, b / 255]
}
