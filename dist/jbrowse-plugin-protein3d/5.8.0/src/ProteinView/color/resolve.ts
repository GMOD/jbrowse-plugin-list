import {
  fieldScaleOf,
  presetOf,
  withPreset,
} from '../../vendor/jbrowse-color/colorScale'
import { featureFilterLabel } from '../featureFields'
import {
  NO_VALUE_CSS,
  hexOf,
  ordinalPaint,
  rampEnds,
  rampKeyColors,
  rampSchemeOf,
  thresholdPaint,
} from './paint'
import {
  FIELD_ENDS,
  PROTEIN_FIELDS,
  PROTEIN_FIELD_PRESETS,
  isProteinField,
  presetsUnderScheme,
} from './presets'
import { DEFAULT_VALUES_COLUMN, givenValues, lookupColumns } from './setting'
import { msaPreset, sourcePreset } from './sources'

import type {
  FieldPreset,
  FieldPresets,
} from '../../vendor/jbrowse-color/colorScale'
import type { ScalePaint } from './paint'
import type {
  ColorChannel,
  ColorSetting,
  LookupAggregate,
  LookupColumn,
  TrackLookup,
} from './setting'
import type { AlignmentScale } from './sources'

function lookupTitle(
  step: TrackLookup,
  { op, field = 'score' }: LookupAggregate,
  trackName: string,
) {
  const reads =
    op === 'count' ? 'features per codon' : `${op} ${field} per codon`
  const where = step.from.filter?.length
    ? ` where ${featureFilterLabel(step.from.filter)}`
    : ''
  return `${trackName} (${reads}${where})`
}

function columnPreset(
  column: LookupColumn,
  trackName: (trackId: string) => string,
  alignmentScale: (field: string) => AlignmentScale | undefined,
): FieldPreset {
  return column.kind === 'track'
    ? {
        scale: { type: 'linear' },
        legend: {
          title: lookupTitle(
            column.step,
            column.aggregate,
            trackName(column.step.from.trackId),
          ),
        },
      }
    : column.kind === 'source'
      ? sourcePreset(column.step, column.aggregate)
      : column.kind === 'msa'
        ? msaPreset(column.step, column.aggregate, alignmentScale)
        : {
            scale: {
              type: [
                ...givenValues(column.step, column.name),
                column.step.default,
              ].some(value => typeof value === 'string')
                ? 'ordinal'
                : 'linear',
            },
            legend: {
              title:
                column.name === DEFAULT_VALUES_COLUMN
                  ? 'Residue values'
                  : column.name,
            },
          }
}

/** A lookup column's preset wins over a host preset of the same name. */
export function viewPresets(
  setting: ColorSetting,
  {
    alignmentScale = () => undefined,
    exonTitle,
    structures = [],
    trackName = trackId => trackId,
  }: {
    /** the scale the connected alignment deals a field of its features */
    alignmentScale?: (field: string) => AlignmentScale | undefined
    exonTitle?: string
    structures?: readonly { id: string; label: string }[]
    trackName?: (trackId: string) => string
  } = {},
): FieldPresets {
  const columns = lookupColumns(setting.transform).map(column => [
    column.name,
    columnPreset(column, trackName, alignmentScale),
  ])
  return {
    ...PROTEIN_FIELD_PRESETS,
    exon: {
      scale: { type: 'ordinal' },
      legend: { title: exonTitle ?? 'Exon' },
    },
    structure: {
      scale: {
        type: 'ordinal',
        domain: structures.map(s => s.id),
        names: structures.map(s => s.label),
      },
      legend: { title: 'Structure' },
    },
    ...Object.fromEntries(columns),
  }
}

/** The names and the numbers a field takes; a number is a name to an ordinal
 * scale. */
export interface FieldValues {
  observed?: readonly string[]
  numbers?: readonly number[]
}

export type ResolvedColor =
  | { kind: 'value'; color: string }
  | {
      kind: 'field'
      field: string
      paint: ScalePaint
      title: string
      invalidLabel?: string
    }

function strings(list: readonly unknown[] | undefined) {
  return (list ?? []).filter(entry => typeof entry === 'string')
}

function rampScaleOf(type: string) {
  return type === 'log' || type === 'symlog' ? type : 'linear'
}

