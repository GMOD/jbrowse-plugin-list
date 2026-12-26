import { isCssColor } from '@jbrowse/core/util/colorBits'

import { isRecord } from '../../LaunchProteinView/utils/isRecord'
import {
  CATEGORICAL_SCHEMES,
  COLOR_SCALES,
  colorNotices as hostColorNotices,
} from '../../vendor/jbrowse-color/colorScale'
import { COLOR_SCHEMES } from '../../vendor/jbrowse-color/colorSchemes'
import { featureFilterProblems, isFeatureFieldName } from '../featureFields'
import { siteKeyOf } from '../residueSpec'
import { PROTEIN_FIELDS, isProteinField, presetsUnderScheme } from './presets'
import {
  LOOKUP_SOURCE_NAMES,
  MSA_SOURCE,
  SOURCE_COLORS,
  isLookupSource,
  msaFieldProblems,
  msaFilterProblems,
  sourceFieldProblems,
  sourceFilterProblems,
} from './sources'

import type {
  ColorLegendSlots,
  ColorScaleSlots,
  FieldPresets,
} from '../../vendor/jbrowse-color/colorScale'
import type { FeatureFilter } from '../featureFields'
import type { LookupSource } from './sources'

// No `sum`, though the host has it: a codon's bases each hold their highest
// overlapping score, so one feature across a codon would add three times and
// two variants on one base once (review, 2026-12-01).
const LOOKUP_OPS = ['mean', 'max', 'min', 'count', 'distinct'] as const

export type LookupOp = (typeof LOOKUP_OPS)[number]

/** A list-valued `field` reads as its highest entry. */
export interface LookupAggregate {
  op: LookupOp
  field?: string
  as: string
}

export interface TrackLookup {
  type: 'lookup'
  from: { trackId: string; filter?: FeatureFilter }
  ops: readonly LookupAggregate[]
}

/** A source the plugin reads by name, its records taking `filter` and
 * `ops` as a track's features do. */
export interface SourceLookup {
  type: 'lookup'
  from: { source: LookupSource; filter?: FeatureFilter }
  ops: readonly LookupAggregate[]
}

/** The one reduction of the connected alignment's features: the value the
 * smallest feature covering a residue gives `field`, the feature drawn on
 * top where several overlap. */
export const MSA_OPS = ['smallest'] as const

export interface MsaAggregate {
  op: (typeof MSA_OPS)[number]
  field: string
  as: string
}

/** The features the connected MSA view draws on its query row, read live
 * as the view changes rather than fetched once. */
export interface MsaLookup {
  type: 'lookup'
  from: { source: typeof MSA_SOURCE; filter?: FeatureFilter }
  ops: readonly MsaAggregate[]
}

export type ResidueValue = number | string

export const DEFAULT_VALUES_COLUMN = 'value'

export type ResidueRow = Readonly<Record<string, ResidueValue>>

/**
 * What a session's values are keyed by: `position`, the default, a 1-based
 * position on the transcript's protein, which every copy of the protein
 * shares, or `site`, one residue of one chain as a mark names it (`A:248`).
 */
export const VALUES_KEYS = ['position', 'site'] as const

export type ValuesKey = (typeof VALUES_KEYS)[number]

/**
 * One column of values, named by `as`, keyed by 1-based transcript position
 * or, with `from.key` `site`, by site, on the view's first structure.
 * `default` is what every residue of the mapped entity, or by site every
 * residue of a polymer, takes where the session gives it no value.
 */
export interface ValuesMapLookup {
  type: 'lookup'
  from: { values: Readonly<Record<string, ResidueValue>>; key?: ValuesKey }
  as?: string
  default?: ResidueValue
}

/**
 * Several columns of values, named by `fields`, one row a residue: each row
 * names its `position` or, with `from.key` `site`, its `site` and, off the
 * view's first structure, the index of its `structure`, as a mark does.
 */
export interface ValuesRowsLookup {
  type: 'lookup'
  from: { values: readonly ResidueRow[]; key?: ValuesKey }
  fields: readonly string[]
  default?: ResidueValue
}

export type ValuesLookup = ValuesMapLookup | ValuesRowsLookup

export type LookupStep = TrackLookup | SourceLookup | MsaLookup | ValuesLookup

