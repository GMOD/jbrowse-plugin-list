import {
  MOLECULE_TYPE_DOMAIN,
  MOLSTAR_SECONDARY_STRUCTURE_COLORS,
} from './color/presets'
import { equalAndOneOfLines, predicateListProblems } from './fieldPredicates'

import type { FieldPredicate, PredicateGrammar } from './fieldPredicates'
import type { ProteinStructureSpec } from './proteinViewSpec'
import type { MolScriptBuilder } from 'molstar/lib/mol-script/language/builder'
import type { Expression } from 'molstar/lib/mol-script/language/expression'

/**
 * The view's own fields of the residue table, which a structure's `filter`,
 * a mark's `filter` and the color read alike: what each holds, and why
 * `valid` tests nothing on one that is never missing. `residue` is the author
 * residue number (`auth_seq_id`) a paper cites and `marks` address, `chain`
 * the author chain id (`auth_asym_id`), and `position` the 1-based position on
 * the transcript's protein a `values` lookup keys on, missing off the
 * alignment. A lookup column of the view's `transform` is a field of the same
 * table.
 */
const TABLE_FIELDS = {
  residue: { kind: 'number', valued: 'residue is never missing' },
  chain: { kind: 'string', valued: 'chain is never missing' },
  plddt: { kind: 'number' },
  bFactor: { kind: 'number' },
  hydrophobicity: { kind: 'number' },
  residueName: { kind: 'string', valued: 'residueName is never missing' },
  secondaryStructure: {
    kind: 'string',
    valued:
      'secondaryStructure names every residue of a polymer and says nothing of a ligand',
  },
  moleculeType: {
    kind: 'string',
    valued:
      'moleculeType is never missing; a type Mol* cannot tell reads unknown',
  },
  mappedChain: { kind: 'string', valued: 'mappedChain is never missing' },
  exon: { kind: 'number' },
  position: { kind: 'number' },
} as const satisfies Record<
  string,
  { kind: 'number' | 'string'; valued?: string }
>

type TableField = keyof typeof TABLE_FIELDS

/** The fields a MolScript test reads straight off the atoms, at the level
 * Mol* tests them, so a structure narrows to them as it loads. */
const HELD_FIELDS = {
  residue: { property: 'auth_seq_id', level: 'residue' },
  chain: { property: 'auth_asym_id', level: 'chain' },
} as const

type HeldField = keyof typeof HELD_FIELDS

const COLOR_ONLY: Record<string, string> = {
  structure:
    "structure is a color field: a structure's filter reads its own residues, and a mark names its structure with structure",
  alignmentDomain:
    'alignmentDomain is a color field, which a filter does not read',
}

/**
 * One predicate over a structure's residues. Its field is one of the view's
 * fields of the residue table or a lookup column of the view's `transform`.
 */
export type FilterPredicate = FieldPredicate

/** A structure's `filter`: the residues it draws are those every predicate
 * passes. */
export type StructureFilter = FilterPredicate[]

function isTableField(field: unknown): field is TableField {
  return typeof field === 'string' && Object.hasOwn(TABLE_FIELDS, field)
}

function isHeldField(field: unknown): field is HeldField {
  return typeof field === 'string' && Object.hasOwn(HELD_FIELDS, field)
}

/** Whether a field's values are placed on the mapped entity through the
 * alignment, as a lookup column's, an exon's and a position's are, so it
 * reads nothing until they arrive. */
export function isPlacedField(field: string) {
  return field === 'exon' || field === 'position' || !isTableField(field)
}

function alwaysValuedReason(field: string) {
  const known = isTableField(field) ? TABLE_FIELDS[field] : undefined
  return known && 'valued' in known ? known.valued : undefined
}

