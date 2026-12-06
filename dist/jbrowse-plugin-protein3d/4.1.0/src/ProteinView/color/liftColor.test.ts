import {
  ALIGNMENT_SITES_MARK,
  fieldsRead,
  liftColor,
  storedColorSetting,
} from './liftColor'
import { checkedColorSetting } from './setting'
import { SOURCE_COLORS } from './sources'

describe('liftColor', () => {
  it("- leaves a column of the user's named alignmentSite alone: no sites mark over it and no second step", () => {
    const own = {
      type: 'lookup',
      from: { values: { '1': 'catalytic' } },
      as: 'alignmentSite',
    }
    expect(
      liftColor({
        encoding: { color: { field: 'alignmentDomain' } },
        transform: [own],
      }),
    ).toEqual({
      encoding: { color: { field: 'alignmentDomain' } },
      transform: [own, SOURCE_COLORS.alignmentDomain.step],
    })
  })

  it('- passes the channel spelling through', () => {
    const setting = {
      encoding: { color: { field: 'chain', scale: { unknown: '#ccc' } } },
      transform: [],
    }
    expect(liftColor(setting)).toEqual(setting)
  })

  it('- lifts a 1.36 flat color given alone, as setColor takes one', () => {
    expect(
      liftColor({
        field: 'hydrophobicity',
        scale: 'linear',
        domainMin: -3,
        domainMax: 3,
        range: ['blue', 'white', 'orange'],
        labels: ['Water-loving', 'Oily'],
        title: 'Hydropathy',
      }),
    ).toEqual({
      encoding: {
        color: {
          field: 'hydrophobicity',
          scale: {
            type: 'linear',
            domainMin: -3,
            domainMax: 3,
            range: ['blue', 'white', 'orange'],
            names: ['Water-loving', 'Oily'],
          },
          legend: { title: 'Hydropathy' },
        },
      },
      transform: [],
    })
  })

  it('- lifts a reversed linear to ordered ends and reverse', () => {
    expect(
      liftColor({
        color: { field: 'values', values: [1], domainMin: 5, domainMax: 1 },
      }),
    ).toMatchObject({
      encoding: {
        color: {
          field: 'value',
          scale: { domainMin: 1, domainMax: 5, reverse: true },
        },
      },
    })
  })

  it('- lifts threshold cuts to strings', () => {
    expect(
      liftColor({
        color: {
          field: 'clinvarPathogenicCount',
          scale: 'threshold',
          domain: [1, 3],
          range: ['#eee', '#f88', '#c00'],
        },
      }),
    ).toMatchObject({
      encoding: { color: { scale: { type: 'threshold', domain: ['1', '3'] } } },
    })
  })

  it('- lifts a track color to a lookup step and its default column', () => {
    expect(
      liftColor({
        color: {
          field: 'track',
          trackId: 'clinvar',
          stat: 'max',
          scoreField: 'INFO.AF_EXAC',
          filter: [{ field: 'FILTER', equal: 'PASS' }],
        },
      }),
    ).toEqual({
      encoding: { color: { field: 'value' } },
      transform: [
        {
          type: 'lookup',
          from: {
            trackId: 'clinvar',
            filter: [{ field: 'FILTER', equal: 'PASS' }],
          },
          ops: [{ op: 'max', field: 'INFO.AF_EXAC', as: 'value' }],
        },
      ],
    })
  })

  it('- lifts a track count and a bare track to the column value', () => {
    expect(
      liftColor({ color: { field: 'track', trackId: 't', stat: 'count' } }),
    ).toMatchObject({
      encoding: { color: { field: 'value' } },
      transform: [{ ops: [{ op: 'count', as: 'value' }] }],
    })
    expect(
      liftColor({ color: { field: 'track', trackId: 't' } }),
    ).toMatchObject({
      encoding: { color: { field: 'value' } },
      transform: [{ ops: [{ op: 'mean', field: 'score', as: 'value' }] }],
    })
  })

  it('- lifts values, a list or by residue, to values keyed by position', () => {
    for (const values of [[0.5, null, -2], { 1: 0.5, 3: -2 }]) {
      expect(liftColor({ color: { field: 'values', values } })).toEqual({
        encoding: { color: { field: 'value' } },
        transform: [
          {
            type: 'lookup',
            from: { values: { 1: 0.5, 3: -2 } },
          },
        ],
      })
    }
  })

  it('- lifts colorScheme names and the domain field', () => {
    expect(liftColor({ colorScheme: 'alignment-domains' })).toEqual({
      encoding: { color: { field: 'alignmentDomain' } },
      transform: [
        SOURCE_COLORS.alignmentDomain.step,
        SOURCE_COLORS.alignmentSite.step,
      ],
      marks: [ALIGNMENT_SITES_MARK],
    })
    expect(liftColor({ colorScheme: 'nonsense' })).toEqual({
      encoding: {},
      transform: [],
    })
    expect(liftColor({ color: { field: 'domain' } })).toMatchObject({
      encoding: { color: { field: 'alignmentDomain' } },
    })
  })

  it('- lifts every shipped 1.36 example to a setting the view takes', () => {
    for (const color of [
      { field: 'plddt' },
      { field: 'exon' },
      { field: 'alphaMissense', range: ['#00f', '#fff', '#f00'] },
      {
        field: 'track',
        trackId: 'sge',
        scale: 'threshold',
        domain: [-1.328, -0.748],
        range: ['#d7191c', '#fdae61', '#2c7bb6'],
        labels: ['LoF', 'Intermediate', 'Functional'],
      },
      { field: 'values', values: { 248: -2.1, 273: -1.8 } },
      {},
    ]) {
      expect(() => checkedColorSetting(liftColor({ color }))).not.toThrow()
    }
  })
})

