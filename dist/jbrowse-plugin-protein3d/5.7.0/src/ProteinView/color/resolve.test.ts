import { PLDDTConfidenceColorThemeProvider } from 'molstar/lib/extensions/model-archive/quality-assessment/color/plddt'
import { MoleculeTypeColors } from 'molstar/lib/mol-theme/color/molecule-type'
import { ResidueNameColors } from 'molstar/lib/mol-theme/color/residue-name'
import { SecondaryStructureColors } from 'molstar/lib/mol-theme/color/secondary-structure'
import { Color } from 'molstar/lib/mol-util/color'

import { hostDeal } from '../../test_data/hostDeal'
import { cssPainterOf, sampledRamp } from './paint'
import {
  MOLSTAR_MOLECULE_TYPE_COLORS,
  MOLSTAR_RESIDUE_NAME_COLORS,
  MOLSTAR_SECONDARY_STRUCTURE_COLORS,
  PLDDT_COLORS,
} from './presets'
import { colorKeyOf, resolvedColor, viewPresets } from './resolve'
import { checkedColorSetting, colorNotices } from './setting'
import { SOURCE_COLORS } from './sources'

import type { ColorSetting } from './setting'

function hexOfMolstar(color: Color) {
  return Color.toHexStyle(color)
}

function hexTable(map: Record<string, Color>) {
  return Object.fromEntries(
    Object.entries(map).map(([name, color]) => [name, hexOfMolstar(color)]),
  )
}

describe("the presets hold Mol*'s tables", () => {
  it('- residue names', () => {
    expect(MOLSTAR_RESIDUE_NAME_COLORS).toEqual(hexTable(ResidueNameColors))
  })

  it('- secondary structure, less the beta turn Mol* never assigns', () => {
    const { betaTurn: _, ...assigned } = hexTable(SecondaryStructureColors)
    expect(MOLSTAR_SECONDARY_STRUCTURE_COLORS).toEqual(assigned)
  })

  it('- molecule types', () => {
    expect(MOLSTAR_MOLECULE_TYPE_COLORS).toEqual(hexTable(MoleculeTypeColors))
  })

  it("- pLDDT bands, Mol*'s legend past its no-score row", () => {
    const theme = PLDDTConfidenceColorThemeProvider.factory(
      {},
      PLDDTConfidenceColorThemeProvider.defaultValues,
    )
    const legend = theme.legend
    expect(
      legend?.kind === 'table-legend'
        ? legend.table.slice(1).map(([, color]) => hexOfMolstar(color))
        : [],
    ).toEqual(PLDDT_COLORS)
  })
})

function setting(color: object, transform: ColorSetting['transform'] = []) {
  return checkedColorSetting({ encoding: { color }, transform })
}

function resolved(s: ColorSetting, values = {}) {
  const r = resolvedColor(s, viewPresets(s), values)
  return r?.kind === 'field' ? r : undefined
}