/**
 * The view's color channel: the host's `{ field, scale, legend }` or a
 * constant `{ value }`, never both, and no constant's `name`, which the
 * view's key does not read. `legend.invalid` names the residues
 * `scale.invalid` colors.
 */
export interface ColorChannel {
  field?: string
  value?: string
  scale?: ColorScaleSlots
  legend?: ColorLegendSlots & { invalid?: string }
}

export interface ColorSetting {
  encoding: { color?: ColorChannel }
  transform: readonly LookupStep[]
}

export function isTrackLookup(step: LookupStep): step is TrackLookup {
  return 'trackId' in step.from
}

export function isSourceLookup(step: LookupStep): step is SourceLookup {
  return 'source' in step.from && step.from.source !== MSA_SOURCE
}

export function isMsaLookup(step: LookupStep): step is MsaLookup {
  return 'source' in step.from && step.from.source === MSA_SOURCE
}

function isValuesLookup(step: LookupStep): step is ValuesLookup {
  return 'values' in step.from
}

export function isKeyedBySite(step: ValuesLookup) {
  return step.from.key === 'site'
}

export type LookupColumn =
  | {
      kind: 'track'
      name: string
      step: TrackLookup
      aggregate: LookupAggregate
    }
  | {
      kind: 'source'
      name: string
      step: SourceLookup
      aggregate: LookupAggregate
    }
  | { kind: 'msa'; name: string; step: MsaLookup; aggregate: MsaAggregate }
  | { kind: 'values'; name: string; step: ValuesLookup }

export function lookupColumns(
  transform: readonly LookupStep[],
): LookupColumn[] {
  return transform.flatMap((step): LookupColumn[] =>
    isTrackLookup(step)
      ? step.ops.map(aggregate => ({
          kind: 'track',
          name: aggregate.as,
          step,
          aggregate,
        }))
      : isSourceLookup(step)
        ? step.ops.map(aggregate => ({
            kind: 'source',
            name: aggregate.as,
            step,
            aggregate,
          }))
        : isMsaLookup(step)
          ? step.ops.map(aggregate => ({
              kind: 'msa',
              name: aggregate.as,
              step,
              aggregate,
            }))
          : 'fields' in step
            ? step.fields.map(name => ({ kind: 'values', name, step }))
            : [
                {
                  kind: 'values',
                  name: step.as ?? DEFAULT_VALUES_COLUMN,
                  step,
                },
              ],
  )
}

function withOps<S extends { ops: readonly unknown[] }>(
  step: S,
  ops: S['ops'],
): S[] {
  return ops.length > 0 ? [{ ...step, ops }] : []
}

/**
 * The lookup steps a newly picked color keeps: every lookup of a session's
 * values, which only the session can give again, and each column of a
 * lookup of a track, a source or the alignment that `read` names, the
 * fields a structure's filter or a mark reads. The rest the color alone
 * read, and they go with it.
 */
export function keptBesideColor(
  transform: readonly LookupStep[],
  read: readonly unknown[],
): LookupStep[] {
  const reads = (op: { as: string }) => read.includes(op.as)
  return transform.flatMap((step): LookupStep[] =>
    isTrackLookup(step)
      ? withOps(step, step.ops.filter(reads))
      : isSourceLookup(step)
        ? withOps(step, step.ops.filter(reads))
        : isMsaLookup(step)
          ? withOps(step, step.ops.filter(reads))
          : [step],
  )
}

export function colorColumn({ encoding, transform }: ColorSetting) {
  const field = encoding.color?.field
  return field === undefined
    ? undefined
    : lookupColumns(transform).find(column => column.name === field)
}

export function valuesByPosition(step: ValuesLookup, column: string) {
  const byPosition = new Map<number, ResidueValue>()
  if ('fields' in step) {
    for (const row of step.from.values) {
      const position = row.position
      const value = row[column]
      if (typeof position === 'number' && value !== undefined) {
        byPosition.set(position - 1, value)
      }
    }
  } else if ((step.as ?? DEFAULT_VALUES_COLUMN) === column) {
    for (const [position, value] of Object.entries(step.from.values)) {
      byPosition.set(Number(position) - 1, value)
    }
  }
  return byPosition
}

/** The structure a row keyed by site is on, the first unless it names one. */
function rowStructure(row: ResidueRow) {
  return Number(row.structure ?? 0)
}

/** The values a lookup keyed by site gives `column` on the view's
 * `structure`, an index, by site key. */
