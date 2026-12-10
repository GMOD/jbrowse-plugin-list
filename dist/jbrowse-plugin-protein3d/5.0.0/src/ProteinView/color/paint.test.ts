import {
  categoricalField,
  dealShownKeyColors,
} from '@jbrowse/core/util/categoricalField'
import {
  rampDomain,
  rampLutOf,
  stopsFromRampLut,
} from '@jbrowse/core/util/colorRamp'
import { continuousColorScale } from '@jbrowse/core/util/markEncoding'
import { scaleExtent } from '@jbrowse/core/util/quantileExtent'
import { thresholdPalette } from '@jbrowse/core/util/thresholdScale'
import {
  colorEncodingOf,
  colorFieldOf,
  ordinalRange,
} from '@jbrowse/display-kit/colorConfigSchema'

import {
  schemeLapColors,
  schemePalettes,
} from '../../vendor/jbrowse-color/categoricalSchemes'
import {
  cssPainterOf,
  dealColors,
  hexOf,
  rampEnds,
  thresholdPaint,
} from './paint'
import { colorKeyOf, resolvedColor, viewPresets } from './resolve'
import { checkedColorSetting } from './setting'

import type { ColorSchemeName } from '../../vendor/jbrowse-color/colorSchemes'
import type { ColorScaleSetting } from '@jbrowse/display-kit/colorConfigSchema'

// The host devDependency is the release the plugin builds against, so these
// cases hold to what it paints. The categorical schemes, a range shorter than
// its domain filled from the scheme, ramp `names` and `invalid` off ordinal,
// the row palette's pale lap stopping short of white and the wide palette
// without its greys and near-whites land in a later host release: the
// categorical cases hold to the vendored host code, the ordinal deal to the
// devDependency where the written range or `unknown` colors every value, and the short range to the
// devDependency's ramp samples until the devDependency bump.

function hexOfAbgr(abgr: number) {
  return `#${[abgr & 0xff, (abgr >>> 8) & 0xff, (abgr >>> 16) & 0xff]
    .map(c => c.toString(16).padStart(2, '0'))
    .join('')}`
}

function hostRamp(
  ramp: {
    domainMin: number
    domainMax: number
    domainMid?: number
    range?: string[]
    scheme?: ColorSchemeName
    reverse?: boolean
    scale?: 'log' | 'symlog'
  },
  value: number,
) {
  const { colorOf } = continuousColorScale(
    { field: 'v', ...ramp, scale: ramp.scale ?? 'linear' },
    [ramp.domainMin, ramp.domainMax],
  )
  return hexOfAbgr(colorOf(value))
}

const RAMPS = [
  { domainMin: 0, domainMax: 1 },
  {
    domainMin: -4.5,
    domainMax: 4.5,
    domainMid: 0,
    range: ['#3366cc', '#f7f7f7', '#e68c28'],
  },
  {
    domainMin: 0,
    domainMax: 1,
    domainMid: 0.2,
    range: ['#2c7bb6', '#ffffff', '#d7191c'],
  },
  { domainMin: 0, domainMax: 10, scheme: 'magma' as const, reverse: true },
  { domainMin: 3, domainMax: 3, range: ['red', 'blue'] },
  { domainMin: 1, domainMax: 1000, scale: 'log' as const },
  { domainMin: 0, domainMax: 100, scale: 'log' as const },
  {
    domainMin: -5,
    domainMax: 20,
    scale: 'log' as const,
    scheme: 'reds' as const,
  },
  {
    domainMin: 0.01,
    domainMax: 1,
    domainMid: 0.1,
    scale: 'log' as const,
    range: ['#2c7bb6', '#ffffff', '#d7191c'],
  },
  { domainMin: 5, domainMax: 5, scale: 'log' as const },
  { domainMin: 0, domainMax: 1000, scale: 'symlog' as const },
  {
    domainMin: -100,
    domainMax: 100,
    domainMid: 0,
    scale: 'symlog' as const,
    range: ['#3366cc', '#f7f7f7', '#e68c28'],
  },
  { domainMin: -3, domainMax: 40, scale: 'symlog' as const, reverse: true },
  { domainMin: 3, domainMax: 3, scale: 'symlog' as const },
]

