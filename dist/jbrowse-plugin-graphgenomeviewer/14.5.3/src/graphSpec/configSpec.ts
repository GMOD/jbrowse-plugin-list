import { readGraphSpec, specPaths } from '@jbrowse/bandage-core/grammar/read'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { isArray, isRecord } from '../isRecord'
import { geneColorIn, withGeneColor, withSamples } from './specPath'

import type { Problem } from '@jbrowse/bandage-core/grammar/read'
import type { GraphSpec } from '@jbrowse/bandage-core/grammar/spec'
import type { AnyConfigurationModel } from '@jbrowse/core/configuration'

// The display's slots that are the graph spec's keys, which nest as it does
const SPEC_SLOTS = [
  'layout',
  'resolve',
  'transform',
  'data',
  'nodes',
  'links',
  'deletions',
  'bubbles',
  'paths',
  'ends',
  'strip',
  'axis',
  'genes',
  'repeats',
  'sites',
  'threads',
  'tubes',
  'walks',
  'rows',
  'labels',
  'facet',
  'legend',
  'hover',
  'extent',
  'frame',
  'height',
  'heightMode',
  'growMaxHeight',
] as const

const isNumeric = (value: unknown) =>
  typeof value === 'string' && value !== '' && Number.isFinite(Number(value))

// The lists of a scale, whose numbers a slot holds as strings. Any other list
// is names, which stay strings where they are all digits, as 1001 Genomes'
// accessions are
const SCALE_LISTS = new Set(['range', 'domain'])

// A config snapshot as the spec spells it: a scale's px and cuts as numbers,
// and an empty string or object left out
function specValue(value: unknown, key: string): unknown {
  return Array.isArray(value)
    ? SCALE_LISTS.has(key) && value.length > 0 && value.every(isNumeric)
      ? value.map(Number)
      : value
    : isRecord(value)
      ? specObject(value)
      : value === ''
        ? undefined
        : value
}

function specObject(value: Record<string, unknown>) {
  const entries = Object.entries(value).flatMap(([key, member]) => {
    const read = specValue(member, key)
    return read === undefined ? [] : [[key, read] as const]
  })
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

const LEAVES = new Set(specPaths().map(({ path }) => path))

const isLeaf = (path: string) => LEAVES.has(path.replaceAll(/\[\d+\]/g, '[]'))

// A value's members under the paths core's reader names, a leaf (a list, a
// pair or a map among them) holding none
function members(value: unknown, path: string) {
  return isLeaf(path)
    ? []
    : isArray(value)
      ? value.map((item, i) => [String(i), `${path}[${i}]`, item] as const)
      : isRecord(value)
        ? Object.entries(value).map(
            ([key, item]) =>
              [key, path ? `${path}.${key}` : key, item] as const,
          )
        : []
}

// The narrowest member of `value` at or around a problem's path: that member,
// the leaf it sits in, or the object a missing key would sit in
function heldAt(value: unknown, path: string, held = ''): string {
  const inner = members(value, held).find(
    ([, member]) =>
      path === member ||
      path.startsWith(`${member}.`) ||
      path.startsWith(`${member}[`),
  )
  return inner ? heldAt(inner[2], path, inner[1]) : held
}

// `value` less the members at `gone`, and any object or list they empty
function without(
  value: unknown,
  gone: ReadonlySet<string>,
  path = '',
): unknown {
  const all = members(value, path)
  const kept = all.flatMap(([key, member, item]) => {
    const rest = without(item, gone, member)
    return rest === undefined ? [] : [[key, rest] as const]
  })
  return gone.has(path)
    ? undefined
    : all.length === 0
      ? value
      : kept.length === 0
        ? undefined
        : isArray(value)
          ? kept.map(([, item]) => item)
          : Object.fromEntries(kept)
}

// Read again less each refused member until the reader takes what is left;
// a required key's problem at a path already named is the echo of its removal
export function readKept(
  stated: unknown,
  samples?: string,
  named: readonly Problem[] = [],
): { spec: GraphSpec; problems: readonly Problem[] } {
  const read = readGraphSpec(withSamples(stated, samples) ?? {})
  return read.spec
    ? { spec: read.spec, problems: named }
    : readKept(
        without(
          stated,
          new Set(read.problems.map(({ path }) => heldAt(stated, path))),
        ),
        samples,
        [
          ...named,
          ...read.problems.filter(
            ({ path, message }) =>
              message !== 'is required' ||
              named.every(problem => problem.path !== path),
          ),
        ],
      )
}

// The spec a display's config states: its slots as written, each at its
// default left out, read through core's reader beside `samples`, the sample
// table the track's adapter reads, whose columns a facet may name. A key the
// reader refuses is left out, and its problem named.
export function configSpec(conf: AnyConfigurationModel, samples?: string) {
  const snapshot: unknown = getSnapshot(conf)
  const stated = Object.fromEntries(
    SPEC_SLOTS.flatMap(slot => {
      const value = isRecord(snapshot)
        ? specValue(snapshot[slot], slot)
        : undefined
      return value === undefined ? [] : [[slot, value] as const]
    }),
  )
  const read = readKept(withGeneColor(stated, undefined), samples)
  return { ...read, spec: withGeneColor(read.spec, geneColorIn(snapshot)) }
}
