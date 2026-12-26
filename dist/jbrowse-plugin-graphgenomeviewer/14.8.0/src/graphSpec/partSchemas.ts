import { GRAPH_DEFAULTS } from '@jbrowse/bandage-core/grammar/defaults'
import { SCALE_TYPES, SCHEMES } from '@jbrowse/bandage-core/grammar/spec'
import { ConfigurationSchema, refuseOnWrite } from '@jbrowse/core/configuration'
import {
  colorChannelOptions,
  colorDescendingSlot,
  colorDomainEndsSlots,
  colorDomainSlot,
  colorInvalidSlot,
  colorLegendOptions,
  colorNamesSlot,
  colorRangeSlot,
  colorReverseSlot,
  colorScaleOptions,
  colorTitleSlot,
  colorUnknownSlot,
} from '@jbrowse/display-kit/colorConfigSchema'
import { types } from '@jbrowse/mobx-state-tree'

import { isArray, isRecord } from '../isRecord'

// What every part of the graph spec takes: a closed object, a plot setting
export const partOptions = { closed: true, plot: true } as const

export function shownSchema(name: string, description: string, show: boolean) {
  return ConfigurationSchema(
    name,
    { show: { type: 'boolean', defaultValue: show, description, plot: true } },
    partOptions,
  )
}

export function enumSlot<const T extends string>(
  name: string,
  values: readonly T[],
  description: string,
) {
  return {
    type: 'maybeStringEnum',
    model: types.enumeration(name, [...values]),
    description,
    plot: true,
  } as const
}

// Core's scale types and schemes, which display-kit's own lists leave out:
// `sqrt`, and the graph's ramps and walk families
function scaleTypeSlot(name: string, scales: readonly string[] = SCALE_TYPES) {
  return {
    type: enumSlot(
      `${name}Type`,
      scales,
      `${scales.join(', ')}; unset follows the field`,
    ),
  }
}

const schemeSlot = (name: string) => ({
  scheme: enumSlot(
    `${name}Scheme`,
    SCHEMES,
    "one of bandage-core's schemes: rainbow along the reference, wheel by load order, random, rank, depth and length, or a walk family, grey, blue, red, purple, green or orange",
  ),
})

// A colour channel on core's fields, with display-kit's slots and core's
// scale types and schemes
export function colorChannelSchema<const F extends string>(
  name: string,
  path: string,
  fields: readonly F[] | undefined,
  description: string,
  { invalid = true, namesInvalid = false } = {},
) {
  return ConfigurationSchema(
    name,
    {
      value: {
        type: 'maybeColor',
        description: 'a CSS colour every mark takes while no field is written',
      },
      field: fields
        ? enumSlot(`${name}Field`, fields, description)
        : {
            type: 'maybeString',
            description,
          },
      scale: ConfigurationSchema(
        `${name}Scale`,
        {
          ...scaleTypeSlot(`${name}Scale`),
          ...colorDomainSlot({}),
          ...colorRangeSlot({}),
          ...colorUnknownSlot,
          ...(invalid ? colorInvalidSlot : {}),
          ...colorNamesSlot,
          ...schemeSlot(`${name}Scale`),
          ...colorReverseSlot,
          domainMid: {
            type: 'maybeNumber',
            description: "the value a ramp's middle stop sits at",
          },
          ...colorDomainEndsSlots,
        },
        colorScaleOptions(`${path}.scale`),
      ),
      legend: ConfigurationSchema(
        `${name}Legend`,
        {
          ...colorTitleSlot,
          ...colorDescendingSlot,
          ...(namesInvalid
            ? {
                invalid: {
                  type: 'maybeString' as const,
                  description:
                    "the key's row for what the field has no value for",
                },
              }
            : {}),
        },
        colorLegendOptions,
      ),
    },
    colorChannelOptions(path, {}),
  )
}

const finite = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)

const isNames = (value: unknown) =>
  isArray(value) && value.every(name => typeof name === 'string' && name !== '')

const isOnly = (value: unknown) =>
  isRecord(value) && Object.keys(value).join() === 'only' && isNames(value.only)

// The ends of a linear scale through zero, which a slot holds as strings
const isZeroTo = (value: unknown): value is readonly unknown[] =>
  isArray(value) &&
  value.length === 2 &&
  value.every(end => end !== '' && Number.isFinite(Number(end))) &&
  Number(value[0]) === 0

// Core's bound on a value: the test, and what it takes
interface Bound {
  holds: (value: unknown) => boolean
  wants: string
}

