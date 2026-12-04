import { colord } from '@jbrowse/core/util/colord'

import {
  schemeLapColors,
  schemePalettes,
} from '../../vendor/jbrowse-color/categoricalSchemes'
import {
  SCHEME_STOPS,
  rampDomain,
  sampleColorRamp,
} from '../../vendor/jbrowse-color/colorRamp'
import { isCategoricalScheme } from '../../vendor/jbrowse-color/colorScale'
import {
  COLOR_SCHEMES,
  DEFAULT_COLOR_SCHEME,
} from '../../vendor/jbrowse-color/colorSchemes'
import { scaleExtent } from '../../vendor/jbrowse-color/quantileExtent'
import { RAMP_LUT_ENTRIES } from '../../vendor/jbrowse-color/rampLutEntries'
import { rampMidT } from '../../vendor/jbrowse-color/rampMidT'
import { rowPaletteColorAt } from '../../vendor/jbrowse-color/rowPalette'
import {
  thresholdCuts,
  thresholdIndex,
  thresholdLabels,
} from '../../vendor/jbrowse-color/thresholdScale'

import type { ColorRampStop } from '../../vendor/jbrowse-color/colorRamp'
import type { CategoricalSchemeName } from '../../vendor/jbrowse-color/colorScale'
import type { ColorSchemeName } from '../../vendor/jbrowse-color/colorSchemes'

export interface Ramp {
  range?: readonly string[]
  scheme?: ColorSchemeName
  reverse?: boolean
}

export type RampScale = 'log' | 'symlog'

export interface RampPaint extends Ramp {
  type: 'linear'
  scale?: RampScale
  domainMin: number
  domainMax: number
  domainMid?: number
  names?: readonly string[]
  invalid?: string
}

export interface ThresholdPaint {
  type: 'threshold'
  cuts: readonly number[]
  colors: readonly string[]
  names: readonly string[]
  descending?: boolean
  invalid?: string
}

/**
 * `keyed` lists the values the key names, each in a color of its own;
 * `missing` is the level a residue with no value files under.
 */
export interface OrdinalPaint {
  type: 'ordinal'
  keyed: readonly string[]
  colors: Readonly<Record<string, string>>
  names: Readonly<Record<string, string>>
  unknown?: string
  missing?: string
  invalid?: string
}

export type ScalePaint = RampPaint | ThresholdPaint | OrdinalPaint

export const NO_VALUE_CSS = '#cccccc'

/** Paints every residue `color`, as a field no residue holds a value of. */
export function constantPaint(color?: string): OrdinalPaint {
  return { type: 'ordinal', keyed: [], colors: {}, names: {}, invalid: color }
}

export function hexOf(css: string) {
  return colord(css).alpha(1).toHex()
}

function hexOfStop([r, g, b]: ColorRampStop) {
  return `#${[r, g, b].map(c => c.toString(16).padStart(2, '0')).join('')}`
}

function stopOf(css: string): ColorRampStop {
  const { r, g, b, a } = colord(css).toRgb()
  return [r, g, b, Math.round(a * 255)]
}

export function rampStops({ range, scheme, reverse }: Ramp) {
  const stops =
    range && range.length > 0
      ? range.map(stopOf)
      : SCHEME_STOPS[scheme ?? DEFAULT_COLOR_SCHEME]
  return reverse ? stops.toReversed() : stops
}

function lutColor(stops: readonly ColorRampStop[], t: number) {
  const last = RAMP_LUT_ENTRIES - 1
  return hexOfStop(sampleColorRamp(stops, Math.round(t * last) / last))
}

export function sampledRamp(ramp: Ramp, n: number) {
  const stops = rampStops(ramp)
  return Array.from({ length: n }, (_, i) =>
    lutColor(stops, n === 1 ? 0 : i / (n - 1)),
  )
}

const LOG_UNDER_FLOOR = 0.9990234375

function symlog(x: number) {
  return Math.sign(x) * Math.log1p(Math.abs(x))
}

function linearFraction(min: number, max: number) {
  const span = max - min
  return span > 0
    ? (value: number) => (value - min) / span
    : (value: number) => (value > min ? 1 : 0)
}

function logFraction(min: number, max: number) {
  const floor = min > 0 ? min : 1
  const logFloor = Math.log2(floor)
  const span = Math.log2(Math.max(max, floor)) - logFloor
  const under = floor * LOG_UNDER_FLOOR
  return span > 0
    ? (value: number) =>
        (Math.log2(value > under ? value : under) - logFloor) / span
    : (value: number) => (value > floor ? 1 : 0)
}

