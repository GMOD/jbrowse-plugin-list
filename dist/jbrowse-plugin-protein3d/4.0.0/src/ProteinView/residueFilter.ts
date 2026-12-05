import {
  PROTEIN_FIELDS,
  fieldLevels,
  isProteinField,
  viewField,
} from './color/presets'
import { passesPredicate } from './featureFields'
import {
  equalAndOneOfLines,
  isFieldPredicate,
  liftedPredicates,
  predicateListProblems,
} from './fieldPredicates'

import type { ProteinField } from './color/presets'
import type { FieldPredicate, PredicateGrammar } from './fieldPredicates'
import type { ProteinStructureSpec } from './proteinViewSpec'
import type { MolScriptBuilder } from 'molstar/lib/mol-script/language/builder'
import type { Expression } from 'molstar/lib/mol-script/language/expression'

/** The fields a MolScript test reads straight off the atoms, at the level
 * Mol* tests them, so a structure narrows to them as it loads. */
const HELD_FIELDS = {
  residue: { property: 'auth_seq_id', level: 'residue' },
  chain: { property: 'auth_asym_id', level: 'chain' },
} as const

type HeldField = keyof typeof HELD_FIELDS

/**
 * One predicate over a structure's residues. Its field is one of the view's
 * fields of the residue table or a lookup column of the view's `transform`.
 */
export type FilterPredicate = FieldPredicate

/** A structure's `filter`: the residues it draws are those every predicate
 * passes. */
export type StructureFilter = FilterPredicate[]

/** A field of the view a filter reads, every one but the color's own. */
function isTableField(field: unknown): field is ProteinField {
  return isProteinField(field) && viewField(field).unfiltered === undefined
}

function isHeldField(field: unknown): field is HeldField {
  return typeof field === 'string' && Object.hasOwn(HELD_FIELDS, field)
}

/** Whether a field's values are placed on the mapped entity through the
 * alignment, as a lookup column's, an exon's and a position's are, so it
 * reads nothing until they arrive. */
export function isPlacedField(field: string) {
  return isTableField(field) ? viewField(field).placed === true : true
}

function grammarOf(
  columns: readonly string[] | undefined,
  valued: Readonly<Record<string, string>>,
): PredicateGrammar {
  const names = Object.keys(PROTEIN_FIELDS).filter(isTableField).join(', ')
  return {
    alwaysValued: field =>
      (isTableField(field) ? viewField(field).valued : undefined) ??
      (Object.hasOwn(valued, field) ? valued[field] : undefined),
    unreadField: field =>
      isProteinField(field) ? viewField(field).unfiltered : undefined,
    kindOf: field =>
      isTableField(field)
        ? viewField(field).kind
        : typeof field === 'string' &&
            (columns ? columns.includes(field) : !isProteinField(field))
          ? 'string or number'
          : undefined,
    fields: columns?.length
      ? `one of ${names} or a lookup column (${columns.join(', ')})`
      : `one of ${names}`,
    example: "{ field: 'residue', lte: 184 }",
  }
}

/**
 * What is wrong with a `filter`, one line each; empty when nothing is.
 * `columns` are the view's lookup columns, undefined before the view lifts
 * its color, as a launch's marks are checked: then a name that is no field of
 * the view reads as a column, which the view checks against its transform
 * once it has one.
 */
export function filterProblems(
  filter: unknown,
  where: string,
  columns: readonly string[] | undefined,
  valued: Readonly<Record<string, string>> = {},
) {
  return [
    ...predicateListProblems(filter, where, grammarOf(columns, valued)),
    ...levelProblems(filter, where),
  ]
}