function grammarOf(
  columns: readonly string[] | undefined,
  valued: Readonly<Record<string, string>>,
): PredicateGrammar {
  const names = Object.keys(TABLE_FIELDS).join(', ')
  return {
    alwaysValued: field =>
      alwaysValuedReason(field) ??
      (Object.hasOwn(valued, field) ? valued[field] : undefined),
    unreadField: field =>
      typeof field === 'string' && Object.hasOwn(COLOR_ONLY, field)
        ? COLOR_ONLY[field]
        : undefined,
    kindOf: field =>
      isTableField(field)
        ? TABLE_FIELDS[field].kind
        : typeof field === 'string' &&
            (columns
              ? columns.includes(field)
              : !Object.hasOwn(COLOR_ONLY, field))
          ? 'string or number'
          : undefined,
    fields: columns?.length
      ? `one of ${names} or a lookup column (${columns.join(', ')})`
      : `one of ${names}`,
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
  return [
    ...predicateListProblems(filter, where, grammarOf(columns, valued)),
    ...levelProblems(filter, where),
  ]
}

/** The values a field of names takes, where the reader names a closed set;
 * one outside it passes no residue, so a predicate naming it is refused as a
 * source's `category` is. */
const FIELD_LEVELS: Readonly<Record<string, readonly string[]>> = {
  secondaryStructure: Object.keys(MOLSTAR_SECONDARY_STRUCTURE_COLORS),
  moleculeType: MOLECULE_TYPE_DOMAIN,
  mappedChain: ['mapped', 'ligand', 'other'],
}

function levelProblems(filter: unknown, where: string) {
  const predicates: unknown[] = Array.isArray(filter) ? filter : []
  return predicates.flatMap((predicate, i) => {
    const { field, equal, oneOf } = isRecordValue(predicate) ? predicate : {}
    const levels =
      typeof field === 'string' && Object.hasOwn(FIELD_LEVELS, field)
        ? FIELD_LEVELS[field]
        : undefined
    const named: { key: string; value: unknown }[] = [
      ...(equal === undefined ? [] : [{ key: 'equal', value: equal }]),
      ...(Array.isArray(oneOf)
        ? oneOf.map(value => ({ key: 'oneOf', value }))
        : []),
    ]
    return levels
      ? named
          .filter(
            ({ value }) => typeof value === 'string' && !levels.includes(value),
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

/**
 * The same, for a filter checked before the view's columns are known, as a
 * launch's marks are before the view lifts its color: a name that is no field
 * of the view reads as a column, which the view checks against its transform
 * once it has one.
 */
export function filterProblemsOfAnyColumn(filter: unknown, where: string) {
  return [
    ...predicateListProblems(filter, where, grammarOf(undefined, {})),
    ...levelProblems(filter, where),
  ]
}

/** `equalAndOneOfLines` for each structure's or mark's `filter`, `first`
 * the index of the first. */
export function filterPairLines(
  entries: unknown,
  key: 'structures' | 'marks',
  first = 0,
) {
  return (Array.isArray(entries) ? entries : []).flatMap((entry, i) =>
    equalAndOneOfLines(
      isRecordValue(entry) ? entry.filter : undefined,
      `${key}[${first + i}].filter`,
    ),
  )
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
 * The banner's lines for `equal` beside `oneOf`, which a launch, `setColor`,
 * `addStructure` and `applyFigure` refuse and a saved session draws as the
 * AND of the two.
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

/**
 * A structure written with `chains`, the launch shorthand for a predicate on
 * `chain`, as the view stores it: `chains: ['A']` is exactly
 * `{ field: 'chain', oneOf: ['A'] }`, in front of the rest of `filter`. An
 * empty list draws every chain, as it always did, and lifts to nothing.
 */
export function liftChains({
  chains,
  ...rest
}: ProteinStructureSpec): ProteinStructureSpec {
  return Array.isArray(chains) && chains.length > 0
    ? {
        ...rest,
        filter: [{ field: 'chain', oneOf: chains }, ...(rest.filter ?? [])],
      }
    : rest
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
  const given = structures ?? []
  const problems = [
    ...refused,
    ...given.flatMap((structure, i) => [
      ...chainsProblems(structure.chains, `structures[${first + i}]`),
      ...filterProblems(
        structure.filter,
        `structures[${first + i}].filter`,
        columns,
        valued,
      ),
    ]),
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
  const { equal, lt, lte, gt, gte, range, oneOf } = predicate
  const value = MS.ammp(HELD_FIELDS[predicate.field].property)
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
 * The author chains a filter's `chain` predicates leave drawn, undefined when
 * it tests no chain: what superposition aligns by and what a cartoon mark of
 * a chain would cover.
 */
export function drawnChains(filter: readonly FilterPredicate[] | undefined) {
  return (filter ?? [])
    .filter(p => p.field === 'chain')
    .reduce<readonly string[] | undefined>((drawn, { equal, oneOf }) => {
      const listed = [...new Set((oneOf ?? []).map(String))]
      const passes =
        equal === undefined
          ? listed
          : oneOf === undefined || listed.includes(String(equal))
            ? [String(equal)]
            : []
      return drawn ? drawn.filter(c => passes.includes(c)) : passes
    }, undefined)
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