function symlogFraction(min: number, max: number) {
  const low = symlog(min)
  const span = symlog(max) - low
  return span > 0
    ? (value: number) => (symlog(value) - low) / span
    : (value: number) => (symlog(value) > low ? 1 : 0)
}

function clampedFraction(
  scale: RampScale | undefined,
  min: number,
  max: number,
) {
  const fraction =
    scale === 'symlog'
      ? symlogFraction(min, max)
      : scale === 'log'
        ? logFraction(min, max)
        : linearFraction(min, max)
  return (value: number) => {
    const t = fraction(value)
    return t > 1 ? 1 : t > 0 ? t : 0
  }
}

function rampTable(scale: RampPaint) {
  const stops = rampStops(scale)
  const fraction = clampedFraction(
    scale.scale,
    scale.domainMin,
    scale.domainMax,
  )
  const mid = scale.domainMid === undefined ? 0.5 : fraction(scale.domainMid)
  return {
    fraction,
    colorAt: (t: number) => lutColor(stops, rampMidT(t, mid)),
  }
}

// through a 256-entry table, as the host's GPU and canvas painters read one
export function rampColorOf(scale: RampPaint) {
  const { fraction, colorAt } = rampTable(scale)
  return (value: number) =>
    colorAt(Number.isFinite(value) ? fraction(value) : value > 0 ? 1 : 0)
}

/** The ramp as drawn from end to end, evenly along its table whatever the scale. */
export function rampKeyColors(scale: RampPaint, stops: number) {
  const { colorAt } = rampTable(scale)
  return Array.from({ length: stops }, (_, i) => colorAt(i / (stops - 1)))
}

export function rampEnds(
  {
    domainMin,
    domainMax,
    quantile,
    scale,
  }: {
    domainMin?: number
    domainMax?: number
    quantile?: number
    scale?: RampScale
  },
  values: readonly number[],
) {
  return rampDomain(
    domainMin,
    domainMax,
    scaleExtent(values, values.length, scale ?? 'linear', quantile),
  )
}

function filledRange(range: readonly string[], sampled: readonly string[]) {
  return Array.from(
    { length: Math.max(range.length, sampled.length) },
    (_, i) => range[i] ?? sampled[i]!,
  )
}

/**
 * Each interval's color, as the host's `schemeRange` and `thresholdPalette`
 * give it: the listed `range` color, else the scheme sampled once per
 * interval the domain writes, else the default ramp's sample.
 */
export function thresholdColors(
  intervals: number,
  { range = [], scheme, reverse }: Ramp,
  written: number,
) {
  const listed = filledRange(
    range.map(hexOf),
    scheme && written > 0 ? sampledRamp({ scheme, reverse }, written + 1) : [],
  )
  return sampledRamp({}, intervals).map((fill, i) => listed[i] ?? fill)
}

export function thresholdPaint({
  domain = [],
  range,
  scheme,
  reverse,
  names = [],
  descending,
  invalid,
}: {
  domain?: readonly (string | number)[]
  names?: readonly string[]
  descending?: boolean
  invalid?: string
} & Ramp): ThresholdPaint {
  const cuts = thresholdCuts(domain)
  const labels = thresholdLabels(cuts)
  return {
    type: 'threshold',
    cuts,
    colors: thresholdColors(
      labels.length,
      { range, scheme, reverse },
      domain.length,
    ),
    names: labels.map((label, i) => names[i] ?? label),
    descending,
    invalid,
  }
}

// as the host's dealRowColors: listed values their range entry, the rest
// first seen first the spare range and then `deck`, or `unknown`
export function dealColors(
  order: Iterable<string>,
  {
    domain,
    range,
    unknown,
  }: { domain: readonly string[]; range: readonly string[]; unknown?: string },
  deck: (position: number) => string = rowPaletteColorAt,
) {
  const colors = new Map<string, string>()
  domain.forEach((value, i) => {
    const color = range[i]
    if (color !== undefined) {
      colors.set(value, color)
    }
  })
  const spare = range.slice(domain.length)
  let next = 0
  for (const value of order) {
    if (!colors.has(value)) {
      if (unknown === undefined) {
        colors.set(
          value,
          next < spare.length ? spare[next]! : deck(next - spare.length),
        )
        next++
      } else if (unknown !== '') {
        colors.set(value, unknown)
      }
    }
  }
  return colors
}