const VALUES = [
  -100, -10, -4.5, -1, 0, 0.0009, 0.001, 0.01, 0.1, 0.2, 0.5, 0.77, 0.9995, 1,
  1.5, 3, 4.5, 5, 7, 10, 20, 40, 100, 1000, 5000,
]

describe('the painter matches the host', () => {
  it.each(RAMPS)('- a ramp over %o', ramp => {
    const paint = cssPainterOf({ type: 'ramp', scale: 'linear', ...ramp })
    for (const value of VALUES) {
      expect(paint(value)).toBe(hostRamp(ramp, value))
    }
  })

  it.each(['linear', 'log', 'symlog'] as const)(
    '- open %s ramp ends over the data, at the extremes and clipped per sign',
    scale => {
      const values = [-3, 0, -0.2, 0.1, 0.4, 0.5, 0.9, 2, 8, 50, 0.003]
      for (const quantile of [undefined, 1, 0.98, 0.9, 0.3]) {
        for (const pinned of [
          {},
          { domainMin: 0 },
          { domainMax: 1 },
          { domainMin: 60 },
        ]) {
          expect(
            rampEnds(
              {
                ...pinned,
                quantile,
                scale: scale === 'linear' ? undefined : scale,
              },
              values,
            ),
          ).toEqual(
            rampDomain(
              pinned.domainMin,
              pinned.domainMax,
              scaleExtent(values, values.length, scale, quantile),
            ),
          )
        }
      }
    },
  )

  it('- threshold intervals from range, and the default ramp past its end', () => {
    for (const range of [
      undefined,
      ['#fee5d9', '#fcae91', '#fb6a4a', '#de2d26', '#a50f15'],
      ['tomato', 'cornflowerblue'],
    ]) {
      const paint = thresholdPaint({ domain: ['1', '2', '3', '4'], range })
      expect(paint.colors).toEqual(thresholdPalette(5, range).map(hexOf))
    }
  })

  it('- threshold intervals sampled from a scheme', () => {
    const paint = thresholdPaint({ domain: [10, 20], scheme: 'reds' })
    expect(paint.colors).toEqual(
      stopsFromRampLut(rampLutOf({ scheme: 'reds' }), 3).map(s =>
        hexOf(s.color),
      ),
    )
  })

  it('- the ordinal deal as the color channel deals a genome track', () => {
    const range = schemePalettes.tableau10
    const values = ['b', 'x', 'a', 'chr2', '3', 'v1', 'v10', 'v2']
    for (const entries of [
      { domain: [], range },
      { domain: ['a', 'b'], range, unknown: '#999999' },
    ]) {
      const field = categoricalField('value', { ...entries, held: new Map() })
      dealShownKeyColors(field, [...entries.domain, ...values])
      const dealt = dealColors(values, entries)
      for (const value of [...entries.domain, ...values]) {
        expect(dealt.get(value)).toBe(field.color(value))
      }
    }
  })

  it('- an unlisted value takes the color derived from itself', () => {
    const alone = dealColors(['chr2'], { domain: [], range: [] })
    const among = dealColors(['chr2', 'chr7', 'chrX'], {
      domain: [],
      range: [],
    })
    expect(among.get('chr2')).toBe(alone.get('chr2'))
  })
})

function hostColor(color: {
  field: string
  scale: Partial<ColorScaleSetting>
  legend?: { title?: string; descending?: boolean }
}) {
  return colorEncodingOf({
    value: undefined,
    field: color.field,
    scale: { type: undefined, domain: [], range: [], ...color.scale },
    legend: color.legend ?? {},
  })
}

function ours(
  color: Parameters<typeof hostColor>[0],
  values: { numbers?: number[]; observed?: string[] } = {},
) {
  const setting = checkedColorSetting({ encoding: { color } })
  const resolved = resolvedColor(setting, viewPresets(setting), values)
  return resolved?.kind === 'field' ? resolved : undefined
}

