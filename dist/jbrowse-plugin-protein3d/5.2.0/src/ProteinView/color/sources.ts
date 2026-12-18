import { isRecord } from '../../LaunchProteinView/utils/isRecord'
import { CLINVAR_CATEGORIES } from '../clinVar'
import { featureFilterLabel, isFeatureFieldName } from '../featureFields'
import { predicateListProblems } from '../fieldPredicates'
import { UNIPROT_FEATURE_TYPES } from '../uniprotFeatureTypes'

import type { FieldPreset } from '../../vendor/jbrowse-color/colorScale'
import type { FeatureFilter } from '../featureFields'
import type { PredicateGrammar } from '../fieldPredicates'
import type {
  LookupAggregate,
  MsaAggregate,
  MsaLookup,
  SourceLookup,
} from './setting'

export const LOOKUP_SOURCE_NAMES = [
  'clinvar',
  'alphaMissense',
  'uniprot',
] as const

export const MSA_SOURCE = 'msa'

export type LookupSource = (typeof LOOKUP_SOURCE_NAMES)[number]

export function isLookupSource(source: unknown): source is LookupSource {
  return LOOKUP_SOURCE_NAMES.some(name => name === source)
}

/** The classes AlphaFold DB's substitutions CSV writes, as it spells them. */
export const AM_CLASSES = ['LPath', 'Amb', 'LBen'] as const

interface SourceField {
  kind: 'number' | 'string'
  values?: readonly string[]
}

interface SourceSpec {
  name: string
  fields: Readonly<Record<string, SourceField>>
  example: string
}

/**
 * The record fields each named source yields: ClinVar one record per missense
 * substitution placed on the transcript, AlphaMissense one per substitution
 * of the UniProt entry, UniProt one per residue each of the entry's features
 * covers.
 */
const LOOKUP_SOURCES: Record<LookupSource, SourceSpec> = {
  clinvar: {
    name: 'ClinVar',
    fields: {
      category: { kind: 'string', values: CLINVAR_CATEGORIES },
      substitution: { kind: 'string' },
    },
    example: "{ field: 'category', equal: 'pathogenic' }",
  },
  alphaMissense: {
    name: 'AlphaMissense',
    fields: {
      score: { kind: 'number' },
      am_class: { kind: 'string', values: AM_CLASSES },
      substitution: { kind: 'string' },
    },
    example: "{ field: 'am_class', equal: 'LPath' }",
  },
  uniprot: {
    name: 'UniProt',
    fields: {
      type: { kind: 'string', values: UNIPROT_FEATURE_TYPES },
      description: { kind: 'string' },
    },
    example: "{ field: 'type', equal: 'Active site' }",
  },
}

export function sourceName(source: LookupSource) {
  return LOOKUP_SOURCES[source].name
}

function sourceField(source: LookupSource, field: unknown) {
  return Object.entries(LOOKUP_SOURCES[source].fields).find(
    ([name]) => name === field,
  )?.[1]
}

function fieldsMessage(source: LookupSource) {
  const { name, fields } = LOOKUP_SOURCES[source]
  return `a field of ${name}'s records (${Object.keys(fields).join(', ')})`
}

function grammarOf(source: LookupSource): PredicateGrammar {
  const { name, example } = LOOKUP_SOURCES[source]
  return {
    kindOf: field => sourceField(source, field)?.kind,
    alwaysValued: field => `every ${name} record has a ${field}`,
    fields: fieldsMessage(source),
    example,
  }
}

function closedValueProblems(
  { name, fields }: SourceSpec,
  predicate: unknown,
  where: string,
) {
  const { field, equal, oneOf, noneOf } = isRecord(predicate) ? predicate : {}
  const values = Object.entries(fields).find(([f]) => f === field)?.[1].values
  const listed: unknown[] = [
    ...(equal === undefined ? [] : [equal]),
    ...(Array.isArray(oneOf) ? oneOf : []),
    ...(Array.isArray(noneOf) ? noneOf : []),
  ]
  const unknown = listed.filter(v => !values?.some(value => value === v))
  return values && unknown.length > 0
    ? [
        `${where} tests ${String(field)} for ${unknown.map(v => JSON.stringify(v)).join(', ')}, which ${name} never writes; it takes ${values.join(', ')}`,
      ]
    : []
}

/** What is wrong with a named source's `filter`, one line each. */
export function sourceFilterProblems(
  source: LookupSource,
  filter: unknown,
  where: string,
) {
  const problems = predicateListProblems(filter, where, grammarOf(source))
  return problems.length > 0 || !Array.isArray(filter)
    ? problems
    : filter.flatMap((predicate, i) =>
        closedValueProblems(
          LOOKUP_SOURCES[source],
          predicate,
          `${where}[${i}]`,
        ),
      )
}