function levelProblems(filter: unknown, where: string) {
  const predicates: unknown[] = Array.isArray(filter) ? filter : []
  return predicates.flatMap((predicate, i) => {
    const { field, equal, oneOf, noneOf } = isRecordValue(predicate)
      ? predicate
      : {}
    const levels = typeof field === 'string' ? fieldLevels(field) : undefined
    const named: { key: string; value: unknown }[] = [
      ...(equal === undefined ? [] : [{ key: 'equal', value: equal }]),
      ...(Array.isArray(oneOf)
        ? oneOf.map(value => ({ key: 'oneOf', value }))
        : []),
      ...(Array.isArray(noneOf)
        ? noneOf.map(value => ({ key: 'noneOf', value }))
        : []),
    ]
    return levels
      ? named
          .filter(
            ({ value }) =>
              typeof value === 'string' && !levels.some(l => l === value),
          )
          .map(
            ({ key, value }) =>
              `${where}[${i}].${key} names ${JSON.stringify(value)}, which ${String(field)} never reads; it reads ${levels.join(', ')}`,
          )
      : []
  })
}

function isRecordValue(x: unknown): x is Record<string, unknown> {
  return typeof x === 'object' && x !== null && !Array.isArray(x)
}

function candidates(predicates: readonly FilterPredicate[]) {
  return predicates
    .flatMap(({ equal, oneOf }) => [
      ...(equal === undefined ? [] : [equal]),
      ...(oneOf ?? []),
    ])
    .flatMap(v => [v, String(v), Number(v)])
    .filter(v => typeof v === 'string' || Number.isFinite(v))
}

// whether some value passes every predicate, as the residue table's matcher
// tests one value; undefined where none names a value to try
function passesSome(predicates: readonly FilterPredicate[]) {
  const tried = candidates(predicates)
  return tried.length === 0
    ? undefined
    : tried.some(v => predicates.every(p => passesPredicate(v, p)))
}

function boundsOf(predicates: readonly FilterPredicate[]) {
  return {
    low: Math.max(
      ...predicates.flatMap(p => [p.gt ?? -Infinity, p.gte ?? -Infinity]),
    ),
    high: Math.min(
      ...predicates.flatMap(p => [p.lt ?? Infinity, p.lte ?? Infinity]),
    ),
  }
}

/**
 * A field of the residue table, one value per residue, whose predicates
 * together pass no value though each alone passes some, as `chain` oneOf A
 * beside `chain` oneOf B does, or `residue` lt 10 beside `residue` gt 20.
 */
export function passesNoValueLines(filter: unknown, where: string) {
  const predicates = (Array.isArray(filter) ? filter : []).filter(
    isFieldPredicate,
  )
  return [...new Set(predicates.map(p => p.field))].flatMap(field => {
    const on = predicates.filter(p => p.field === field)
    const { low, high } = boundsOf(on)
    return on.some(p => passesSome([p]) === false)
      ? []
      : low > high
        ? [
            `${where} selects nothing: its predicates on ${field} pass from ${low} to ${high}`,
          ]
        : passesSome(on) === false
          ? [
              `${where} selects nothing: no ${field} passes every predicate on it`,
            ]
          : []
  })
}

// a structure's `chains` stand in front of its filter, as liftChains puts them
function withChains(entry: Record<string, unknown>) {
  const { chains, filter } = entry
  return Array.isArray(chains) && chains.length > 0
    ? [
        { field: 'chain', oneOf: chains },
        ...(Array.isArray(filter) ? filter : []),
      ]
    : filter
}

/**
 * The lines for each structure's or mark's `filter` that draws nothing as
 * written: `equal` beside `oneOf` (equalAndOneOfLines), and predicates on
 * one field that together pass no value, a structure's `chains` among them.
 * Fresh input refuses them and a saved session draws them with a banner
 * line. `first` is the index of the first.
 */
export function filterPairLines(
  entries: unknown,
  key: 'structures' | 'marks',
  first = 0,
) {
  return (Array.isArray(entries) ? entries : []).flatMap((entry, i) => {
    const where = `${key}[${first + i}].filter`
    const record = isRecordValue(entry) ? entry : {}
    return [
      ...equalAndOneOfLines(record.filter, where),
      ...passesNoValueLines(withChains(record), where),
    ]
  })
}

function canonical(value: unknown): string {
  return Array.isArray(value)
    ? `[${value.map(canonical).join(',')}]`
    : isRecordValue(value)
      ? `{${Object.keys(value)
          .toSorted()
          .map(key => `${JSON.stringify(key)}:${canonical(value[key])}`)
          .join(',')}}`
      : String(JSON.stringify(value))
}