export function valuesBySite(
  step: ValuesLookup,
  column: string,
  structure: number,
) {
  const given =
    'fields' in step
      ? step.from.values
          .filter(row => rowStructure(row) === structure)
          .map(row => [String(row.site), row[column]] as const)
      : structure === 0 && (step.as ?? DEFAULT_VALUES_COLUMN) === column
        ? Object.entries(step.from.values)
        : []
  const bySite = new Map<string, ResidueValue>()
  for (const [site, value] of given) {
    const key = siteKeyOf(site)
    if (key !== undefined && value !== undefined) {
      bySite.set(key, value)
    }
  }
  return bySite
}

/** Every value the session gives `column`, whatever keys it: of two on one
 * residue, the later. */
export function givenValues(
  step: ValuesLookup,
  column: string,
): ResidueValue[] {
  if (!isKeyedBySite(step)) {
    return [...valuesByPosition(step, column).values()]
  }
  const structures =
    'fields' in step ? new Set(step.from.values.map(rowStructure)) : [0]
  return [...structures].flatMap(structure => [
    ...valuesBySite(step, column, structure).values(),
  ])
}

/**
 * The lookups a structure's removal leaves: values keyed by site address the
 * same structures in the shorter list, those on the removed one gone. A step
 * left with none stays, since the color or a filter may read its column.
 */
export function transformWithoutStructure(
  transform: readonly LookupStep[],
  removed: number,
): readonly LookupStep[] {
  return transform.map((step): LookupStep => {
    if (!isValuesLookup(step) || !isKeyedBySite(step)) {
      return step
    }
    if (!('fields' in step)) {
      return removed === 0
        ? { ...step, from: { ...step.from, values: {} } }
        : step
    }
    const values = step.from.values
      .filter(row => rowStructure(row) !== removed)
      .map(row =>
        rowStructure(row) > removed
          ? { ...row, structure: rowStructure(row) - 1 }
          : row,
      )
    return { ...step, from: { ...step.from, values } }
  })
}

function isFiniteNumber(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value)
}

function isResidueValue(value: unknown) {
  return isFiniteNumber(value) || (typeof value === 'string' && value !== '')
}

function isPosition(key: string) {
  return Number.isInteger(Number(key)) && Number(key) >= 1
}

function listProblems(
  value: unknown,
  where: string,
  accepts: (entry: unknown) => boolean,
  kind: string,
) {
  return value === undefined || (Array.isArray(value) && value.every(accepts))
    ? []
    : [`${where} is a list of ${kind}`]
}

function isColor(value: unknown) {
  return typeof value === 'string' && isCssColor(value)
}

const SCALE_MEMBERS: Record<string, [(value: unknown) => boolean, string]> = {
  type: [
    v => COLOR_SCALES.some(s => s === v),
    `one of ${COLOR_SCALES.join(', ')}`,
  ],
  scheme: [
    v => [...COLOR_SCHEMES, ...CATEGORICAL_SCHEMES].some(s => s === v),
    `a ramp, one of ${COLOR_SCHEMES.join(', ')}, or a categorical scheme, one of ${CATEGORICAL_SCHEMES.join(', ')}`,
  ],
  reverse: [v => typeof v === 'boolean', 'true or false'],
  domainMin: [isFiniteNumber, 'a number'],
  domainMax: [isFiniteNumber, 'a number'],
  domainMid: [isFiniteNumber, 'a number'],
  domainQuantile: [isFiniteNumber, 'a number'],
  unknown: [v => v === '' || isColor(v), 'a CSS color'],
  invalid: [isColor, 'a CSS color'],
}

function scaleProblems(scale: unknown) {
  return scale === undefined
    ? []
    : !isRecord(scale)
      ? ['encoding.color.scale is an object, such as { type: "linear" }']
      : [
          ...listProblems(
            scale.domain,
            'encoding.color.scale.domain',
            v => typeof v === 'string' || isFiniteNumber(v),
            'strings or numbers',
          ),
          ...listProblems(
            scale.range,
            'encoding.color.scale.range',
            isColor,
            'CSS colors',
          ),
          ...listProblems(
            scale.names,
            'encoding.color.scale.names',
            v => typeof v === 'string',
            'strings',
          ),
          ...Object.entries(scale).flatMap(([key, value]) => {
            const member = SCALE_MEMBERS[key]
            return value === undefined ||
              ['domain', 'range', 'names'].includes(key)
              ? []
              : !member
                ? [`encoding.color.scale.${key} is not a member of a scale`]
                : member[0](value)
                  ? []
                  : [`encoding.color.scale.${key} is ${member[1]}`]
          }),
        ]
}