function scalePaint(
  color: ColorChannel,
  type: string,
  preset: FieldPreset<string>,
  { observed = [], numbers = [] }: FieldValues,
  ends: readonly [number, number] | undefined,
): ScalePaint {
  const scale = color.scale ?? {}
  const ramp = {
    range: strings(scale.range),
    scheme: rampSchemeOf(scale.scheme),
    reverse: scale.reverse,
  }
  const names = strings(scale.names)
  const invalid = scale.invalid ? hexOf(scale.invalid) : undefined
  const domain = (scale.domain ?? []).map(String)
  const [domainMin, domainMax] = rampEnds(
    {
      domainMin: scale.domainMin ?? ends?.[0],
      domainMax: scale.domainMax ?? ends?.[1],
      quantile: scale.domainQuantile,
      scale: rampScaleOf(type),
    },
    numbers,
  )
  return type === 'ordinal'
    ? ordinalPaint([...new Set([...observed, ...numbers.map(String)])], {
        domain,
        range: ramp.range,
        scheme: scale.scheme,
        reverse: scale.reverse,
        names,
        unknown: scale.unknown,
        missing: preset.missing,
        invalid,
        closed: preset.closed,
      })
    : type === 'threshold'
      ? thresholdPaint({
          ...ramp,
          domain,
          names,
          descending: color.legend?.descending,
          invalid,
        })
      : {
          type: 'ramp',
          scale: rampScaleOf(type),
          ...ramp,
          domainMin,
          domainMax,
          domainMid: scale.domainMid,
          names,
          invalid,
        }
}

/** Undefined while the color names no field and no value: Mol*'s own. */
export function resolvedColor(
  setting: ColorSetting,
  fieldPresets: FieldPresets,
  values: FieldValues = {},
): ResolvedColor | undefined {
  const written = setting.encoding.color
  const presets = presetsUnderScheme(written, fieldPresets)
  const field = written?.field
  const color = written && field ? withPreset(written, presets) : written
  const type = color?.scale?.type ?? fieldScaleOf(presets, field ?? '')
  const preset = presetOf(presets, field ?? '')
  return field && color
    ? {
        kind: 'field',
        field,
        paint: scalePaint(
          color,
          type,
          preset,
          values,
          isProteinField(field) ? FIELD_ENDS[field] : undefined,
        ),
        title:
          color.legend?.title ??
          preset.legend?.title ??
          (isProteinField(field) ? PROTEIN_FIELDS[field].label : field),
        invalidLabel: color.legend?.invalid,
      }
    : color?.value
      ? { kind: 'value', color: hexOf(color.value) }
      : undefined
}

export interface KeyEntry {
  label: string
  color: string
}

export type ColorKey =
  | {
      kind: 'ramp'
      title: string
      minLabel: string
      maxLabel: string
      colors: string[]
      noValue?: KeyEntry
    }
  | { kind: 'table'; title: string; entries: KeyEntry[] }

const RAMP_KEY_STOPS = 11

function endLabel(value: number) {
  return `${Number(value.toPrecision(3))}`
}

function groupedEntries(
  order: readonly string[],
  colorOf: (value: string) => string | undefined,
  label: (values: readonly string[]) => string,
) {
  const byColor = new Map<string, string[]>()
  for (const value of order) {
    const color = colorOf(value)
    if (color !== undefined) {
      byColor.set(color, [...(byColor.get(color) ?? []), value])
    }
  }
  return [...byColor].map(([color, values]) => ({
    label: label(values),
    color,
  }))
}

function rampKey(
  paint: Extract<ScalePaint, { type: 'ramp' }>,
  title: string,
  noValue: KeyEntry | undefined,
): ColorKey {
  const { domainMin, domainMax, names = [] } = paint
  return {
    kind: 'ramp',
    title,
    // a name says what an end means and the number where it sits, each
    // beside the gradient's end
    minLabel: [names[0], endLabel(domainMin)].filter(Boolean).join(' '),
    maxLabel: [endLabel(domainMax), names[1]].filter(Boolean).join(' '),
    colors: rampKeyColors(paint, RAMP_KEY_STOPS),
    noValue,
  }
}

function tableKey(
  paint: Exclude<ScalePaint, { type: 'ramp' }>,
  title: string,
  noValue: KeyEntry | undefined,
  groupLabel?: (values: readonly string[]) => string,
): ColorKey {
  const entries =
    paint.type === 'threshold'
      ? paint.names.map((label, i) => ({ label, color: paint.colors[i]! }))
      : groupedEntries(
          paint.keyed,
          value => paint.colors[value],
          groupLabel ??
            // two chains one name labels, a duplex's strands, are one entry
            (values =>
              [...new Set(values.map(v => paint.names[v] ?? v))].join(', ')),
        )
  return {
    kind: 'table',
    title,
    entries: [
      ...(paint.type === 'threshold' && paint.descending
        ? entries.toReversed()
        : entries),
      ...(paint.type === 'ordinal' && paint.unknown
        ? [{ label: 'Other', color: paint.unknown }]
        : []),
      ...(noValue ? [noValue] : []),
    ],
  }
}

export function colorKeyOf(
  { paint, title, invalidLabel }: Extract<ResolvedColor, { kind: 'field' }>,
  {
    noValue = false,
    groupLabel,
  }: {
    noValue?: boolean
    groupLabel?: (values: readonly string[]) => string
  } = {},
): ColorKey {
  const noValueEntry =
    noValue || paint.invalid
      ? {
          label: invalidLabel ?? '(no value)',
          color: paint.invalid ?? NO_VALUE_CSS,
        }
      : undefined
  return paint.type === 'ramp'
    ? rampKey(paint, title, noValueEntry)
    : tableKey(paint, title, noValueEntry, groupLabel)
}