describe('liftColor, a color given alone', () => {
  it('- takes a bare channel, a constant or one with a scale object, as written', () => {
    expect(liftColor({ value: 'red' })).toEqual({
      encoding: { color: { value: 'red' } },
      transform: [],
    })
    expect(liftColor({ field: 'plddt', scale: { type: 'linear' } })).toEqual({
      encoding: { color: { field: 'plddt', scale: { type: 'linear' } } },
      transform: [],
    })
  })

  it('- reads a colorScheme named as an Object member as none', () => {
    expect(liftColor({ colorScheme: 'constructor' })).toEqual({
      encoding: {},
      transform: [],
    })
  })
})

describe('storedColorSetting', () => {
  it('- keeps the sites mark a 3.0 alignmentDomain color drew, though it refuses the color', () => {
    expect(
      storedColorSetting({
        encoding: {
          color: { field: 'alignmentDomain', scale: { type: 'nonsense' } },
        },
      }).marks,
    ).toEqual([ALIGNMENT_SITES_MARK])
  })

  const af = {
    type: 'lookup',
    from: { trackId: 'cv' },
    ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
  }

  it('- keeps the lookups of a saved color it refuses, for a filter that tests their columns', () => {
    expect(
      storedColorSetting({
        encoding: { color: { field: 'af', scale: { type: 'nonsense' } } },
        transform: [af],
      }),
    ).toEqual({
      encoding: {},
      transform: [af],
      written: { columns: ['af'], valued: {} },
      dropped: [
        'encoding.color was dropped on load: encoding.color.scale.type is one of ordinal, linear, log, symlog, threshold',
      ],
    })
  })

  it('- keeps none of lookups that do not read either', () => {
    expect(
      storedColorSetting({
        encoding: { color: { field: 'af' } },
        transform: [af, { ...af, ops: [{ op: 'min', as: 'af' }] }],
      }),
    ).toEqual({
      encoding: {},
      transform: [],
      written: { columns: ['af', 'af'], valued: {} },
      dropped: [
        'encoding.color and transform were dropped on load: transform[1] gives the column af, which transform[0] already gives; give one of them another name with `as` or `fields`',
      ],
    })
  })
})

describe('liftColor, a 2.x legend.missingLabel', () => {
  const color = (legend: object) => ({
    encoding: { color: { field: 'value', legend } },
    transform: [{ type: 'lookup', from: { values: { 12: 'G12' } } }],
  })

  it('- lifts to legend.invalid, the name of the residues scale.invalid colors', () => {
    expect(
      checkedColorSetting(
        liftColor(color({ title: 'KRAS', missingLabel: 'rest' })),
      ).encoding.color?.legend,
    ).toEqual({ title: 'KRAS', invalid: 'rest' })
  })

  it('- beside legend.invalid, stays for the check to refuse by name', () => {
    expect(() =>
      checkedColorSetting(
        liftColor(color({ invalid: 'rest', missingLabel: 'other' })),
      ),
    ).toThrow('encoding.color.legend.missingLabel is not a member of a legend')
  })
})

