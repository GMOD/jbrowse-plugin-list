import { isRecord } from '../../LaunchProteinView/utils/isRecord'
import { checkedColorSetting, columnNamesOf, valuedColumnsOf } from './setting'
import { MSA_SOURCE, SOURCE_COLORS, isSourceColor } from './sources'

import type { FilterMark } from '../residueMarks'

/**
 * The alignment's sites as `alignmentDomain` draws them over the domains it
 * colors the cartoon by: sticks on each site residue's side chain, colored by
 * the accession of the smallest site there.
 */
export const ALIGNMENT_SITES_MARK: FilterMark = {
  mark: { type: 'stick', atoms: 'sidechain' },
  filter: [{ field: 'alignmentSite', valid: true }],
  encoding: { color: { field: 'alignmentSite' } },
}

/**
 * The settings `{ encoding, transform }`, or a color channel given alone, as
 * `setColor` takes one, as the settings it stands for.
 */
function settingsOf(input: unknown): {
  encoding?: unknown
  transform?: unknown
} {
  return isRecord(input) &&
    (Object.hasOwn(input, 'encoding') || Object.hasOwn(input, 'transform'))
    ? { encoding: input.encoding, transform: input.transform }
    : input === undefined
      ? {}
      : { encoding: { color: input }, transform: [] }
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
                ...(isRecord(mark.encoding)
                  ? [mark.encoding.color, mark.encoding.text].flatMap(channel =>
                      isRecord(channel) ? [channel.field] : [],
                    )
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

/** The columns of the steps the expansion did not write, those of no `msa` source */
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
 * The marks `alignmentDomain` draws beside its color: a color reading the
 * field with no lookup step giving it draws the alignment's sites too, unless
 * a step of the session's own gives a column named `alignmentSite`.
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
 * The color settings with their shorthands written out. Takes the settings,
 * `{ encoding, transform }`, or a color channel alone. A field that names a
 * source becomes a lookup of it (`withSourceSteps`), the color's and each one
 * `read` lists, which a filter or a mark reads. A color of `alignmentDomain`
 * with no step giving it also draws the alignment's sites: `marks` holds the
 * mark that draws them, for the caller to add.
 */
export function expandedColor(input: unknown, read: readonly unknown[] = []) {
  const settings = settingsOf(input)
  const marks = alignmentSiteMarks(settings)
  return {
    ...withSourceSteps(settings, [...read, ...fieldsRead({ marks })]),
    ...(marks.length > 0 ? { marks } : {}),
  }
}

function definedKeys(record: Record<string, unknown>) {
  return Object.keys(record).filter(key => record[key] !== undefined)
}

export function sameValue(a: unknown, b: unknown): boolean {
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

/** `marks` with the color's sites mark at the end unless it holds it
 * already, so the marks written keep the index a problem names them by. */
export function withColorMarks<T>(
  marks: T[] | undefined,
  lifted: readonly FilterMark[] = [],
) {
  return lifted.length > 0 && !(marks ?? []).some(isAlignmentSitesMark)
    ? [...(marks ?? []), ...lifted]
    : marks
}

/**
 * The color setting a saved session opens with, its shorthands written out
 * and checked, with `marks` the color draws beside it for the caller to add,
 * and the lookup columns it writes, which its filters and marks read.
 */
export function storedColorSetting(
  snapshot: unknown,
  read: readonly unknown[] = [],
) {
  const expanded = expandedColor(snapshot, read)
  return {
    ...checkedColorSetting(expanded),
    ...(expanded.marks ? { marks: expanded.marks } : {}),
    written: {
      columns: columnNamesOf(expanded.transform),
      valued: valuedColumnsOf(expanded.transform),
    },
  }
}