describe('resolvedColor', () => {
  it("- paints a pLDDT on a cut in the interval above, as the host's threshold does", () => {
    const r = resolved(setting({ field: 'plddt' }))!
    const paint = cssPainterOf(r.paint)
    expect([49.9, 50, 70, 90].map(paint)).toEqual(PLDDT_COLORS)
  })

  it('- fills preset names only while the cuts are the preset’s', () => {
    const r = resolved(setting({ field: 'plddt', scale: { domain: ['70'] } }))!
    expect(colorKeyOf(r)).toEqual({
      kind: 'table',
      title: 'AlphaFold per-residue confidence (pLDDT)',
      entries: [
        { label: '< 70', color: '#ff7d45' },
        { label: '≥ 70', color: '#ffdb13' },
      ],
    })
  })

  it('- takes a lookup column’s ends from its numbers, titled by what it reads', () => {
    const s = setting({ field: 'af' }, [
      {
        type: 'lookup',
        from: {
          trackId: 'clinvar',
          filter: [{ field: 'FILTER', equal: 'PASS' }],
        },
        ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
      },
    ])
    const r = resolvedColor(
      s,
      viewPresets(s, { trackName: () => 'ClinVar VCF' }),
      { numbers: [0.2, 0.01, 0.6] },
    )
    expect(r).toMatchObject({
      kind: 'field',
      title: 'ClinVar VCF (max INFO.AF per codon where FILTER = PASS)',
      paint: { type: 'ramp', domainMin: 0.01, domainMax: 0.6 },
    })
  })

  it('- lets a lookup column named as a host preset keep its own', () => {
    const s = setting({ field: 'strand' }, [
      {
        type: 'lookup',
        from: { trackId: 't' },
        ops: [{ op: 'max', as: 'strand' }],
      },
    ])
    expect(resolved(s, { numbers: [1, 2] })?.paint.type).toBe('ramp')
  })

  it('- deals chains as a host track deals them, and keys one row per color', () => {
    const r = resolved(setting({ field: 'chain' }), { observed: ['B', 'A'] })!
    const host = hostDeal(['A', 'B'])
    expect(colorKeyOf(r)).toEqual({
      kind: 'table',
      title: 'Chain',
      entries: [
        { label: 'B', color: host.get('B') },
        { label: 'A', color: host.get('A') },
      ],
    })
  })

  it("- paints moleculeType's unknown as its missing level, which invalid repaints", () => {
    const plain = cssPainterOf(
      resolved(setting({ field: 'moleculeType' }))!.paint,
    )
    const invalid = cssPainterOf(
      resolved(
        setting({ field: 'moleculeType', scale: { invalid: '#000000' } }),
      )!.paint,
    )
    expect([plain(undefined), plain('protein')]).toEqual(['#ffff99', '#beaed4'])
    expect([invalid(undefined), invalid('protein')]).toEqual([
      '#000000',
      '#beaed4',
    ])
  })

  // the figures' idiom for "these residues, against the rest": no lookup step,
  // the residues as a paper cites them and one Other row for every residue
  // the domain leaves out
  it('- highlights residues by their citation, the rest in one Other row', () => {
    const r = resolved(
      setting({
        field: 'residueCitation',
        scale: {
          domain: ['R248', 'R273'],
          range: ['#d1007a', '#0072b2'],
          unknown: '#d9dde3',
        },
        legend: { title: 'Hotspots' },
      }),
      { observed: ['M1', 'R248', 'P72', 'R273', 'G245'] },
    )!
    const paint = cssPainterOf(r.paint)
    expect(['R248', 'R273', 'P72', 'G245'].map(paint)).toEqual([
      '#d1007a',
      '#0072b2',
      '#d9dde3',
      '#d9dde3',
    ])
    expect(colorKeyOf(r)).toMatchObject({
      title: 'Hotspots',
      entries: [
        { label: 'R248', color: '#d1007a' },
        { label: 'R273', color: '#0072b2' },
        { label: 'Other', color: '#d9dde3' },
      ],
    })
  })

  it('- names a ramp’s ends, and adds the no-value row in invalid', () => {
    const r = resolved(
      setting({ field: 'hydrophobicity', scale: { invalid: '#ff00ff' } }),
    )!
    expect(colorKeyOf(r)).toMatchObject({
      kind: 'ramp',
      minLabel: 'Hydrophilic -4.5',
      maxLabel: '4.5 Hydrophobic',
      noValue: { label: '(no value)', color: '#ff00ff' },
    })
  })

  it('- paints a constant value, and nothing for an empty color', () => {
    expect(
      resolvedColor(setting({ value: 'tomato' }), viewPresets(setting({}))),
    ).toEqual({ kind: 'value', color: '#ff6347' })
    expect(resolvedColor(setting({}), viewPresets(setting({})))).toBeUndefined()
  })
})

