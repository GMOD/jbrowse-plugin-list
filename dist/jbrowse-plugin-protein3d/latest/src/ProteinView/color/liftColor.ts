import { isRecord } from '../../LaunchProteinView/utils/isRecord'
import { liftedPredicates } from '../fieldPredicates'
import { numberOf } from './paint'
import {
  DEFAULT_COLOR_SETTING,
  DEFAULT_VALUES_COLUMN,
  LOOKUP_OPS,
  checkedColorSetting,
  columnNamesOf,
  settingRefusals,
  valuedColumnsOf,
} from './setting'
import { MSA_SOURCE, SOURCE_COLORS, isSourceColor } from './sources'

import type { FilterMark } from '../residueMarks'
import type { ColorSetting, LookupAggregate } from './setting'

/**
 * The alignment's sites as 3.0's `alignmentDomain` drew them over the
 * domains it colored the cartoon by: sticks on each site residue's side
 * chain, colored by the accession of the smallest site there.
 */
export const ALIGNMENT_SITES_MARK: FilterMark = {
  mark: { type: 'stick', atoms: 'sidechain' },
  filter: [{ field: 'alignmentSite', valid: true }],
  encoding: { color: { field: 'alignmentSite' } },
}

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
    : isRecord(color) &&
        (color.value !== undefined ||
          isRecord(color.scale) ||
          isRecord(color.legend))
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

function withLiftedFilter(step: unknown) {
  const filter =
    isRecord(step) && isRecord(step.from) ? step.from.filter : undefined
  const lifted = liftedPredicates(filter)
  return isRecord(step) && isRecord(step.from) && lifted !== filter
    ? { ...step, from: { ...step.from, filter: lifted } }
    : step
}

/** Each lookup step's 3.x `range` predicates as `gte` and `lte`. */
function withLiftedFilters(settings: {
  encoding?: unknown
  transform?: unknown
}) {
  const { transform } = settings
  const lifted = Array.isArray(transform)
    ? transform.map(withLiftedFilter)
    : undefined
  return Array.isArray(transform) &&
    lifted?.some((step, i) => step !== transform[i])
    ? { ...settings, transform: lifted }
    : settings
}

/** The columns of the steps the lift did not write, those of no `msa` source */
export function writtenColumns(transform: unknown) {
  return columnNamesOf(
    Array.isArray(transform)
      ? transform.filter(
          step =>
            !(isRecord(step) && isRecord(step.from)) ||
            step.from.source !== MSA_SOURCE,
        )
      : transform,
  )
}

/**
 * The marks 3.0's `alignmentDomain` drew beside its color: a color reading
 * the field with no lookup step giving it draws the alignment's sites too,
 * unless a step of the session's own gives a column named `alignmentSite`.
 */
function alignmentSiteMarks({
  encoding,
  transform,
}: {
  encoding?: unknown
  transform?: unknown
}) {
  return isRecord(encoding) &&
    isRecord(encoding.color) &&
    encoding.color.field === 'alignmentDomain' &&
    !columnNamesOf(transform).includes('alignmentDomain') &&
    !writtenColumns(transform).includes('alignmentSite')
    ? [ALIGNMENT_SITES_MARK]
    : []
}

/**
 * The one reader of older spellings. Takes the settings, `{ encoding,
 * transform }` or a flat `color` or `colorScheme`, or a color alone: a bare
 * channel, which holds a `value` or a `scale` object, or a flat color. A
 * field that named a source becomes a lookup of it (`withSourceSteps`), the
 * color's and each one `read` lists, which a filter or a mark reads. A color
 * of `alignmentDomain` with no step giving it is 3.0's, which also drew the
 * alignment's sites: `marks` holds the mark that draws them now, for the
 * caller to add.
 */
export function liftColor(input: unknown, read: readonly unknown[] = []) {
  const settings = withLiftedFilters(withLiftedLegend(settingsOf(input)))
  const marks = alignmentSiteMarks(settings)
  return {
    ...withSourceSteps(settings, [...read, ...fieldsRead({ marks })]),
    ...(marks.length > 0 ? { marks } : {}),
  }
}

function definedKeys(record: Record<string, unknown>) {
  return Object.keys(record).filter(key => record[key] !== undefined)
}

function sameValue(a: unknown, b: unknown): boolean {
  return Array.isArray(a) || Array.isArray(b)
    ? Array.isArray(a) &&
        Array.isArray(b) &&
        a.length === b.length &&
        a.every((item, i) => sameValue(item, b[i]))
    : isRecord(a) && isRecord(b)
      ? definedKeys(a).length === definedKeys(b).length &&
        definedKeys(a).every(key => sameValue(a[key], b[key]))
      : a === b
}

/** Whether a mark, as stored or as written in any key order, is the one
 * that draws the alignment's sites as side chains. */
export function isAlignmentSitesMark(mark: unknown) {
  return sameValue(mark, ALIGNMENT_SITES_MARK)
}

/** `marks` with the lifted mark at the end unless it holds the sites mark
 * already, so the marks written keep the index a problem names them by. */
export function withLiftedMarks<T>(
  marks: T[] | undefined,
  lifted: readonly FilterMark[] = [],
) {
  return lifted.length > 0 && !(marks ?? []).some(isAlignmentSitesMark)
    ? [...(marks ?? []), ...lifted]
    : marks
}

/**
 * The color setting a saved session opens with, lifted once: none where
 * refused, so a session saved with an unpaintable color opens. Its lookup
 * steps stay when they read on their own, since a structure's filter may
 * test their columns. `marks` are what the color drew beside it in an older
 * spelling, kept whether or not the color is, for the caller to add, `dropped` the banner's line for
 * what was left out, and `written` the columns the session wrote, which its
 * filters and marks are read against so that a dropped lookup leaves them
 * drawing nothing rather than refusing the session.
 */
interface StoredColorSetting extends ColorSetting {
  marks?: readonly FilterMark[]
  written: {
    columns: readonly string[]
    valued: Readonly<Record<string, string>>
  }
  dropped: readonly string[]
}

export function storedColorSetting(
  snapshot: unknown,
  read: readonly unknown[] = [],
): StoredColorSetting {
  const lifted = liftColor(snapshot, read)
  const refusals = settingRefusals(lifted)
  const written = {
    columns: columnNamesOf(lifted.transform),
    valued: valuedColumnsOf(lifted.transform),
  }
  return refusals.length === 0
    ? {
        ...checkedColorSetting(lifted),
        ...(lifted.marks ? { marks: lifted.marks } : {}),
        written,
        dropped: [],
      }
    : settingRefusals({ transform: lifted.transform }).length === 0
      ? {
          ...checkedColorSetting({ transform: lifted.transform }),
          ...(lifted.marks ? { marks: lifted.marks } : {}),
          written,
          dropped: [
            `encoding.color was dropped on load: ${refusals.join('; ')}`,
          ],
        }
      : {
          ...DEFAULT_COLOR_SETTING,
          ...(lifted.marks ? { marks: lifted.marks } : {}),
          written,
          dropped: [
            `encoding.color and transform were dropped on load: ${refusals.join('; ')}`,
          ],
        }
}