const THRESHOLDS = [
  {
    field: 'v',
    scale: {
      type: 'threshold' as const,
      domain: ['50', '70', '90'],
      range: ['#ff7d45', '#ffdb13', '#65cbf3', '#0053d6'],
      names: ['very low', 'low', 'confident', 'very high'],
    },
  },
  {
    field: 'v',
    scale: { type: 'threshold' as const, domain: ['1', '3'], names: ['none'] },
  },
  {
    field: 'v',
    scale: {
      type: 'threshold' as const,
      domain: ['0'],
      range: ['tomato', 'cornflowerblue'],
    },
    legend: { descending: true },
  },
  {
    field: 'v',
    scale: {
      type: 'threshold' as const,
      domain: ['-1.328', '-0.748'],
      range: ['#d7191c', '#fdae61'],
    },
  },
]

describe('a whole color resolves as the host resolves it', () => {
  it.each(THRESHOLDS)(
    '- a threshold: the interval each value takes, its color and the key',
    color => {
      const field = colorFieldOf(hostColor(color))!
      const resolved = ours(color)!
      const paint = cssPainterOf(resolved.paint)
      for (const value of [
        -5, -1.328, -1, -0.748, 0, 1, 2, 3, 49.9, 50, 70, 89.99, 90, 100,
      ]) {
        expect(paint(value)).toBe(hexOf(field.color(field.key(value))))
      }
      const key = colorKeyOf(resolved)
      expect(key.kind === 'table' ? key.entries : []).toEqual(
        field.domain.map(bin => ({
          label: field.label(bin),
          color: hexOf(field.color(bin)),
        })),
      )
    },
  )

  it('- an ordinal scale: listed values, unknown and invalid', () => {
    const color = {
      field: 'v',
      scale: {
        type: 'ordinal' as const,
        domain: ['a', 'b'],
        range: ['red', 'blue'],
        names: ['Alpha', 'Beta'],
        unknown: '#999999',
        invalid: '#000000',
      },
    }
    const field = colorFieldOf(hostColor(color))!
    const paint = cssPainterOf(
      ours(color, { observed: ['a', 'b', 'c'] })!.paint,
    )
    for (const value of ['a', 'b', 'c', undefined]) {
      expect(paint(value)).toBe(hexOf(field.color(field.key(value))))
    }
    expect(['a', 'b'].map(field.label)).toEqual(['Alpha', 'Beta'])
  })

  it('- a ramp over the data: its ends, middle and colors', () => {
    const numbers = [-3, -0.4, 0, 0.2, 0.9, 2.5, 40, 900]
    for (const scale of [
      { type: 'linear' as const },
      { type: 'linear' as const, domainQuantile: 0.8 },
      { type: 'log' as const },
      { type: 'log' as const, domainQuantile: 0.7, domainMid: 1 },
      { type: 'symlog' as const },
      {
        type: 'symlog' as const,
        domainQuantile: 0.9,
        scheme: 'magma' as const,
      },
      { type: 'symlog' as const, domainMin: -1, domainMid: 0, reverse: true },
      {
        type: 'linear' as const,
        range: ['#d7191c', '#d9d9d9', '#2c7bb6'],
        domainMid: -1,
      },
      { type: 'linear' as const, domainMin: 0, scheme: 'reds' as const },
    ]) {
      const color = { field: 'v', scale }
      const encoding = hostColor(color)
      const ramp =
        typeof encoding === 'object' &&
        'scale' in encoding &&
        (encoding.scale === 'linear' ||
          encoding.scale === 'log' ||
          encoding.scale === 'symlog')
          ? encoding
          : { field: 'v', scale: 'linear' as const }
      const { colorOf } = continuousColorScale(
        ramp,
        scaleExtent(numbers, numbers.length, ramp.scale, ramp.domainQuantile),
      )
      const paint = cssPainterOf(ours(color, { numbers })!.paint)
      for (const value of [-3, -1, 0, 0.5, 1, 2.5, 40, 900, 5000]) {
        expect(paint(value)).toBe(hexOfAbgr(colorOf(value)))
      }
    }
  })
})