describe('review fixes', () => {
  it('- a values column holding names paints through an ordinal scale with no type written', () => {
    const s = setting({ field: 'value' }, [
      {
        type: 'lookup',
        from: { values: { 1: 'core', 2: 'surface' } },
      },
    ])
    const r = resolved(s, { observed: ['core', 'surface'] })!
    const host = hostDeal(['core', 'surface'])
    expect(r.paint.type).toBe('ordinal')
    expect(['core', 'surface'].map(cssPainterOf(r.paint))).toEqual([
      host.get('core'),
      host.get('surface'),
    ])
  })

  it('- a lookup column on a scale other than its preset’s keeps the title of what it reads', () => {
    const s = setting(
      { field: 'af', scale: { type: 'threshold', domain: ['0.1'] } },
      [
        {
          type: 'lookup',
          from: { trackId: 't' },
          ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
        },
      ],
    )
    const r = resolvedColor(s, viewPresets(s, { trackName: () => 'gnomAD' }))
    expect(r?.kind === 'field' ? r.title : undefined).toBe(
      'gnomAD (max INFO.AF per codon)',
    )
  })

  it('- a log ramp paints the geometric middle of its ends as the ramp’s middle, and its key runs along the ramp', () => {
    const s = setting({ field: 'af', scale: { type: 'log' } }, [
      {
        type: 'lookup',
        from: { trackId: 't' },
        ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
      },
    ])
    const r = resolved(s, { numbers: [0.25, 2, 16, 0] })!
    expect(r.paint).toMatchObject({
      type: 'ramp',
      scale: 'log',
      domainMin: 0.25,
      domainMax: 16,
    })
    const [first, , middle, , last] = sampledRamp({}, 5)
    const paint = cssPainterOf(r.paint)
    expect([0.25, 2, 16].map(paint)).toEqual([first, middle, last])
    expect(colorKeyOf(r)).toMatchObject({
      colors: sampledRamp({}, 11),
      minLabel: '0.25',
      maxLabel: '16',
    })
  })

  it('- a symlog ramp spreads values near zero wider than a linear one, and agrees at its ends', () => {
    const ramp = (type: 'linear' | 'symlog') =>
      cssPainterOf(
        resolved(
          setting({
            field: 'v',
            scale: { type, domainMin: -100, domainMax: 100 },
          }),
        )!.paint,
      )
    const [symlog, linear] = [ramp('symlog'), ramp('linear')]
    expect(symlog(0)).toBe(sampledRamp({}, 3)[1])
    expect([-100, 100].map(symlog)).toEqual([-100, 100].map(linear))
    expect(symlog(10)).not.toBe(linear(10))
  })

  it('- domainQuantile closes the open ends, and a written end wins', () => {
    const quantile = { type: 'linear', domainQuantile: 0.8 } as const
    const numbers = [1, 2, 3, 4, 100]
    expect(
      resolved(setting({ field: 'v', scale: quantile }), { numbers })!.paint,
    ).toMatchObject({
      domainMin: 2,
      domainMax: 4,
    })
    expect(
      resolved(setting({ field: 'v', scale: { ...quantile, domainMax: 10 } }), {
        numbers,
      })!.paint,
    ).toMatchObject({ domainMin: 2, domainMax: 10 })
  })

  it('- a pLDDT ramp with no ends runs 0 to 100', () => {
    const r = resolved(setting({ field: 'plddt', scale: { type: 'linear' } }))!
    expect(r.paint).toMatchObject({ domainMin: 0, domainMax: 100 })
    expect(cssPainterOf(r.paint)(30)).not.toBe(cssPainterOf(r.paint)(95))
  })

  it("- residueName keys only the residues met, those Mol*'s table lacks under one Other row", () => {
    const r = resolved(setting({ field: 'residueName' }), {
      observed: ['ALA', 'HOH', 'ZN'],
    })!
    expect(colorKeyOf(r)).toEqual({
      kind: 'table',
      title: 'Residue type',
      entries: [
        { label: 'ALA', color: '#8cff8c' },
        { label: 'Other', color: '#ff00ff' },
      ],
    })
  })

  it('- a closed vocabulary keys every level, met or not', () => {
    const r = resolved(setting({ field: 'mappedChain' }))!
    expect(colorKeyOf(r)).toMatchObject({
      entries: [
        { label: 'Mapped chain' },
        { label: 'Ligand' },
        { label: 'Other' },
      ],
    })
  })

  it('- named residues, the rest in invalid, keyed by legend.invalid', () => {
    const s = setting(
      {
        field: 'value',
        scale: {
          domain: ['Residue 12', 'Switch II'],
          range: ['#d1007a', '#3f8fa6'],
          invalid: '#d9dde3',
        },
        legend: { title: 'KRAS G12C', invalid: 'KRAS' },
      },
      [
        {
          type: 'lookup',
          from: {
            values: { 12: 'Residue 12', 60: 'Switch II', 61: 'Switch II' },
          },
        },
      ],
    )
    const r = resolved(s, { observed: ['Residue 12', 'Switch II'] })!
    expect(colorKeyOf(r)).toEqual({
      kind: 'table',
      title: 'KRAS G12C',
      entries: [
        { label: 'Residue 12', color: '#d1007a' },
        { label: 'Switch II', color: '#3f8fa6' },
        { label: 'KRAS', color: '#d9dde3' },
      ],
    })
    expect(colorNotices(s, viewPresets(s))).toEqual([])
  })

  it('- the highlighter idiom: a default that is an ordinary category, with no no-value row', () => {
    const s = setting(
      {
        field: 'value',
        scale: {
          domain: ['Residue 12', 'Switch II', 'KRAS'],
          range: ['#d1007a', '#3f8fa6', '#d9dde3'],
        },
        legend: { title: 'KRAS G12C' },
      },
      [
        {
          type: 'lookup',
          from: { values: { 12: 'Residue 12', 60: 'Switch II' } },
          default: 'KRAS',
        },
      ],
    )
    expect(viewPresets(s).value?.scale.type).toBe('ordinal')
    const r = resolved(s, { observed: ['KRAS', 'Residue 12', 'Switch II'] })!
    expect(colorKeyOf(r)).toEqual({
      kind: 'table',
      title: 'KRAS G12C',
      entries: [
        { label: 'Residue 12', color: '#d1007a' },
        { label: 'Switch II', color: '#3f8fa6' },
        { label: 'KRAS', color: '#d9dde3' },
      ],
    })
  })

  it('- a default that is a name makes a column of numbers ordinal', () => {
    const s = setting({ field: 'value' }, [
      { type: 'lookup', from: { values: { 1: 3 } }, default: 'none' },
    ])
    expect(viewPresets(s).value?.scale.type).toBe('ordinal')
  })
})