function stepFrom(step: unknown) {
  return isRecordValue(step) && isRecordValue(step.from) ? step.from : {}
}

function sourceKey(from: Record<string, unknown>) {
  return canonical({ trackId: from.trackId, source: from.source })
}

/**
 * The same for each lookup step's `from.filter`, less each predicate a step
 * of `known` on the same track or source already holds, whatever its key
 * order, so only a pair the caller newly wrote is refused.
 */
export function transformPairLines(transform: unknown, known: unknown = []) {
  const held = new Set(
    (Array.isArray(known) ? known : []).flatMap(step => {
      const from = stepFrom(step)
      return Array.isArray(from.filter)
        ? from.filter.map(p => `${sourceKey(from)} ${canonical(p)}`)
        : []
    }),
  )
  return (Array.isArray(transform) ? transform : []).flatMap((step, i) => {
    const from = stepFrom(step)
    return equalAndOneOfLines(from.filter, `transform[${i}].from.filter`, p =>
      held.has(`${sourceKey(from)} ${canonical(p)}`),
    )
  })
}

/**
 * The banner's lines for a filter that draws nothing as written
 * (filterPairLines) and `equal` beside `oneOf` in a lookup's filter, which a
 * launch, `setColor`, `addStructure` and `applyFigure` refuse and a saved
 * session draws as written.
 */
export function pairNotices({
  structures,
  marks,
  transform,
}: {
  structures?: unknown
  marks?: unknown
  transform?: unknown
}) {
  return [
    ...filterPairLines(structures, 'structures'),
    ...filterPairLines(marks, 'marks'),
    ...transformPairLines(transform),
  ]
}

function chainsProblems(chains: unknown, where: string) {
  return chains === undefined ||
    (Array.isArray(chains) && chains.every(c => typeof c === 'string'))
    ? []
    : [
        `${where}.chains is a list of author chain ids such as ["A"], not ${JSON.stringify(chains)}`,
      ]
}

/** A filter with each 3.x `range` lifted (liftedPredicate); one that is no
 * list of predicates as it is, for the check to refuse. */
function liftedFilter(filter: StructureFilter | undefined) {
  const lifted = liftedPredicates(filter)
  return Array.isArray(lifted) && lifted.every(isFieldPredicate)
    ? lifted
    : filter
}

/**
 * A structure written with `chains`, the launch shorthand for a predicate on
 * `chain`, as the view stores it: `chains: ['A']` is exactly
 * `{ field: 'chain', oneOf: ['A'] }`, in front of the rest of `filter`. An
 * empty list draws every chain, as it always did, and lifts to nothing. A
 * 3.x `range` in its filter lifts to `gte` and `lte`.
 */
export function liftChains({
  chains,
  ...rest
}: ProteinStructureSpec): ProteinStructureSpec {
  const filter = liftedFilter(rest.filter)
  return Array.isArray(chains) && chains.length > 0
    ? {
        ...rest,
        filter: [{ field: 'chain', oneOf: chains }, ...(filter ?? [])],
      }
    : filter === undefined
      ? rest
      : { ...rest, filter }
}

/**
 * The view's structures with `chains` lifted into each `filter`, refused with
 * every problem their filters have. A filter that does not read would
 * otherwise draw a structure the session did not ask for — or all of it.
 * `first` is the index the first of them takes among the view's structures.
 */
export function checkedStructureFilters(
  structures: readonly ProteinStructureSpec[] | undefined,
  columns: readonly string[] = [],
  valued: Readonly<Record<string, string>> = {},
  first = 0,
  refused: readonly string[] = [],
) {
  const given = (structures ?? []).map(structure =>
    structure.filter === undefined
      ? structure
      : { ...structure, filter: liftedFilter(structure.filter) },
  )
  const problems = [
    ...refused,
    ...given.flatMap((structure, i) => {
      const where = `structures[${first + i}]`
      const chains = chainsProblems(structure.chains, where)
      const written = filterProblems(
        structure.filter,
        `${where}.filter`,
        columns,
        valued,
      )
      return [...chains, ...written]
    }),
  ]
  if (problems.length > 0) {
    throw new Error(problems.join('; '))
  }
  return given.map(liftChains)
}

