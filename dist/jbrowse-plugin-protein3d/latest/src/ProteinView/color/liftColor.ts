import { isRecord } from '../../LaunchProteinView/utils/isRecord'
import { numberOf } from './paint'
import {
  DEFAULT_COLOR_SETTING,
  DEFAULT_VALUES_COLUMN,
  LOOKUP_OPS,
  checkedColorSetting,
  columnNamesOf,
  settingRefusals,
} from './setting'
import { SOURCE_COLORS, isSourceColor } from './sources'

import type { LookupAggregate } from './setting'

/** The `colorScheme` names 1.35 and earlier wrote, by the field each colors. */
const COLOR_SCHEME_FIELDS: Record<string, string | undefined> = {
  'plddt-confidence': 'plddt',
  'chain-id': 'chain',
  'secondary-structure': 'secondaryStructure',
  hydrophobicity: 'hydrophobicity',
  'residue-name': 'residueName',
  uncertainty: 'bFactor',
  'molecule-type': 'moleculeType',
  'mapped-chain': 'mappedChain',
  alphamissense: 'alphaMissense',
  clinvar: 'clinvarPathogenicCount',
  'alignment-domains': 'alignmentDomain',
}

const SETTING_KEYS = ['color', 'colorScheme', 'encoding', 'transform']

function definedEntries(record: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(record).filter(([, value]) => value !== undefined),
  )
}

function nonEmpty(record: Record<string, unknown>) {
  const defined = definedEntries(record)
  return Object.keys(defined).length > 0 ? defined : undefined
}

function flatScale(color: Record<string, unknown>) {
  const min = numberOf(color.domainMin)
  const max = numberOf(color.domainMax)
  const reversed = min !== undefined && max !== undefined && min > max
  return nonEmpty({
    type: color.scale,
    domain: Array.isArray(color.domain) ? color.domain.map(String) : undefined,
    range: color.range,
    names: color.labels,
    domainMin: reversed ? max : min,
    domainMax: reversed ? min : max,
    domainMid: color.domainMid,
    reverse: reversed ? true : undefined,
  })
}

function trackLookup(color: Record<string, unknown>) {
  const op = LOOKUP_OPS.find(stat => stat === color.stat) ?? 'mean'
  const aggregate: LookupAggregate =
    op === 'count'
      ? { op, as: DEFAULT_VALUES_COLUMN }
      : {
          op,
          field:
            typeof color.scoreField === 'string' ? color.scoreField : 'score',
          as: DEFAULT_VALUES_COLUMN,
        }
  return {
    column: DEFAULT_VALUES_COLUMN,
    step: {
      type: 'lookup',
      from: definedEntries({ trackId: color.trackId, filter: color.filter }),
      ops: [aggregate],
    },
  }
}

function valuesLookup(values: unknown) {
  const byPosition = Array.isArray(values)
    ? Object.fromEntries(
        values.flatMap((value, i) =>
          value === null ? [] : [[`${i + 1}`, value]],
        ),
      )
    : values
  return {
    column: DEFAULT_VALUES_COLUMN,
    step: { type: 'lookup', from: { values: byPosition } },
  }
}

function liftFlat(input: unknown) {
  const flat = isRecord(input) ? input : {}
  const joined =
    flat.field === 'track'
      ? trackLookup(flat)
      : flat.field === 'values'
        ? valuesLookup(flat.values)
        : undefined
  const field =
    joined?.column ?? (flat.field === 'domain' ? 'alignmentDomain' : flat.field)
  const color = nonEmpty({
    field,
    scale: flatScale(flat),
    legend: typeof flat.title === 'string' ? { title: flat.title } : undefined,
  })
  return {
    encoding: color ? { color } : {},
    transform: joined ? [joined.step] : [],
  }
}

function settingsOf(input: unknown): {
  encoding?: unknown
  transform?: unknown
} {
  const settings =
    isRecord(input) && SETTING_KEYS.some(key => Object.hasOwn(input, key))
      ? input
      : { color: input }
  const { color, colorScheme, encoding, transform } = settings
  return encoding !== undefined || transform !== undefined
    ? { encoding, transform }
    : isRecord(color) && (color.value !== undefined || isRecord(color.scale))
      ? { encoding: { color }, transform: [] }
      : color !== undefined
        ? liftFlat(color)
        : typeof colorScheme === 'string'
          ? liftFlat({
              field: Object.hasOwn(COLOR_SCHEME_FIELDS, colorScheme)
                ? COLOR_SCHEME_FIELDS[colorScheme]
                : undefined,
            })
          : {}
}

