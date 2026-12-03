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

/** A thickness as written: the channel, or a bare number, the host's
 * shorthand for its value. */
export type ThicknessInput = ThicknessChannel | number

/** A mark's constants: its color, whose `name` is the mark's entry in the
 * view's key as a scale's `names` are, and `size` scaling its geometry. */
export interface MarkEncoding {
  color?: { value: string; name?: string }
  size?: ThicknessChannel
}

/** A text mark's constants: the text it writes, its color, and `size`
 * scaling the text. */
export interface TextEncoding extends MarkEncoding {
  text: { value: string }
}

/** A distance line's constants: its color, and `strokeWidth` scaling it. */
export interface LineEncoding extends ConstantEncoding {
  strokeWidth?: ThicknessChannel
}

export interface MarkEncodingInput extends Omit<MarkEncoding, 'size'> {
  size?: ThicknessInput
}

export interface TextEncodingInput extends Omit<TextEncoding, 'size'> {
  size?: ThicknessInput
}

export interface LineEncodingInput extends Omit<LineEncoding, 'strokeWidth'> {
  strokeWidth?: ThicknessInput
}

export function thicknessChannel(thickness: ThicknessInput) {
  return typeof thickness === 'number' ? { value: thickness } : thickness
}

export function storedMarkEncoding<E extends { size?: ThicknessInput }>({
  size,
  ...rest
}: E) {
  return size === undefined ? rest : { ...rest, size: thicknessChannel(size) }
}

export function storedLineEncoding({
  strokeWidth,
  ...rest
}: LineEncodingInput): LineEncoding {
  return strokeWidth === undefined
    ? rest
    : { ...rest, strokeWidth: thicknessChannel(strokeWidth) }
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

// a host display's px reads thin up to here, where a multiple draws thick
const PX_LIKE_THICKNESS = 3

function thickNotice(where: string, channel: ThicknessChannel | undefined) {
  const value = channel?.value
  return value !== undefined && value > PX_LIKE_THICKNESS
    ? [
        `${where} is ${value}, a multiple of the default thickness, not px as a host display's is: it draws ${value} times as thick`,
      ]
    : []
}

/** A line for each mark `size` and distance `strokeWidth` above 3, which
 * reads as px on a host display and draws that many times as thick here. */
export function thicknessNotices(
  marks: readonly { encoding?: { size?: ThicknessChannel } }[] = [],
  distances: readonly { encoding?: LineEncoding }[] = [],
) {
  return [
    ...marks.flatMap((mark, i) =>
      thickNotice(`marks[${i}].encoding.size.value`, mark.encoding?.size),
    ),
    ...distances.flatMap((distance, i) =>
      thickNotice(
        `distances[${i}].encoding.strokeWidth.value`,
        distance.encoding?.strokeWidth,
      ),
    ),
  ]
}

export function encodedColor(
  encoding: { color?: { value?: string } } | undefined,
  fallback: string,
) {
  const value = encoding?.color?.value
  return isMarkColor(value) ? hexOf(value) : fallback
}

export function encodedThickness(channel: ThicknessChannel | undefined) {
  const value = channel?.value
  return isThickness(value) ? value : 1
}