describe('a named source column', () => {
  function presetOf(transform: unknown, field: string) {
    const setting = checkedColorSetting({
      encoding: { color: { field } },
      transform,
    })
    return viewPresets(setting)[field]
  }

  it('- keeps the scale and title the field had when it reads what the lift writes, under any name', () => {
    expect(
      presetOf(
        [
          {
            type: 'lookup',
            from: {
              source: 'clinvar',
              filter: [
                {
                  field: 'category',
                  oneOf: ['pathogenic', 'likely pathogenic'],
                },
              ],
            },
            ops: [{ op: 'distinct', field: 'substitution', as: 'cv' }],
          },
        ],
        'cv',
      ),
    ).toMatchObject({
      scale: { type: 'threshold', domain: ['1', '2', '3', '4'] },
      legend: { title: 'ClinVar pathogenic variants' },
    })
  })

  it('- is otherwise titled by what it reads, AlphaMissense’s score on its own scale', () => {
    expect(
      presetOf(
        [
          {
            type: 'lookup',
            from: {
              source: 'alphaMissense',
              filter: [{ field: 'am_class', equal: 'LPath' }],
            },
            ops: [{ op: 'max', field: 'score', as: 'worst' }],
          },
        ],
        'worst',
      ),
    ).toMatchObject({
      scale: { type: 'linear', domainMin: 0, domainMax: 1, domainMid: 0.5 },
      legend: {
        title: 'AlphaMissense (max score per residue where am_class = LPath)',
      },
    })
    expect(
      presetOf(
        [
          {
            type: 'lookup',
            from: { source: 'clinvar' },
            ops: [{ op: 'count', as: 'records' }],
          },
        ],
        'records',
      ),
    ).toEqual({
      scale: { type: 'linear' },
      legend: { title: 'ClinVar (records per residue)' },
    })
  })
})