const CHANNEL_MEMBERS = ['field', 'value', 'scale', 'legend']

const LEGEND_MEMBERS = ['title', 'descending', 'invalid']

function legendProblems(legend: unknown) {
  return legend === undefined
    ? []
    : !isRecord(legend)
      ? ['encoding.color.legend is an object, such as { title: "pLDDT" }']
      : [
          ...(legend.title === undefined || typeof legend.title === 'string'
            ? []
            : ['encoding.color.legend.title is a string']),
          ...(legend.descending === undefined ||
          typeof legend.descending === 'boolean'
            ? []
            : ['encoding.color.legend.descending is true or false']),
          ...(legend.invalid === undefined || typeof legend.invalid === 'string'
            ? []
            : ['encoding.color.legend.invalid is a string']),
          ...Object.keys(legend)
            .filter(key => !LEGEND_MEMBERS.includes(key))
            .map(
              key => `encoding.color.legend.${key} is not a member of a legend`,
            ),
        ]
}

function channelProblems(color: unknown) {
  return color === undefined
    ? []
    : !isRecord(color)
      ? ["encoding.color is an object, such as { field: 'alphaMissense' }"]
      : [
          ...(color.field === undefined || typeof color.field === 'string'
            ? []
            : ['encoding.color.field is a string']),
          ...(color.value === undefined || isColor(color.value)
            ? []
            : ['encoding.color.value is a CSS color']),
          ...(color.field !== undefined && color.value !== undefined
            ? [
                'encoding.color writes value beside field: a channel maps a field through its scale or paints one value, not both; write one of them',
              ]
            : []),
          ...scaleProblems(color.scale),
          ...legendProblems(color.legend),
          ...Object.keys(color)
            .filter(key => !CHANNEL_MEMBERS.includes(key))
            .map(
              key => `encoding.color.${key} is not a member of a color channel`,
            ),
        ]
}

function describeOp({ op, field }: Record<string, unknown>) {
  return `{ op: ${JSON.stringify(op)}${typeof field === 'string' ? `, field: ${JSON.stringify(field)}` : ''} }`
}

interface OpReading {
  ops: readonly string[]
  /** what a count counts */
  noun: string
  example: string
  fieldProblems: (op: unknown, field: unknown, where: string) => string[]
}

const TRACK_READING: OpReading = {
  ops: LOOKUP_OPS,
  noun: 'features',
  example: "{ op: 'max', field: 'INFO.AF', as: 'af' }",
  fieldProblems: (_op, field, where) =>
    field === undefined || isFeatureFieldName(field)
      ? []
      : [
          `${where}.field is a field name such as INFO.AF, not a jexl: expression`,
        ],
}

const MSA_READING: OpReading = {
  ops: MSA_OPS,
  noun: 'features',
  example: "{ op: 'smallest', field: 'accession', as: 'domain' }",
  fieldProblems: (_op, field, where) => msaFieldProblems(field, where),
}

function sourceReading(source: LookupSource): OpReading {
  return {
    ops: LOOKUP_OPS,
    noun: 'records',
    example: "{ op: 'distinct', field: 'substitution', as: 'variants' }",
    fieldProblems: (op, field, where) =>
      sourceFieldProblems(source, op, field, where),
  }
}

function aggregateProblems(
  aggregate: unknown,
  where: string,
  reading: OpReading,
) {
  return !isRecord(aggregate)
    ? [`${where} is an object, such as ${reading.example}`]
    : [
        ...(!reading.ops.some(op => op === aggregate.op)
          ? [
              `${where}.op is one of ${reading.ops.join(', ')}, not ${JSON.stringify(aggregate.op)}`,
            ]
          : aggregate.op === 'count' && aggregate.field !== undefined
            ? [
                `${where}.field is refused: count counts ${reading.noun} and reads none`,
              ]
            : aggregate.op === 'distinct' && aggregate.field === undefined
              ? [
                  `${where} is { op: "distinct" } with no field: name the field whose distinct values it counts`,
                ]
              : reading.fieldProblems(aggregate.op, aggregate.field, where)),
        ...(aggregate.as === undefined
          ? [
              `${where} is ${describeOp(aggregate)} with no as: name the column it makes, such as ${reading.example}`,
            ]
          : typeof aggregate.as === 'string' && aggregate.as !== ''
            ? []
            : [`${where}.as is a column name`]),
      ]
}