function predicateFields(filter: unknown) {
  return Array.isArray(filter)
    ? filter.flatMap(p => (isRecord(p) ? [p.field] : []))
    : []
}

/**
 * The fields a view's structure filters and marks read besides its color: each
 * predicate's, and each mark color's.
 */
export function fieldsRead({
  structures,
  marks,
}: {
  structures?: unknown
  marks?: unknown
}) {
  return [
    ...(Array.isArray(structures)
      ? structures.flatMap(s => (isRecord(s) ? predicateFields(s.filter) : []))
      : []),
    ...(Array.isArray(marks)
      ? marks.flatMap(mark =>
          isRecord(mark)
            ? [
                ...predicateFields(mark.filter),
                ...(isRecord(mark.encoding) && isRecord(mark.encoding.color)
                  ? [mark.encoding.color.field]
                  : []),
              ]
            : [],
        )
      : []),
  ]
}

/**
 * Each field that named a source, `alphaMissense` or `clinvarPathogenicCount`,
 * the color's first and then each one `read` lists, as the lookup step it
 * stands for, when no step gives a column of that name: the color, a filter
 * and a mark then read the step's column.
 */
function withSourceSteps(
  settings: { encoding?: unknown; transform?: unknown },
  read: readonly unknown[],
) {
  const { encoding, transform = [] } = settings
  const field =
    isRecord(encoding) && isRecord(encoding.color)
      ? encoding.color.field
      : undefined
  const missing = [...new Set([field, ...read])]
    .filter(isSourceColor)
    .filter(source => !columnNamesOf(transform).includes(source))
  return missing.length > 0 && Array.isArray(transform)
    ? {
        encoding,
        transform: [
          ...transform,
          ...missing.map(source => SOURCE_COLORS[source].step),
        ],
      }
    : settings
}

function withInvalid({ missingLabel, ...legend }: Record<string, unknown>) {
  return { ...legend, invalid: missingLabel }
}

/**
 * A field color's 2.x `legend.missingLabel` as `legend.invalid`, the key's
 * name for the residues `scale.invalid` colors. One written beside an
 * `invalid` stays for the check to refuse by name.
 */
export function liftedLegend(color: unknown) {
  return isRecord(color) &&
    isRecord(color.legend) &&
    Object.hasOwn(color.legend, 'missingLabel') &&
    !Object.hasOwn(color.legend, 'invalid')
    ? { ...color, legend: withInvalid(color.legend) }
    : color
}

function withLiftedLegend(settings: {
  encoding?: unknown
  transform?: unknown
}) {
  const { encoding } = settings
  return isRecord(encoding) && encoding.color !== undefined
    ? {
        ...settings,
        encoding: { ...encoding, color: liftedLegend(encoding.color) },
      }
    : settings
}

/**
 * The one reader of older spellings. Takes the settings, `{ encoding,
 * transform }` or a flat `color` or `colorScheme`, or a color alone: a bare
 * channel, which holds a `value` or a `scale` object, or a flat color. A
 * field that named a source becomes a lookup of it (`withSourceSteps`), the
 * color's and each one `read` lists, which a filter or a mark reads.
 */
export function liftColor(input: unknown, read: readonly unknown[] = []) {
  return withSourceSteps(withLiftedLegend(settingsOf(input)), read)
}

/**
 * None where refused, so a session saved with an unpaintable color opens. Its
 * lookup steps stay when they read on their own, since a structure's filter
 * may test their columns.
 */
export function storedColorSetting(
  snapshot: unknown,
  read: readonly unknown[] = [],
) {
  const lifted = liftColor(snapshot, read)
  return settingRefusals(lifted).length === 0
    ? checkedColorSetting(lifted)
    : settingRefusals({ transform: lifted.transform }).length === 0
      ? checkedColorSetting({ transform: lifted.transform })
      : DEFAULT_COLOR_SETTING
}
