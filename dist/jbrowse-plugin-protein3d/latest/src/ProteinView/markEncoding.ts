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

/** A site text mark's constants: the text it writes, its color, and `size`
 * scaling the text. */
export interface TextEncoding extends MarkEncoding {
  text: { value: string }
}

/** The text a mark with a filter writes on each residue it passes: a
 * constant, `{ value }`, or `{ field }`, the value a field of the residue
 * table or a lookup column gives the residue, as the color channel reads a
 * constant or a field. */
export type TextChannel = { value: string } | { field: string }

/** A filter text mark's encoding: a site text mark's, its text read per
 * residue. */
export interface FilterTextEncoding extends MarkEncoding {
  text: TextChannel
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

export interface FilterTextEncodingInput extends Omit<
  FilterTextEncoding,
  'size'
> {
  size?: ThicknessInput
}

export interface LineEncodingInput extends Omit<LineEncoding, 'strokeWidth'> {
  strokeWidth?: ThicknessInput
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

/**
 * The text a residue's value writes: a string as it is, a whole number whole,
 * and any other number to two significant digits without rounding off a
 * digit before the point, so pLDDT 45.2 writes 45, an AlphaMissense score
 * 0.873 writes 0.87 and a BRCA1 SGE score -1.328 writes -1.3. No value, a
 * blank string included, writes nothing.
 */
export function valueText(value: unknown) {
  return typeof value === 'string'
    ? value.trim() === ''
      ? undefined
      : value
    : typeof value === 'number' && Number.isFinite(value)
      ? Number.isInteger(value)
        ? String(value)
        : String(
            Number(
              value.toPrecision(
                Math.max(2, String(Math.trunc(Math.abs(value))).length),
              ),
            ),
          )
      : undefined
}

/** A text mark's text size at `size` 1, a line's height over the scale its
 * label is drawn at. */
export const TEXT_SIZE = 0.14

/**
 * The least scale a text is drawn at: at TEXT_SIZE a line 1.7 Å high, a
 * carbon's radius, the height Mol*'s own residue labels take, which reads on
 * a domain framed whole.
 */
export const READABLE_TEXT_SCALE = 12

/**
 * The text size of a site text mark's label at `size` 1. Mol*'s measurement
 * label scales its text by its site's radius, at least 1, which reads on a
 * chain and is a fraction of an ångström on a residue: here a line is
 * TEXT_SIZE times the radius or the readable scale, whichever is larger, so
 * a chain's label is as before and a residue's or an atom's is 1.7 Å.
 */
export function siteTextSize(radius: number) {
  return (
    (TEXT_SIZE * Math.max(READABLE_TEXT_SCALE, radius)) / Math.max(1, radius)
  )
}