function opsProblems(
  step: Record<string, unknown>,
  where: string,
  reading: OpReading,
) {
  return Array.isArray(step.ops) && step.ops.length > 0
    ? step.ops.flatMap((aggregate, j) =>
        aggregateProblems(aggregate, `${where}.ops[${j}]`, reading),
      )
    : [`${where}.ops is a list of reductions, such as [${reading.example}]`]
}

const STEP_MEMBERS = {
  track: { step: ['type', 'from', 'ops'], from: ['trackId', 'filter'] },
  source: { step: ['type', 'from', 'ops'], from: ['source', 'filter'] },
  map: { step: ['type', 'from', 'as', 'default'], from: ['values', 'key'] },
  rows: {
    step: ['type', 'from', 'fields', 'default'],
    from: ['values', 'key'],
  },
}

const STEP_KINDS = {
  track: 'a lookup of a genome track',
  source: 'a lookup of a named source',
  map: 'a lookup of values keyed by residue',
  rows: 'a lookup of rows of values',
}

function unreadProblems(
  kind: keyof typeof STEP_MEMBERS,
  step: Record<string, unknown>,
  from: Record<string, unknown>,
  where: string,
) {
  return [
    ...Object.keys(step)
      .filter(key => !STEP_MEMBERS[kind].step.includes(key))
      .map(key =>
        kind === 'map' && key === 'fields'
          ? `${where}.fields is not a member of ${STEP_KINDS[kind]}; \`as\` names its one column, or give rows for several`
          : `${where}.${key} is not a member of ${STEP_KINDS[kind]}`,
      ),
    ...Object.keys(from)
      .filter(key => !STEP_MEMBERS[kind].from.includes(key))
      .map(
        key => `${where}.from.${key} is not a member of ${STEP_KINDS[kind]}`,
      ),
  ]
}

function isRow(row: unknown, bySite: boolean) {
  return (
    isRecord(row) &&
    Object.values(row).every(isResidueValue) &&
    (bySite
      ? isSite(row.site) &&
        (row.structure === undefined ||
          (Number.isInteger(row.structure) && Number(row.structure) >= 0))
      : Number.isInteger(row.position) && Number(row.position) >= 1)
  )
}

function isSite(site: unknown) {
  return typeof site === 'string' && siteKeyOf(site) !== undefined
}

function valuesProblems(
  step: Record<string, unknown>,
  from: Record<string, unknown>,
  where: string,
) {
  const { values } = from
  const bySite = from.key === 'site'
  // values that read by site, short of the key that says so
  const unkeyed =
    from.key === undefined &&
    (Array.isArray(values)
      ? values.some(row => isRow(row, true))
      : isRecord(values) && Object.keys(values).some(isSite))
      ? '; values keyed by site take from.key "site"'
      : ''
  return [
    ...(from.key === undefined || VALUES_KEYS.some(key => key === from.key)
      ? []
      : [
          `${where}.from.key is ${VALUES_KEYS.map(key => JSON.stringify(key)).join(' or ')}, not ${JSON.stringify(from.key)}`,
        ]),
    ...(step.default === undefined || isResidueValue(step.default)
      ? []
      : [`${where}.default is a number or a name`]),
    ...(Array.isArray(values)
      ? [
          ...unreadProblems('rows', step, from, where),
          ...(Array.isArray(step.fields) &&
          step.fields.length > 0 &&
          step.fields.every(f => typeof f === 'string' && f !== '')
            ? []
            : [`${where}.fields is a list of column names`]),
          ...(bySite &&
          Array.isArray(step.fields) &&
          step.fields.includes('site')
            ? [
                `${where}.fields names site, the key of its rows; give the column another name`,
              ]
            : []),
          ...(values.every(row => isRow(row, bySite))
            ? []
            : [
                bySite
                  ? `${where}.from.values is a list of rows of numbers or names, each with a site such as A:248 and, off the first structure, its structure's 0-based index`
                  : `${where}.from.values is a list of rows of numbers or names, each with a 1-based position${unkeyed}`,
              ]),
        ]
      : isRecord(values)
        ? [
            ...unreadProblems('map', step, from, where),
            ...(step.as === undefined ||
            (typeof step.as === 'string' && step.as !== '')
              ? []
              : [`${where}.as is a column name`]),
            ...(Object.entries(values).every(
              ([key, v]) =>
                (bySite ? isSite(key) : isPosition(key)) && isResidueValue(v),
            )
              ? []
              : [
                  bySite
                    ? `${where}.from.values is numbers or names keyed by site, a residue such as A:248`
                    : `${where}.from.values is numbers or names keyed by 1-based transcript position${unkeyed}`,
                ]),
          ]
        : [
            `${where}.from.values is values keyed by position or site, or rows`,
          ]),
  ]
}