describe('liftColor, a field that named a source', () => {
  const clinVarStep = SOURCE_COLORS.clinvarPathogenicCount.step
  const amStep = SOURCE_COLORS.alphaMissense.step

  it('- adds the lookup it stands for on every spelling, keeping the field as its column', () => {
    for (const input of [
      { field: 'clinvarPathogenicCount' },
      { color: { field: 'clinvarPathogenicCount' } },
      { colorScheme: 'clinvar' },
      { encoding: { color: { field: 'clinvarPathogenicCount' } } },
      {
        encoding: { color: { field: 'clinvarPathogenicCount' } },
        transform: [],
      },
    ]) {
      expect(liftColor(input)).toEqual({
        encoding: { color: { field: 'clinvarPathogenicCount' } },
        transform: [clinVarStep],
      })
    }
    expect(clinVarStep).toEqual({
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
    })
    expect(liftColor({ colorScheme: 'alphamissense' })).toEqual({
      encoding: { color: { field: 'alphaMissense' } },
      transform: [amStep],
    })
    expect(amStep).toEqual({
      type: 'lookup',
      from: { source: 'alphaMissense' },
      ops: [{ op: 'mean', field: 'score', as: 'alphaMissense' }],
    })
  })

  it('- keeps the scale written on the color and the other lookups', () => {
    const af = {
      type: 'lookup',
      from: { trackId: 'cv' },
      ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
    }
    expect(
      liftColor({
        encoding: {
          color: { field: 'alphaMissense', scale: { domainMid: 0.6 } },
        },
        transform: [af],
      }),
    ).toEqual({
      encoding: {
        color: { field: 'alphaMissense', scale: { domainMid: 0.6 } },
      },
      transform: [af, amStep],
    })
  })

  it('- adds nothing where a step already gives the column, as a session saved after the lift does', () => {
    const own = {
      type: 'lookup',
      from: { source: 'alphaMissense' },
      ops: [{ op: 'max', field: 'score', as: 'alphaMissense' }],
    }
    const setting = {
      encoding: { color: { field: 'alphaMissense' } },
      transform: [own],
    }
    expect(liftColor(setting)).toEqual(setting)
    const lifted = liftColor({ field: 'clinvarPathogenicCount' })
    expect(liftColor(lifted)).toEqual(lifted)
  })

  it('- adds the lookup of a source a filter or a mark reads, after the color’s, once each', () => {
    const read = fieldsRead({
      structures: [
        { filter: [{ field: 'alphaMissense', gte: 0.564 }] },
        { filter: [{ field: 'residue', lte: 184 }] },
      ],
      marks: [
        {
          filter: [{ field: 'clinvarPathogenicCount', gte: 1 }],
          encoding: { color: { field: 'alphaMissense' } },
        },
        { site: 'A:1', encoding: { color: { value: '#d62728' } } },
      ],
    })
    expect(read).toEqual([
      'alphaMissense',
      'residue',
      'clinvarPathogenicCount',
      'alphaMissense',
      undefined,
    ])
    expect(
      liftColor({ encoding: { color: { field: 'chain' } } }, read),
    ).toEqual({
      encoding: { color: { field: 'chain' } },
      transform: [amStep, clinVarStep],
    })
    expect(
      liftColor(
        { encoding: { color: { field: 'clinvarPathogenicCount' } } },
        read,
      ),
    ).toEqual({
      encoding: { color: { field: 'clinvarPathogenicCount' } },
      transform: [clinVarStep, amStep],
    })
    expect(storedColorSetting({}, read)).toMatchObject({
      encoding: {},
      transform: [amStep, clinVarStep],
      dropped: [],
    })
  })

  it('- reads as a setting the view takes, as storedColorSetting keeps it', () => {
    expect(
      storedColorSetting({
        encoding: { color: { field: 'clinvarPathogenicCount' } },
      }),
    ).toMatchObject({
      encoding: { color: { field: 'clinvarPathogenicCount' } },
      transform: [clinVarStep],
      dropped: [],
    })
  })
})