/**
 * The fields of the connected alignment's features: its own three, and any
 * other a mark of the alignment reads, such as `type`, which its features
 * carry as names.
 */
const MSA_SPEC: SourceSpec = {
  name: 'the connected alignment',
  fields: {
    accession: { kind: 'string' },
    name: { kind: 'string' },
    kind: { kind: 'string', values: ['domain', 'site'] },
  },
  example: "{ field: 'kind', equal: 'site' }",
}

const MSA_FIELDS = `a field of the connected alignment's features (${Object.keys(MSA_SPEC.fields).join(', ')}, or one its marks read)`

const MSA_GRAMMAR: PredicateGrammar = {
  kindOf: field => (isFeatureFieldName(field) ? 'string' : undefined),
  alwaysValued: field =>
    Object.hasOwn(MSA_SPEC.fields, field)
      ? `every feature of the connected alignment has a ${field}`
      : undefined,
  fields: MSA_FIELDS,
  example: MSA_SPEC.example,
}

/** What is wrong with an `msa` lookup's `filter`, one line each. */
export function msaFilterProblems(filter: unknown, where: string) {
  const problems = predicateListProblems(filter, where, MSA_GRAMMAR)
  return problems.length > 0 || !Array.isArray(filter)
    ? problems
    : filter.flatMap((predicate, i) =>
        closedValueProblems(MSA_SPEC, predicate, `${where}[${i}]`),
      )
}

/** What is wrong with the feature field an `msa` lookup's op reads. */
export function msaFieldProblems(field: unknown, where: string) {
  return field === undefined
    ? [
        `${where} is { op: "smallest" } with no field: name the feature field it reads, such as accession`,
      ]
    : isFeatureFieldName(field)
      ? []
      : [`${where}.field is ${MSA_FIELDS}, not ${JSON.stringify(field)}`]
}

const SCORE_OPS = ['mean', 'max', 'min']

/** What is wrong with the field an op of a named source reads. */
export function sourceFieldProblems(
  source: LookupSource,
  op: unknown,
  field: unknown,
  where: string,
) {
  const { name, fields } = LOOKUP_SOURCES[source]
  const numbers = Object.keys(fields).filter(f => fields[f]?.kind === 'number')
  const reads = sourceField(source, field)
  return field === undefined
    ? SCORE_OPS.includes(String(op))
      ? [
          numbers.length > 0
            ? `${where} is { op: ${JSON.stringify(op)} } with no field: name the number it reads (${numbers.join(', ')})`
            : `${where}.op is ${String(op)}, but ${name}'s records carry no number; count them with count, or their values with distinct`,
        ]
      : []
    : !reads
      ? [
          `${where}.field is ${fieldsMessage(source)}, not ${JSON.stringify(field)}`,
        ]
      : reads.kind === 'string' && SCORE_OPS.includes(String(op))
        ? [
            `${where}.op ${String(op)} reads a number, and ${String(field)} is a name; count its values with distinct`,
          ]
        : []
}

const AM_SCORE_SCALE: FieldPreset['scale'] = {
  type: 'linear',
  domainMin: 0,
  domainMax: 1,
  domainMid: 0.5,
  range: ['#2c7bb6', '#ffffff', '#d7191c'],
  names: ['Likely benign', 'Likely pathogenic'],
}

function alignmentLayer(kind: 'domain' | 'site', as: string): MsaLookup {
  return {
    type: 'lookup',
    from: { source: MSA_SOURCE, filter: [{ field: 'kind', equal: kind }] },
    ops: [{ op: 'smallest', field: 'accession', as }],
  }
}

/**
 * The colors read by name, each a lookup of a source and the scale and title
 * the field had before it was one: a bare `{ field }` naming one lifts to its
 * step (`expandedColor`). The alignment's two layers read its features by
 * `kind`, each residue taking the accession of the smallest one over it; the
 * alignment's own colors for them come with the connected view
 * (`msaPreset`).
 */
