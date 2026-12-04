import { readGraphSpec } from '@jbrowse/bandage-core/grammar/read'
import { getSnapshot } from '@jbrowse/mobx-state-tree'

import { withSamples } from './specPath'
import { isRecord } from '../isRecord'

import type { AnyConfigurationModel } from '@jbrowse/core/configuration'

// The display's slots that are the graph spec's keys, which nest as it does
export const SPEC_SLOTS = [
  'layout',
  'transform',
  'data',
  'nodes',
  'links',
  'deletions',
  'bubbles',
  'paths',
  'ends',
  'strip',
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

// A config snapshot as the spec spells it: a width range's px, which a slot
// holds as strings, as numbers, and an empty string or object left out
function specValue(value: unknown): unknown {
  return Array.isArray(value)
    ? value.length > 0 && value.every(isNumeric)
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
    const read = specValue(member)
    return read === undefined ? [] : [[key, read] as const]
  })
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

// The spec a display's config states: its slots as written, each at its
// default left out, read through core's reader beside `samples`, the sample
// table the track's adapter reads, whose columns a facet may name. A slot the
// reader refuses is left out and its problems named.
export function configSpec(conf: AnyConfigurationModel, samples?: string) {
  const snapshot: unknown = getSnapshot(conf)
  const slots = SPEC_SLOTS.flatMap(slot => {
    const value = isRecord(snapshot) ? specValue(snapshot[slot]) : undefined
    return value === undefined ? [] : [[slot, value] as const]
  })
  const reads = slots.map(([slot, value]) => ({
    slot,
    value,
    problems:
      readGraphSpec(withSamples({ [slot]: value }, samples)).problems ?? [],
  }))
  const stated = withSamples(
    Object.fromEntries(
      reads.flatMap(({ slot, value, problems }) =>
        problems.length > 0 ? [] : [[slot, value]],
      ),
    ),
    samples,
  )
  const whole = readGraphSpec(stated)
  return {
    spec: whole.spec ?? {},
    problems: [
      ...reads.flatMap(read => read.problems),
      ...(whole.problems ?? []),
    ],
  }
}
