import { isProteinField } from './color/presets'
import { SOURCE_COLORS, isSourceColor, sourceName } from './color/sources'
import { passesPredicate } from './featureFields'
import { predicateListProblems } from './fieldPredicates'

import type { FieldPredicate, PredicateGrammar } from './fieldPredicates'
import type { PlacedValues } from './variantEffects'
import type { MolScriptBuilder } from 'molstar/lib/mol-script/language/builder'
import type { Expression } from 'molstar/lib/mol-script/language/expression'

/**
 * The fields a predicate tests, each with the Mol* property it reads and the
 * level Mol* tests it at. `residue` is the author residue number
 * (`auth_seq_id`), the numbering a paper cites and `marks` address; `chain`
 * the author chain id (`auth_asym_id`), the one `chains` lists.
 */
const FIELDS = {
  residue: { property: 'auth_seq_id', kind: 'number', level: 'residue' },
  chain: { property: 'auth_asym_id', kind: 'string', level: 'chain' },
} as const

export type FilterField = keyof typeof FIELDS

/**
 * One predicate over a structure's residues. Its field is `residue`, `chain`
 * or a lookup column of the view's color setting, which the mapped entity's
 * residues carry.
 */
export type FilterPredicate = FieldPredicate

/** A structure's `filter`: the residues it draws are those every predicate
 * passes. */
export type StructureFilter = FilterPredicate[]

function isField(field: unknown): field is FilterField {
  return typeof field === 'string' && Object.hasOwn(FIELDS, field)
}

function grammarOf(
  columns: readonly string[],
  valued: Readonly<Record<string, string>>,
): PredicateGrammar {
  return {
    alwaysValued: field =>
      isField(field)
        ? `${field} is never missing`
        : Object.hasOwn(valued, field)
          ? valued[field]
          : undefined,
    unreadField: field =>
      isProteinField(field)
        ? `${field} is a color field, which a filter does not read`
        : isSourceColor(field)
          ? `${field} is the column of a lookup of ${sourceName(SOURCE_COLORS[field].step.from.source)}, which the view lacks; color by ${field}, or write that lookup in transform`
          : undefined,
    kindOf: field =>
      isField(field)
        ? FIELDS[field].kind
        : typeof field === 'string' && columns.includes(field)
          ? 'string or number'
          : undefined,
    fields:
      columns.length > 0
        ? `residue, chain or a lookup column (${columns.join(', ')})`
        : Object.keys(FIELDS).join(' or '),
    example: "{ field: 'residue', lte: 184 }",
  }
}

/** What is wrong with a `filter`, one line each; empty when nothing is. */
export function filterProblems(
  filter: unknown,
  where = 'filter',
  columns: readonly string[] = [],
  valued: Readonly<Record<string, string>> = {},
) {
  return predicateListProblems(filter, where, grammarOf(columns, valued))
}

/**
 * The view's structures, refused with every problem their filters have. A
 * filter that does not read would otherwise draw a structure the session did
 * not ask for — or all of it.
 */
export function checkedStructureFilters<T extends { filter?: unknown }>(
  structures: readonly T[] | undefined,
  columns: readonly string[] = [],
  valued: Readonly<Record<string, string>> = {},
): readonly T[] {
  const given = structures ?? []
  const problems = given.flatMap((structure, i) =>
    filterProblems(
      structure.filter,
      `structures[${i}].filter`,
      columns,
      valued,
    ),
  )
  if (problems.length > 0) {
    throw new Error(problems.join('; '))
  }
  return given
}

type Builder = typeof MolScriptBuilder

type HeldPredicate = FieldPredicate<FilterField>

function heldPredicates(filter: StructureFilter): HeldPredicate[] {
  return filter.flatMap(({ field, ...tests }) =>
    isField(field) ? [{ ...tests, field }] : [],
  )
}