export const BOUNDS = {
  width: {
    holds: (value: unknown) => finite(value) && value >= 0,
    wants: 'a number of 0 or more',
  },
  unit: {
    holds: (value: unknown) => finite(value) && value >= 0 && value <= 1,
    wants: 'a number from 0 to 1',
  },
  whole: {
    holds: (value: unknown) =>
      finite(value) && Number.isInteger(value) && value >= 0,
    wants: 'a whole number of 0 or more',
  },
  count: {
    holds: (value: unknown) =>
      finite(value) && Number.isInteger(value) && value >= 1,
    wants: 'a whole number of 1 or more',
  },
  domainEnds: {
    holds: (value: unknown) => isZeroTo(value) && Number(value[1]) > 0,
    wants: '0 then a number above 0',
  },
  rangeEnds: {
    holds: (value: unknown) => isZeroTo(value) && Number(value[1]) >= 0,
    wants: '0 then a number of 0 or more',
  },
  positive: {
    holds: (value: unknown) => finite(value) && value > 0,
    wants: 'a number above 0',
  },
  names: { holds: isNames, wants: 'a list of names' },
  frequencies: {
    holds: (value: unknown) =>
      isRecord(value) &&
      !isArray(value) &&
      Object.values(value).every(member => finite(member) && member >= 0),
    wants: 'an object whose values are each a number of 0 or more',
  },
  unabridged: {
    holds: (value: unknown) =>
      value === 'auto' ||
      value === 'all' ||
      value === 'none' ||
      isNames(value) ||
      isOnly(value),
    wants: '`auto`, `all`, `none`, a list of names or `{ only }` with a list',
  },
} satisfies Record<string, Bound>

const refused = (notice: string) => {
  refuseOnWrite(notice)
  return false
}

// A config object less each member its bound refuses: a write refuses it,
// and a config loading names it once and loads it unset
export function withoutRefused(
  name: string,
  bounds: Partial<Record<string, Bound>>,
) {
  // a write resetting the object hands no snapshot, whatever the type says
  return (snap: Record<string, unknown>) =>
    isRecord(snap) && !isArray(snap)
      ? Object.fromEntries(
          Object.entries(snap).filter(([key, value]) => {
            const bound = bounds[key]
            return (
              value === undefined ||
              !bound ||
              bound.holds(value) ||
              refused(
                `${name}.${key} takes ${bound.wants}, not ${JSON.stringify(value)}`,
              )
            )
          }),
        )
      : snap
}

// A number slot holding what `bound` holds
export const boundedSlot = (name: string, bound: Bound, description: string) =>
  ({
    type: 'maybeNumber',
    model: types.maybe(types.refinement(name, types.number, bound.holds)),
    description,
  }) as const

// A width channel on core's fields: a px constant, or a field through a
// scale whose range is in px
export function numberChannelSchema<const F extends string>(
  name: string,
  fields: readonly F[],
  description: string,
  {
    scales = SCALE_TYPES,
    amount = 'width',
    rangeMin = false,
  }: {
    scales?: readonly string[]
    amount?: 'width' | 'unit'
    // whether the scale takes its range's thin end alone, as a thread's does
    rangeMin?: boolean
  } = {},
) {
  const bound = BOUNDS[amount]
  const amountSlot = (description: string) =>
    boundedSlot(`${name}Amount`, bound, description)
  const range = {
    holds: (value: unknown) =>
      isArray(value) &&
      value.every(entry => entry !== '' && bound.holds(Number(entry))),
    wants: `a list, each ${bound.wants}`,
  }
  return ConfigurationSchema(
    name,
    {
      value: amountSlot('the px every mark takes while no field is written'),
      field: enumSlot(`${name}Field`, fields, description),
      scale: ConfigurationSchema(
        `${name}Scale`,
        {
          ...scaleTypeSlot(`${name}Scale`, scales),
          domainMin: {
            type: 'maybeNumber',
            description: 'the domain’s bottom',
          },
          domainMax: { type: 'maybeNumber', description: 'the domain’s top' },
          domainMid: {
            type: 'maybeNumber',
            description: 'the domain’s middle',
          },
          range: {
            type: 'stringArray',
            model: types.array(
              types.refinement(
                `${name}RangeEntry`,
                types.string,
                entry => entry !== '' && bound.holds(Number(entry)),
              ),
            ),
            defaultValue: [],
            description: 'the px the domain maps to, thinnest first',
          },
          ...(rangeMin
            ? {
                rangeMin: amountSlot(
                  'the px of the range’s thin end alone, its wide end as unset',
                ),
              }
            : {}),
          unknown: amountSlot('the px of a value outside the domain'),
          invalid: amountSlot('the px of a mark the field has no value for'),
          clamp: {
            type: 'maybeBoolean',
            description: 'holds a value past the domain at its end',
          },
          reverse: {
            type: 'maybeBoolean',
            description: 'turns the range round',
          },
        },
        {
          closed: true,
          // a range is written as px numbers, which the slot holds as
          // strings, as a threshold domain holds its cuts
          preProcessSnapshot: (snap: Record<string, unknown>) =>
            withoutRefused(`${name}Scale`, {
              range,
              rangeMin: bound,
              unknown: bound,
              invalid: bound,
            })(
              isRecord(snap) && isArray(snap.range)
                ? { ...snap, range: snap.range.map(String) }
                : snap,
            ),
        },
      ),
    },
    {
      shorthand: ['field', 'value'],
      writes: 'whole',
      plot: true,
      preProcessSnapshot: withoutRefused(name, { value: bound }),
      closed: true,
    },
  )
}