export const SOURCE_COLORS = {
  alphaMissense: {
    label: 'AlphaMissense pathogenicity',
    step: {
      type: 'lookup',
      from: { source: 'alphaMissense' },
      ops: [{ op: 'mean', field: 'score', as: 'alphaMissense' }],
    },
    preset: {
      scale: AM_SCORE_SCALE,
      legend: { title: 'AlphaMissense pathogenicity' },
    },
  },
  clinvarPathogenicCount: {
    label: 'ClinVar pathogenic variants',
    step: {
      type: 'lookup',
      from: {
        source: 'clinvar',
        filter: [
          { field: 'category', oneOf: ['pathogenic', 'likely pathogenic'] },
        ],
      },
      ops: [
        { op: 'distinct', field: 'substitution', as: 'clinvarPathogenicCount' },
      ],
    },
    preset: {
      scale: {
        type: 'threshold',
        domain: ['1', '2', '3', '4'],
        range: ['#fee5d9', '#fcae91', '#fb6a4a', '#de2d26', '#a50f15'],
        names: ['0', '1', '2', '3', '4 or more'],
      },
      legend: { title: 'ClinVar pathogenic variants' },
    },
  },
  uniprotVariantCount: {
    label: 'UniProt natural variants',
    step: {
      type: 'lookup',
      from: {
        source: 'uniprot',
        filter: [{ field: 'type', equal: 'Natural variant' }],
      },
      ops: [{ op: 'count', as: 'uniprotVariantCount' }],
    },
    preset: {
      scale: {
        type: 'threshold',
        domain: ['1', '2', '5', '10'],
        range: ['#f2f0f7', '#cbc9e2', '#9e9ac8', '#756bb1', '#54278f'],
        names: ['0', '1', '2 to 4', '5 to 9', '10 or more'],
      },
      legend: { title: 'UniProt natural variants' },
    },
  },
  alignmentDomain: {
    label: 'Domains from the alignment',
    step: alignmentLayer('domain', 'alignmentDomain'),
    preset: {
      scale: { type: 'ordinal' },
      legend: { title: 'Domains from the alignment' },
    },
  },
  alignmentSite: {
    label: 'Sites from the alignment',
    step: alignmentLayer('site', 'alignmentSite'),
    preset: {
      scale: { type: 'ordinal' },
      legend: { title: 'Sites from the alignment' },
    },
  },
} satisfies Record<
  string,
  { label: string; step: SourceLookup | MsaLookup; preset: FieldPreset }
>

export type SourceColorField = keyof typeof SOURCE_COLORS

export function isSourceColor(field: unknown): field is SourceColorField {
  return typeof field === 'string' && Object.hasOwn(SOURCE_COLORS, field)
}

function filterKey(filter: FeatureFilter | undefined) {
  return JSON.stringify(filter ?? [])
}

function readsAs(
  step: SourceLookup | MsaLookup,
  aggregate: LookupAggregate | MsaAggregate,
  named: SourceLookup | MsaLookup,
) {
  const [op] = named.ops
  return (
    step.from.source === named.from.source &&
    filterKey(step.from.filter) === filterKey(named.from.filter) &&
    aggregate.op === op?.op &&
    aggregate.field === op.field
  )
}

/**
 * A source column's preset: the named color's where it reads what that one
 * does, else titled by what it reads, AlphaMissense's score on its own scale.
 */
export function sourcePreset(
  step: SourceLookup,
  aggregate: LookupAggregate,
): FieldPreset {
  const named = Object.values(SOURCE_COLORS).find(color =>
    readsAs(step, aggregate, color.step),
  )
  const { op, field } = aggregate
  const reads =
    op === 'count'
      ? 'records'
      : op === 'distinct'
        ? `distinct ${field}`
        : `${op} ${field}`
  const where = step.from.filter?.length
    ? ` where ${featureFilterLabel(step.from.filter)}`
    : ''
  return (
    named?.preset ?? {
      scale:
        step.from.source === 'alphaMissense' &&
        field === 'score' &&
        SCORE_OPS.includes(op)
          ? AM_SCORE_SCALE
          : { type: 'linear' },
      legend: {
        title: `${sourceName(step.from.source)} (${reads} per residue${where})`,
      },
    }
  )
}

/** An ordinal scale the connected alignment deals, and its key's title. */
export interface AlignmentScale {
  scale: {
    domain: readonly string[]
    range: readonly string[]
    names: readonly string[]
  }
  title?: string
}

/**
 * An `msa` column's preset: an ordinal scale in the colors the alignment
 * deals the field it reads, titled as the named color reading the same, else
 * as the alignment's key titles the field.
 */
export function msaPreset(
  step: MsaLookup,
  aggregate: MsaAggregate,
  alignmentScale: (field: string) => AlignmentScale | undefined,
): FieldPreset {
  const named = Object.values(SOURCE_COLORS).find(color =>
    readsAs(step, aggregate, color.step),
  )
  const dealt = alignmentScale(aggregate.field)
  const where = step.from.filter?.length
    ? ` where ${featureFilterLabel(step.from.filter)}`
    : ''
  return {
    scale: { type: 'ordinal', ...dealt?.scale },
    legend: {
      title:
        named?.preset.legend.title ??
        `${dealt?.title ?? aggregate.field} from the alignment${where}`,
    },
  }
}