function predicateTests(MS: Builder, predicate: HeldPredicate): Expression[] {
  const { equal, lt, lte, gt, gte, range, oneOf } = predicate
  const value = MS.ammp(FIELDS[predicate.field].property)
  return [
    ...(equal === undefined ? [] : [MS.core.rel.eq([value, equal])]),
    ...(lt === undefined ? [] : [MS.core.rel.lt([value, lt])]),
    ...(lte === undefined ? [] : [MS.core.rel.lte([value, lte])]),
    ...(gt === undefined ? [] : [MS.core.rel.gr([value, gt])]),
    ...(gte === undefined ? [] : [MS.core.rel.gre([value, gte])]),
    ...(range === undefined
      ? []
      : [MS.core.rel.inRange([value, range[0], range[1]])]),
    ...(oneOf === undefined
      ? []
      : [MS.core.set.has([MS.set(...oneOf), value])]),
  ]
}

function allOf(MS: Builder, tests: Expression[]) {
  return tests.length === 0
    ? undefined
    : tests.length === 1
      ? tests[0]
      : MS.core.logic.and(tests)
}

export function columnPredicates(filter: StructureFilter | undefined) {
  return (filter ?? []).filter(predicate => !isField(predicate.field))
}

export interface ColumnResidues {
  entityId: string
  labelSeqIds: ReadonlySet<number>
}

/**
 * The residues of the mapped entity every predicate over a lookup column
 * passes, a residue the column gives no value being missing. A column that
 * placed no value at all, because it failed or found nothing, passes no
 * residue, `valid: false` included: the filter fails closed.
 */
export function residuesPassingColumns(
  filter: StructureFilter | undefined,
  entity: { entityId: string; seqIds: readonly number[] } | undefined,
  placed: Readonly<Record<string, PlacedValues<number | string> | undefined>>,
): ColumnResidues {
  const predicates = columnPredicates(filter)
  const anyEmpty = predicates.some(
    predicate => !placed[predicate.field]?.byLabelSeqId.size,
  )
  return {
    entityId: entity?.entityId ?? '',
    labelSeqIds: new Set(
      (anyEmpty ? [] : (entity?.seqIds ?? [])).filter(id =>
        predicates.every(predicate =>
          passesPredicate(
            placed[predicate.field]?.byLabelSeqId.get(id),
            predicate,
          ),
        ),
      ),
    ),
  }
}

/**
 * What a structure draws, as the two MolScript tests an atom selection takes:
 * the chains `chains` lists and every predicate of `filter`, all of them. A
 * field is tested at its own level — a residue number per residue, a chain id
 * per chain — so the two compose into one selection rather than nesting. The
 * predicates over lookup columns are tested through the residues `columns`
 * lists, once the columns' values are placed.
 */
export function drawnTests(
  MS: Builder,
  drawn: {
    chains?: readonly string[]
    filter?: StructureFilter
    columns?: ColumnResidues
  },
) {
  const { chains, filter = [], columns } = drawn
  const at = (level: string) =>
    heldPredicates(filter)
      .filter(predicate => FIELDS[predicate.field].level === level)
      .flatMap(predicate => predicateTests(MS, predicate))
  return {
    chainTest: allOf(MS, [
      ...(chains?.length
        ? [MS.core.set.has([MS.set(...chains), MS.ammp('auth_asym_id')])]
        : []),
      ...at('chain'),
    ]),
    residueTest: allOf(MS, [
      ...at('residue'),
      ...(columns
        ? [
            MS.core.logic.and([
              MS.core.rel.eq([MS.ammp('label_entity_id'), columns.entityId]),
              MS.core.set.has([
                MS.set(...columns.labelSeqIds),
                MS.ammp('label_seq_id'),
              ]),
            ]),
          ]
        : []),
    ]),
  }
}

/** Whether a structure leaves out part of what it draws, so a mark over the
 * rest of a chain adds to the picture rather than covering it. */
export function narrowsChains(structure: { filter?: unknown } | undefined) {
  return Array.isArray(structure?.filter) && structure.filter.length > 0
}