function stepProblems(step: unknown, i: number) {
  const where = `transform[${i}]`
  return !isRecord(step) || step.type !== 'lookup' || !isRecord(step.from)
    ? [`${where} is a lookup step, { type: 'lookup', from, ops or fields }`]
    : step.from.trackId !== undefined
      ? [
          ...unreadProblems('track', step, step.from, where),
          ...(typeof step.from.trackId === 'string' && step.from.trackId !== ''
            ? []
            : [`${where}.from.trackId is a track id`]),
          ...(step.from.filter === undefined
            ? []
            : featureFilterProblems(step.from.filter, `${where}.from.filter`)),
          ...opsProblems(step, where, TRACK_READING),
        ]
      : step.from.source === MSA_SOURCE
        ? [
            ...unreadProblems('source', step, step.from, where),
            ...msaFilterProblems(step.from.filter, `${where}.from.filter`),
            ...opsProblems(step, where, MSA_READING),
          ]
        : step.from.source !== undefined
          ? [
              ...unreadProblems('source', step, step.from, where),
              ...(isLookupSource(step.from.source)
                ? [
                    ...sourceFilterProblems(
                      step.from.source,
                      step.from.filter,
                      `${where}.from.filter`,
                    ),
                    ...opsProblems(
                      step,
                      where,
                      sourceReading(step.from.source),
                    ),
                  ]
                : [
                    `${where}.from.source is one of ${[...LOOKUP_SOURCE_NAMES, MSA_SOURCE].join(', ')}, not ${JSON.stringify(step.from.source)}`,
                  ]),
            ]
          : valuesProblems(step, step.from, where)
}

export function columnNamesOf(transform: unknown) {
  return Array.isArray(transform)
    ? transform.flatMap(stepColumns).filter(name => name !== '')
    : []
}

function countColumns(step: unknown) {
  return isRecord(step) && Array.isArray(step.ops)
    ? step.ops.flatMap(op =>
        isRecord(op) &&
        (op.op === 'count' || op.op === 'distinct') &&
        typeof op.as === 'string'
          ? [
              {
                name: op.as,
                op: op.op,
                named: isRecord(step.from) && step.from.source !== undefined,
              },
            ]
          : [],
      )
    : []
}

/**
 * The columns `valid` misleads on, each with why: a values lookup's
 * `default` gives every residue a value, and a count or a distinct reads 0
 * where no feature falls, so `valid` there tells only whether a residue
 * aligns.
 */
export function valuedColumnsOf(transform: unknown) {
  const steps: unknown[] = Array.isArray(transform) ? transform : []
  return Object.fromEntries([
    ...steps.flatMap(step =>
      isRecord(step) && step.default !== undefined
        ? stepColumns(step)
            .filter(name => name !== '')
            .map(name => [
              name,
              `the default of the lookup making ${name} gives every residue a value; leave the default out to test the residues the lookup leaves out`,
            ])
        : [],
    ),
    ...steps.flatMap(step =>
      countColumns(step).map(({ name, op, named }) => [
        name,
        named
          ? `a ${op} reads 0 where no record passes, so valid tells only whether a residue is placed; test equal: 0 for the residues with none`
          : `a ${op} reads 0 where no feature falls, so valid tells only whether a residue aligns to the transcript; test equal: 0 for the residues with no feature`,
      ]),
    ),
  ])
}