export function rampSchemeOf(scheme: string | undefined) {
  return COLOR_SCHEMES.find(name => name === scheme)
}

/**
 * An ordinal scale's colors in domain order, as the host's `schemeRange`
 * gives them: each `range` color, and where the list runs out a categorical
 * scheme's own colors, turned round by `reverse`, or a ramp sampled once per
 * domain value.
 */
function ordinalRange(
  domain: readonly string[],
  range: readonly string[],
  scheme: string | undefined,
  reverse: boolean | undefined,
) {
  const ramp = rampSchemeOf(scheme)
  return filledRange(
    range,
    isCategoricalScheme(scheme)
      ? reverse
        ? schemePalettes[scheme].toReversed()
        : schemePalettes[scheme]
      : ramp && domain.length > 0
        ? sampledRamp({ scheme: ramp, reverse }, domain.length)
        : [],
  )
}

/**
 * What a value past `range` is dealt under a categorical scheme: the scheme's
 * colors `range` does not hold, then their re-lit laps, as the host's
 * `categoricalColorScale` continues past them.
 */
function schemeDeck(scheme: CategoricalSchemeName, range: readonly string[]) {
  const held = new Set(range.map(color => color.toLowerCase()))
  const laps = schemeLapColors(scheme).filter(
    color => !held.has(color.toLowerCase()),
  )
  return (position: number) => laps[position % laps.length]!
}

/**
 * The key names every value a closed vocabulary lists, else only the values
 * met; a value `unknown` paints joins its one row.
 */
export function ordinalPaint(
  observed: readonly string[],
  {
    domain = [],
    range: written = [],
    scheme,
    reverse,
    names = [],
    unknown,
    missing,
    invalid,
    closed = false,
  }: {
    domain?: readonly string[]
    range?: readonly string[]
    scheme?: string
    reverse?: boolean
    names?: readonly string[]
    unknown?: string
    missing?: string
    invalid?: string
    closed?: boolean
  },
): OrdinalPaint {
  const order = [...new Set([...domain, ...observed])]
  const range = ordinalRange(domain, written, scheme, reverse)
  const colors = dealColors(
    order,
    { domain, range, unknown },
    isCategoricalScheme(scheme) ? schemeDeck(scheme, range) : undefined,
  )
  const own = new Set(
    unknown === undefined
      ? colors.keys()
      : domain.filter((_, i) => range[i] !== undefined),
  )
  return {
    type: 'ordinal',
    keyed: order.filter(
      value => own.has(value) && (closed || observed.includes(value)),
    ),
    colors: Object.fromEntries(
      [...colors].map(([value, color]) => [value, hexOf(color)]),
    ),
    names: Object.fromEntries(
      domain.flatMap((value, i) => {
        const name = names[i]
        return name === undefined ? [] : [[value, name]]
      }),
    ),
    unknown: unknown ? hexOf(unknown) : undefined,
    missing,
    invalid: invalid ? hexOf(invalid) : undefined,
  }
}

export function numberOf(value: unknown) {
  return typeof value === 'number' && !Number.isNaN(value) ? value : undefined
}

function isMissing(value: unknown) {
  return value === undefined || value === null || value === ''
}

function ordinalPainter({ colors, unknown, missing, invalid }: OrdinalPaint) {
  return (value: unknown) => {
    const key = isMissing(value) ? missing : String(value)
    return key === undefined || (key === missing && invalid)
      ? invalid
      : (colors[key] ?? unknown)
  }
}

function thresholdPainter({ cuts, colors, invalid }: ThresholdPaint) {
  return (value: unknown) => {
    const v = numberOf(value)
    return v === undefined ? invalid : colors[thresholdIndex(v, cuts)]
  }
}

function rampPainter(scale: RampPaint) {
  const ramp = rampColorOf(scale)
  return (value: unknown) => {
    const v = numberOf(value)
    return v === undefined ? scale.invalid : ramp(v)
  }
}

/** Undefined for a residue with no value while `invalid` is unset. */
export function cssPainterOf(
  scale: ScalePaint,
): (value: unknown) => string | undefined {
  return scale.type === 'ordinal'
    ? ordinalPainter(scale)
    : scale.type === 'threshold'
      ? thresholdPainter(scale)
      : rampPainter(scale)
}
