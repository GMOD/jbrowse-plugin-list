import { graphSpecOf as coreSpecOf } from '@jbrowse/bandage-core/grammar/read'
import { FACET_BY, TUBE_FIELDS } from '@jbrowse/bandage-core/grammar/spec'
import {
  colorConfigSchema,
  colorSnapshotOf,
} from '@jbrowse/display-kit/colorConfigSchema'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { isRecord } from '../isRecord'

import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'

// A setting's place in the spec, as `['layout', 'quality']`: the same path a
// track display's config writes, since its slots nest as the spec does
export type SpecPath = readonly string[]

export function specAt(spec: unknown, path: SpecPath): unknown {
  const [head, ...rest] = path
  return head === undefined
    ? spec
    : isRecord(spec)
      ? specAt(spec[head], rest)
      : undefined
}

const isEmpty = (value: unknown) =>
  isRecord(value) && !Array.isArray(value) && Object.keys(value).length === 0

// `value` at `path`, an object left empty by an unset dropped with it
function withValueAt(
  held: unknown,
  path: SpecPath,
  value: unknown,
): Record<string, unknown> | undefined {
  const [head, ...rest] = path
  const own = isRecord(held) && !Array.isArray(held) ? held : {}
  const next =
    head === undefined
      ? undefined
      : rest.length > 0
        ? withValueAt(own[head], rest, value)
        : value
  const { [head ?? '']: _was, ...others } = own
  const out =
    head === undefined || next === undefined || isEmpty(next)
      ? others
      : { ...others, [head]: next }
  return isEmpty(out) ? undefined : out
}

// The genes' colour is a gene track's own `encoding.color`, read by that
// track's schema: core's reader refuses its colour names, schemes and callbacks
const GENE_COLOR = ['genes', 'encoding', 'color'] as const

export const geneColorIn = (spec: unknown) => specAt(spec, GENE_COLOR)

export const withGeneColor = (spec: unknown, color: unknown) =>
  (withValueAt(spec, GENE_COLOR, color) ?? {}) as GraphSpec

function geneColorNode(spec: unknown) {
  const color = geneColorIn(spec)
  return color === undefined
    ? undefined
    : colorConfigSchema.create(color as Record<string, unknown>)
}

export function graphSpecOf(stated: unknown) {
  const color = geneColorNode(stated)
  return withGeneColor(
    coreSpecOf(withGeneColor(stated, undefined)),
    color && getSnapshot(color),
  )
}

export function geneColorSetting(spec: GraphSpec) {
  const color = geneColorNode(spec)
  return color && colorSnapshotOf(color)
}

// A field that names a sample table's column, which the reader takes only
// beside the table
const namesColumn = (spec: unknown) => {
  const facet = specAt(spec, ['facet', 'field'])
  const tubes = specAt(spec, ['tubes', 'encoding', 'color', 'field'])
  return (
    (typeof facet === 'string' && !FACET_BY.some(f => f === facet)) ||
    (typeof tubes === 'string' && !TUBE_FIELDS.some(f => f === tubes))
  )
}

// The spec stating `samples` as its sample table, where a field names one of
// its columns and the spec states none
export function withSamples(spec: unknown, samples: string | undefined) {
  return samples && namesColumn(spec) && !specAt(spec, ['data', 'samples'])
    ? withValueAt(spec, ['data', 'samples'], { url: samples })
    : spec
}

// The spec with `value` written at `path`, or that setting unset where it is
// undefined, read back through core's reader so a write the grammar refuses
// throws naming the problem. A column of `samples`, the host's sample table,
// brings the table with it.
export function specWith(
  spec: GraphSpec,
  path: SpecPath,
  value: unknown,
  samples?: string,
) {
  return graphSpecOf(withSamples(withValueAt(spec, path, value), samples) ?? {})
}

// Whether `over` is laid down whole: a channel stating a field or a value, or a
// scale over a channel of one value, which has no field for the scale to map
const isWhole = (under: object, over: object) =>
  'field' in over || 'value' in over || ('scale' in over && 'value' in under)

// Each member `over` states laid over `under`, a channel or a list whole
export function overlaid(under: unknown, over: unknown): unknown {
  return isRecord(under) &&
    isRecord(over) &&
    !Array.isArray(under) &&
    !Array.isArray(over) &&
    !isWhole(under, over)
    ? Object.fromEntries(
        [...new Set([...Object.keys(under), ...Object.keys(over)])].map(key => [
          key,
          over[key] === undefined
            ? under[key]
            : overlaid(under[key], over[key]),
        ]),
      )
    : over === undefined
      ? under
      : over
}
