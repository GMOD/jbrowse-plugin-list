import { GRAPH_DEFAULTS } from '@jbrowse/bandage-core/grammar/defaults'
import { SCALE_TYPES, SCHEMES } from '@jbrowse/bandage-core/grammar/spec'
import { ConfigurationSchema } from '@jbrowse/core/configuration'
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
  { invalid = true }: { invalid?: boolean } = {},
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
        { ...colorTitleSlot, ...colorDescendingSlot },
        colorLegendOptions,
      ),
    },
    colorChannelOptions(path, {}),
  )
}

// A width channel on core's fields: a px constant, or a field through a
// scale whose range is in px
export function numberChannelSchema<const F extends string>(
  name: string,
  fields: readonly F[],
  description: string,
  scales: readonly string[] = SCALE_TYPES,
) {
  return ConfigurationSchema(
    name,
    {
      value: {
        type: 'maybeNumber',
        description: 'the px every mark takes while no field is written',
      },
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
            defaultValue: [],
            description: 'the px the domain maps to, thinnest first',
          },
          unknown: {
            type: 'maybeNumber',
            description: 'the px of a value outside the domain',
          },
          invalid: {
            type: 'maybeNumber',
            description: 'the px of a mark the field has no value for',
          },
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
            Array.isArray(snap.range)
              ? { ...snap, range: snap.range.map(String) }
              : snap,
        },
      ),
    },
    {
      shorthand: ['field', 'value'],
      writes: 'whole',
      plot: true,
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
  links: GRAPH_DEFAULTS.links.show,
  genes: GRAPH_DEFAULTS.genes.show,
  rows: GRAPH_DEFAULTS.rows.show,
  ribbons: GRAPH_DEFAULTS.rows.ribbons.show,
  blocks: GRAPH_DEFAULTS.rows.blocks.show,
  arrows: GRAPH_DEFAULTS.tubes.arrows.show,
  small: GRAPH_DEFAULTS.sites.small.show,
  ticks: GRAPH_DEFAULTS.sites.ticks.show,
  lengths: GRAPH_DEFAULTS.labels.lengths.show,
  legend: GRAPH_DEFAULTS.legend.show,
}