function stepColumns(step: unknown) {
  const ops = isRecord(step) && Array.isArray(step.ops) ? step.ops : []
  const fields = isRecord(step) && Array.isArray(step.fields) ? step.fields : []
  const compact =
    isRecord(step) && isRecord(step.from) && isRecord(step.from.values)
  return [
    ...ops.map(op => (isRecord(op) && typeof op.as === 'string' ? op.as : '')),
    ...(compact ? [] : fields.filter(field => typeof field === 'string')),
    ...(compact
      ? [typeof step.as === 'string' ? step.as : DEFAULT_VALUES_COLUMN]
      : []),
  ]
}

function shadowProblems(steps: readonly unknown[]) {
  return steps.flatMap((step, i) =>
    stepColumns(step).flatMap(name =>
      isProteinField(name)
        ? [
            `transform[${i}] names a column ${name}, the view's own field (${PROTEIN_FIELDS[name].label}); give it another name with \`as\` or \`fields\``,
          ]
        : [],
    ),
  )
}

function duplicateProblems(steps: readonly unknown[]) {
  const givenBy = new Map<string, number>()
  const problems: string[] = []
  steps.forEach((step, i) => {
    for (const name of stepColumns(step).filter(column => column !== '')) {
      const first = givenBy.get(name)
      if (first === undefined) {
        givenBy.set(name, i)
      } else {
        problems.push(
          first === i
            ? `transform[${i}] gives the column ${name} twice; give one of them another name with \`as\` or \`fields\``
            : `transform[${i}] gives the column ${name}, which transform[${first}] already gives; give one of them another name with \`as\` or \`fields\``,
        )
      }
    }
  })
  return problems
}

/** Malformed input, one line each; empty when the view can paint it. */
export function settingRefusals(setting: {
  encoding?: unknown
  transform?: unknown
}) {
  const { encoding, transform } = setting
  return [
    ...(encoding === undefined
      ? []
      : !isRecord(encoding)
        ? ['encoding is an object, such as { color: { field: "plddt" } }']
        : [
            ...Object.keys(encoding)
              .filter(channel => channel !== 'color')
              .map(
                channel =>
                  `encoding.${channel} is not a channel the protein view reads; it reads color`,
              ),
            ...channelProblems(encoding.color),
          ]),
    ...(transform === undefined
      ? []
      : Array.isArray(transform)
        ? [
            ...transform.flatMap(stepProblems),
            ...shadowProblems(transform),
            ...duplicateProblems(transform),
          ]
        : ['transform is a list of lookup steps']),
  ]
}

function isColorSetting(setting: {
  encoding?: unknown
  transform?: unknown
}): setting is Partial<ColorSetting> {
  return settingRefusals(setting).length === 0
}

function refused(setting: object): never {
  throw new Error(settingRefusals(setting).join('; '))
}

export function checkedColorSetting(setting: {
  encoding?: unknown
  transform?: unknown
}): ColorSetting {
  return isColorSetting(setting)
    ? { encoding: setting.encoding ?? {}, transform: setting.transform ?? [] }
    : refused(setting)
}

export function colorNotices(setting: ColorSetting, presets: FieldPresets) {
  const color = setting.encoding.color
  const field = color?.field
  const columns = lookupColumns(setting.transform).map(c => c.name)
  return color
    ? [
        ...(field === undefined ||
        isProteinField(field) ||
        columns.includes(field)
          ? []
          : [
              `encoding.color.field: "${field}" is none of the view's fields (${[...Object.keys(PROTEIN_FIELDS), ...Object.keys(SOURCE_COLORS)].join(', ')})${columns.length > 0 ? ` and no lookup column (${columns.join(', ')})` : ''}, so nothing is colored by it`,
            ]),
        ...hostColorNotices(color, presetsUnderScheme(color, presets)),
      ]
    : []
}

/** One line for each lookup with rows on a structure the view has not got,
 * which nothing draws. */
export function missingStructureNotices(
  transform: readonly LookupStep[],
  count: number,
) {
  return transform.flatMap((step, i) => {
    const missing =
      isValuesLookup(step) && isKeyedBySite(step) && 'fields' in step
        ? [...new Set(step.from.values.map(rowStructure))].filter(
            index => index >= count,
          )
        : []
    return missing.length > 0
      ? [
          `transform[${i}] gives values on structures[${missing.join('], structures[')}], and the view has ${count} structure${count === 1 ? '' : 's'}`,
        ]
      : []
  })
}