function ordinalColors(scale: object, values: readonly string[]) {
  const setting = checkedColorSetting({
    encoding: { color: { field: 'v', scale: { type: 'ordinal', ...scale } } },
  })
  const resolved = resolvedColor(setting, viewPresets(setting), {
    observed: values,
  })
  const paint =
    resolved?.kind === 'field' ? cssPainterOf(resolved.paint) : undefined
  return values.map(value => paint?.(value))
}

function rampSamples(scheme: ColorSchemeName, n: number, reverse = false) {
  return stopsFromRampLut(rampLutOf({ scheme, reverse }), n).map(stop =>
    hexOf(stop.color),
  )
}

describe('an ordinal or threshold scheme paints as the host paints it', () => {
  it.each([
    ['reds', false],
    ['magma', true],
    ['redblue', false],
  ] as const)(
    '- the ramp %s on an ordinal scale, sampled once per domain value (reverse %s)',
    (scheme, reverse) => {
      const domain = ['a', 'b', 'c', 'd', 'e']
      expect(ordinalColors({ domain, scheme, reverse }, domain)).toEqual(
        ordinalRange({ domain, range: [], scheme, reverse }).map(hexOf),
      )
    },
  )

  it('- a range shorter than its domain, filled from the ramp past its end', () => {
    expect(
      ordinalColors(
        { domain: ['a', 'b', 'c'], range: ['#111111'], scheme: 'blues' },
        ['a', 'b', 'c'],
      ),
    ).toEqual(['#111111', ...rampSamples('blues', 3).slice(1)])
    expect(
      thresholdPaint({
        domain: ['1', '2', '3'],
        range: ['#111111', '#222222'],
        scheme: 'reds',
      }).colors,
    ).toEqual(['#111111', '#222222', ...rampSamples('reds', 4).slice(2)])
  })

  it.each(['tableau10', 'set1', 'okabeito', 'tolbright', 'dark2'] as const)(
    '- the categorical %s: the domain takes its colors in order, and every value shown with it another of the scheme or its re-lit laps',
    scheme => {
      const own = schemePalettes[scheme]
      const laps = schemeLapColors(scheme).map(hexOf)
      const domain = ['x', 'y']
      const met = Array.from({ length: own.length * 2 }, (_, i) => `v${i}`)
      const colors = ordinalColors({ domain, scheme }, [...domain, ...met])
      expect(colors.slice(0, 2)).toEqual(own.slice(0, 2).map(hexOf))
      expect(colors.every(color => laps.includes(color!))).toBe(true)
      expect(new Set(colors).size).toBe(colors.length)
    },
  )

  it('- a categorical scheme turned round, and under a range that displaces some of its colors', () => {
    const own = schemePalettes.set2
    const laps = schemeLapColors('set2').map(hexOf)
    const values = Array.from({ length: own.length + 2 }, (_, i) => `v${i}`)
    const reversed = ordinalColors(
      { domain: ['v0', 'v1'], scheme: 'set2', reverse: true },
      values,
    )
    expect(reversed.slice(0, 2)).toEqual(own.toReversed().slice(0, 2))
    expect(reversed.every(color => laps.includes(color!))).toBe(true)
    expect(new Set(reversed).size).toBe(values.length)
    const displaced = ordinalColors(
      { domain: ['v0'], range: ['#000000', own[0]], scheme: 'set2' },
      values,
    )
    expect(displaced[0]).toBe('#000000')
    expect(new Set(displaced).size).toBe(values.length)
  })

  it('- a categorical scheme under unknown paints the domain alone in its colors', () => {
    expect(
      ordinalColors(
        { domain: ['a'], scheme: 'category10', unknown: '#999999' },
        ['a', 'b'],
      ),
    ).toEqual([schemePalettes.category10[0], '#999999'])
  })
})