const numbersAsStrings = (value: unknown) =>
  isArray(value) ? value.map(String) : value

// A tube map's width, tubemap-core's: a px constant, or its field on a scale
// whose linear ends run from 0
export function tubeMapWidthSchema<const F extends string>(
  name: string,
  fields: readonly F[],
  description: string,
  scales: readonly string[],
  { invalid = false }: { invalid?: boolean } = {},
) {
  const px = (description: string) =>
    boundedSlot(`${name}Amount`, BOUNDS.width, description)
  const ends = (description: string) =>
    ({ type: 'stringArray', defaultValue: [], description }) as const
  const { domainEnds, rangeEnds, width } = BOUNDS
  return ConfigurationSchema(
    name,
    {
      value: px('the px every mark takes while no field is written'),
      field: enumSlot(`${name}Field`, fields, description),
      scale: ConfigurationSchema(
        `${name}Scale`,
        {
          ...scaleTypeSlot(`${name}Scale`, scales),
          domain: ends('a linear scale’s `[0, amount]`, which maps to `range`'),
          range: ends('a linear scale’s `[0, px]`'),
          ...(invalid
            ? { invalid: px('a log scale’s px for a mark with no value') }
            : {}),
        },
        {
          closed: true,
          preProcessSnapshot: (snap: Record<string, unknown>) =>
            withoutRefused(`${name}Scale`, {
              domain: domainEnds,
              range: rangeEnds,
              invalid: width,
            })(
              isRecord(snap)
                ? {
                    ...snap,
                    ...('domain' in snap
                      ? { domain: numbersAsStrings(snap.domain) }
                      : {}),
                    ...('range' in snap
                      ? { range: numbersAsStrings(snap.range) }
                      : {}),
                  }
                : snap,
            ),
        },
      ),
    },
    {
      shorthand: ['field', 'value'],
      writes: 'whole',
      plot: true,
      preProcessSnapshot: withoutRefused(name, { value: width }),
      closed: true,
    },
  )
}

export const SHOWN = {
  deletions: GRAPH_DEFAULTS.deletions.show,
  bubbles: GRAPH_DEFAULTS.bubbles.show,
  paths: GRAPH_DEFAULTS.paths.show,
  ends: GRAPH_DEFAULTS.ends.show,
  strip: GRAPH_DEFAULTS.strip.show,
  stripWalks: GRAPH_DEFAULTS.strip.walks.show,
  links: GRAPH_DEFAULTS.links.show,
  genes: GRAPH_DEFAULTS.genes.show,
  rows: GRAPH_DEFAULTS.rows.show,
  ribbons: GRAPH_DEFAULTS.rows.ribbons.show,
  blocks: GRAPH_DEFAULTS.rows.blocks.show,
  arrows: GRAPH_DEFAULTS.tubes.arrows.show,
  linkArrows: GRAPH_DEFAULTS.links.arrows.show,
  everyLinkArrow: GRAPH_DEFAULTS.links.arrows.every,
  small: GRAPH_DEFAULTS.sites.small.show,
  ticks: GRAPH_DEFAULTS.sites.ticks.show,
  lengths: GRAPH_DEFAULTS.labels.lengths.show,
  shares: GRAPH_DEFAULTS.labels.shares.show,
  loops: GRAPH_DEFAULTS.labels.loops.show,
  legend: GRAPH_DEFAULTS.legend.show,
}
