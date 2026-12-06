import { predicateListProblems } from './fieldPredicates'

import type { FieldPredicate, PredicateGrammar } from './fieldPredicates'
import type { Feature } from '@jbrowse/core/util'

/**
 * A field of a feature by the name jbrowse-components' displays read it by:
 * the whole name first, then a dotted path into a structured field, so
 * `INFO.AF` reads a VCF record's INFO and `INFO.AF.1` its second allele's.
 */
export function readFeatureField(feature: Feature, name: string) {
  const whole: unknown = feature.get(name)
  const path = name.split('.')
  return whole !== undefined || path.length === 1
    ? whole
    : path
        .slice(1)
        .reduce<unknown>(
          (value, key) =>
            typeof value === 'object' && value !== null
              ? Reflect.get(value, key)
              : undefined,
          feature.get(path[0]!),
        )
}

/**
 * A field's value as one number. A list, such as a multi-allelic site's
 * `INFO.AF`, gives its highest entry, as overlapping features give a base
 * their highest score; a string a VCF header left untyped is read as a number.
 */
export function numberOfField(value: unknown) {
  const items: unknown[] = Array.isArray(value) ? value : [value]
  const numbers = items
    .map(v =>
      typeof v === 'string' && v.trim() !== ''
        ? Number(v)
        : typeof v === 'number'
          ? v
          : Number.NaN,
    )
    .filter(Number.isFinite)
  return numbers.length > 0 ? Math.max(...numbers) : Number.NaN
}

/**
 * A track color's `filter`: the features it reads are those every predicate
 * passes, each predicate naming a feature field as `scoreField` does.
 */
export type FeatureFilter = readonly FieldPredicate[]

export function isFeatureFieldName(field: unknown): field is string {
  return typeof field === 'string' && field !== '' && !field.startsWith('jexl:')
}

const GRAMMAR: PredicateGrammar = {
  kindOf: field => (isFeatureFieldName(field) ? 'string or number' : undefined),
  alwaysValued: () => undefined,
  fields:
    'a feature field name such as FILTER or INFO.AF, not a jexl: expression',
  example: "{ field: 'FILTER', equal: 'PASS' }",
}

/** What is wrong with a track color's `filter`, one line each; empty when
 * nothing is. */
export function featureFilterProblems(filter: unknown, where = 'filter') {
  return predicateListProblems(filter, where, GRAMMAR)
}

function entryEquals(entry: unknown, expected: string | number) {
  return typeof expected === 'number'
    ? numberOfField(entry) === expected
    : entry === expected
}

function isMissing(value: unknown) {
  return Array.isArray(value)
    ? value.every(v => v === undefined || v === null)
    : value === undefined || value === null || value === ''
}

/**
 * Whether a field's value passes one predicate. A list, such as the failed
 * filters a VCF record's FILTER names, passes `equal` and `oneOf` when any
 * entry does, and fails `noneOf` when any entry is listed; the bounds test
 * the value as `scoreField` reads it, a list's highest. A value that is not
 * there passes no test but `valid: false` and `noneOf`.
 */
export function passesPredicate(value: unknown, predicate: FieldPredicate) {
  const { equal, lt, lte, gt, gte, oneOf, noneOf, valid } = predicate
  const entries: unknown[] = Array.isArray(value) ? value : [value]
  const n = numberOfField(value)
  return (
    (valid === undefined || isMissing(value) !== valid) &&
    (equal === undefined || entries.some(e => entryEquals(e, equal))) &&
    (oneOf === undefined ||
      entries.some(e => oneOf.some(o => entryEquals(e, o)))) &&
    (noneOf === undefined ||
      !entries.some(e => noneOf.some(o => entryEquals(e, o)))) &&
    (lt === undefined || n < lt) &&
    (lte === undefined || n <= lte) &&
    (gt === undefined || n > gt) &&
    (gte === undefined || n >= gte)
  )
}

export function passesFeatureFilter(feature: Feature, filter: FeatureFilter) {
  return filter.every(predicate =>
    passesPredicate(readFeatureField(feature, predicate.field), predicate),
  )
}

function predicateLabel({
  field,
  equal,
  lt,
  lte,
  gt,
  gte,
  oneOf,
  noneOf,
  valid,
}: FieldPredicate) {
  return [
    ...(valid === undefined
      ? []
      : [valid ? `${field} has a value` : `${field} has no value`]),
    ...(equal === undefined ? [] : [`${field} = ${equal}`]),
    ...(oneOf === undefined ? [] : [`${field} = ${oneOf.join(' or ')}`]),
    ...(noneOf === undefined ? [] : [`${field} not ${noneOf.join(' or ')}`]),
    ...(gt === undefined ? [] : [`${field} > ${gt}`]),
    ...(gte === undefined ? [] : [`${field} ≥ ${gte}`]),
    ...(lt === undefined ? [] : [`${field} < ${lt}`]),
    ...(lte === undefined ? [] : [`${field} ≤ ${lte}`]),
  ]
}

/** A filter as a legend reads it, such as `FILTER = PASS, INFO.AF ≥ 0.01`. */
export function featureFilterLabel(filter: FeatureFilter) {
  return filter.flatMap(predicateLabel).join(', ')
}