describe('a column of the connected alignment', () => {
  const scale = {
    domain: ['cd00876', 'switchII'],
    range: ['#8fb3d9', '#e6a157'],
    names: ['P-loop NTPase', 'switch II'],
  }
  function presetOf(ops: readonly object[], field: string) {
    const setting = checkedColorSetting({
      encoding: { color: { field } },
      transform: [{ type: 'lookup', from: { source: 'msa' }, ops }],
    })
    return viewPresets(setting, {
      alignmentScale: read => (read === 'accession' ? { scale } : undefined),
    })[field]
  }

  it('- paints in the colors the alignment deals, titled as the named color reading the same', () => {
    const setting = checkedColorSetting({
      encoding: { color: { field: 'alignmentDomain' } },
      transform: [SOURCE_COLORS.alignmentDomain.step],
    })
    expect(
      viewPresets(setting, { alignmentScale: () => ({ scale }) })
        .alignmentDomain,
    ).toEqual({
      scale: { type: 'ordinal', ...scale },
      legend: { title: 'Domains from the alignment' },
    })
  })

  it('- is otherwise titled by the field it reads, and dealt where the alignment deals nothing', () => {
    expect(
      presetOf(
        [{ op: 'smallest', field: 'accession', as: 'feature' }],
        'feature',
      ),
    ).toEqual({
      scale: { type: 'ordinal', ...scale },
      legend: { title: 'accession from the alignment' },
    })
    expect(
      presetOf([{ op: 'smallest', field: 'type', as: 'type' }], 'type'),
    ).toEqual({
      scale: { type: 'ordinal' },
      legend: { title: 'type from the alignment' },
    })
  })
})

describe("a written scheme wins over the field preset's colors", () => {
  function painted(color: object, values: readonly (string | number)[]) {
    const setting = checkedColorSetting({ encoding: { color } })
    const presets = viewPresets(setting)
    const resolved = resolvedColor(setting, presets, {
      observed: values.filter(v => typeof v === 'string'),
      numbers: values.filter(v => typeof v === 'number'),
    })
    const paint =
      resolved?.kind === 'field' ? cssPainterOf(resolved.paint) : undefined
    return {
      colors: values.map(v => paint?.(v)),
      notices: colorNotices(setting, presets),
    }
  }

  it('- an ordinal preset takes a categorical scheme in its domain order, or a ramp sampled over it', () => {
    const domain = Object.keys(MOLSTAR_RESIDUE_NAME_COLORS)
    const own = painted(
      { field: 'residueName', scale: { scheme: 'okabeito' } },
      ['ALA', 'ARG'],
    )
    expect(own.colors).toEqual(['#e69f00', '#56b4e9'])
    expect(own.notices).toEqual([])
    expect(
      painted({ field: 'residueName', scale: { scheme: 'reds' } }, ['ALA'])
        .colors,
    ).toEqual([sampledRamp({ scheme: 'reds' }, domain.length)[0]])
  })

  it('- a threshold preset samples a written ramp per interval, and paints the default ramp under a categorical scheme, as its notice says', () => {
    const values = [10, 60, 80, 95]
    expect(
      painted({ field: 'plddt', scale: { scheme: 'reds' } }, values).colors,
    ).toEqual(sampledRamp({ scheme: 'reds' }, 4))
    const categorical = painted(
      { field: 'plddt', scale: { scheme: 'tableau10' } },
      values,
    )
    expect(categorical.colors).toEqual(sampledRamp({}, 4))
    expect(categorical.notices).toEqual([
      expect.stringMatching(
        /tableau10 is a categorical scheme.*paints the default ramp/,
      ),
    ])
  })

  it('- a written range still wins over the scheme', () => {
    expect(
      painted(
        {
          field: 'plddt',
          scale: {
            scheme: 'reds',
            range: ['#000000', '#111111', '#222222', '#333333'],
          },
        },
        [10],
      ).colors,
    ).toEqual(['#000000'])
  })
})

it('keys chains one color and one name share as that name once', () => {
  const s = checkedColorSetting({
    encoding: {
      color: {
        field: 'chain',
        scale: {
          type: 'ordinal',
          domain: ['A', 'B', 'E', 'F', 'G'],
          range: ['#ff0000', '#00ff00', '#0000ff', '#0000ff', '#0000ff'],
          names: ['p53', 'p53', 'DNA', 'DNA', 'zinc'],
        },
      },
    },
  })
  const r = resolvedColor(s, viewPresets(s), {
    observed: ['A', 'B', 'E', 'F', 'G'],
  })
  expect(r?.kind === 'field' && colorKeyOf(r)).toMatchObject({
    entries: [
      { label: 'p53', color: '#ff0000' },
      { label: 'p53', color: '#00ff00' },
      { label: 'DNA, zinc', color: '#0000ff' },
    ],
  })
})