type Builder = typeof MolScriptBuilder

type HeldPredicate = FieldPredicate<HeldField>

function heldPredicates(filter: readonly FilterPredicate[]): HeldPredicate[] {
  return filter.flatMap(({ field, ...tests }) =>
    isHeldField(field) ? [{ ...tests, field }] : [],
  )
}

function predicateTests(MS: Builder, predicate: HeldPredicate): Expression[] {
  const { equal, lt, lte, gt, gte, oneOf, noneOf } = predicate
  const value = MS.ammp(HELD_FIELDS[predicate.field].property)
  return [
    ...(equal === undefined ? [] : [MS.core.rel.eq([value, equal])]),
    ...(lt === undefined ? [] : [MS.core.rel.lt([value, lt])]),
    ...(lte === undefined ? [] : [MS.core.rel.lte([value, lte])]),
    ...(gt === undefined ? [] : [MS.core.rel.gr([value, gt])]),
    ...(gte === undefined ? [] : [MS.core.rel.gre([value, gte])]),
    ...(oneOf === undefined
      ? []
      : [MS.core.set.has([MS.set(...oneOf), value])]),
    ...(noneOf === undefined
      ? []
      : [MS.core.logic.not([MS.core.set.has([MS.set(...noneOf), value])])]),
  ]
}

/**
 * A test that an atom's residue is one `keys` names, Mol*'s residue indices.
 * The set is built from a list, not spread into `MS.set`, whose arguments
 * overflow the call stack at about 125k residues.
 */
export function residueKeyTest(MS: Builder, keys: ReadonlySet<number>) {
  return MS.core.set.has([MS.core.type.set([...keys]), MS.ammp('residueKey')])
}

function allOf(MS: Builder, tests: Expression[]) {
  return tests.length === 0
    ? undefined
    : tests.length === 1
      ? tests[0]
      : MS.core.logic.and(tests)
}

/** The predicates read per residue once the structure has loaded: every one
 * a MolScript test cannot hold. */
export function tablePredicates(
  filter: readonly FilterPredicate[] | undefined,
) {
  return (filter ?? []).filter(predicate => !isHeldField(predicate.field))
}

/** The lookup columns a filter tests, each once. */
export function filterColumns(filter: readonly FilterPredicate[] | undefined) {
  return [
    ...new Set(
      (filter ?? []).flatMap(p => (isTableField(p.field) ? [] : [p.field])),
    ),
  ]
}

/**
 * Whether a filter's `chain` predicates draw an author chain: what
 * superposition aligns by and what a cartoon mark of a chain would cover.
 */
export function drawsChain(filter: readonly FilterPredicate[] | undefined) {
  const tests = (filter ?? []).filter(p => p.field === 'chain')
  return (chain: string) => tests.every(p => passesPredicate(chain, p))
}

/**
 * What a structure draws, as the two MolScript tests an atom selection takes:
 * every predicate of `filter`, all of them. A field MolScript reads is tested
 * at its own level — a residue number per residue, a chain id per chain — so
 * the two compose into one selection rather than nesting. The predicates read
 * per residue are tested through `residueKeys`, Mol*'s residue indices of the
 * residues passing them, once those are known.
 */
export function drawnTests(
  MS: Builder,
  drawn: {
    filter?: readonly FilterPredicate[]
    residueKeys?: ReadonlySet<number>
  },
) {
  const { filter = [], residueKeys } = drawn
  const at = (level: string) =>
    heldPredicates(filter)
      .filter(predicate => HELD_FIELDS[predicate.field].level === level)
      .flatMap(predicate => predicateTests(MS, predicate))
  return {
    chainTest: allOf(MS, at('chain')),
    residueTest: allOf(MS, [
      ...at('residue'),
      ...(residueKeys ? [residueKeyTest(MS, residueKeys)] : []),
    ]),
  }
}

/** Whether a structure leaves out part of the chains it draws, so a mark
 * over the rest of a chain adds to the picture rather than covering it. */
export function narrowsWithinChains(
  filter: readonly FilterPredicate[] | undefined,
) {
  return (filter ?? []).some(p => p.field !== 'chain')
}
