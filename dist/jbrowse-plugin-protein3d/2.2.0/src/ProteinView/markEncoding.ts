import { isCssColor } from '@jbrowse/core/util/colorBits'

import { hexOf } from './color/paint'

/**
 * The encoding of a layer drawn in one color: a mark or a distance line. The
 * shape is the mark display's (`encoding: { color: { value: '#2e9e6b' } }`),
 * so a constant reads the same here as on a genome track.
 */
export interface ConstantEncoding {
  color?: { value: string }
}

/**
 * A unitless multiple of a layer's default thickness, where the host's `size`
 * and `strokeWidth` are px: 0.5 draws the layer half as thick.
 */
export interface ThicknessChannel {
  value: number
}

/** A mark's constants: its color, and `size` scaling its geometry. */
export interface MarkEncoding extends ConstantEncoding {
  size?: ThicknessChannel
}

/** A distance line's constants: its color, and `strokeWidth` scaling it. */
export interface LineEncoding extends ConstantEncoding {
  strokeWidth?: ThicknessChannel
}

export function isMarkColor(value: unknown): value is string {
  return typeof value === 'string' && isCssColor(value)
}

export const MAX_THICKNESS = 10

export function isThickness(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value > 0 &&
    value <= MAX_THICKNESS
  )
}

export function encodedColor(
  encoding: ConstantEncoding | undefined,
  fallback: string,
) {
  const value = encoding?.color?.value
  return isMarkColor(value) ? hexOf(value) : fallback
}

export function encodedThickness(channel: ThicknessChannel | undefined) {
  const value = channel?.value
  return isThickness(value) ? value : 1
}
