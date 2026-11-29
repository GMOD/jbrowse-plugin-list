import { liftColor, storedColorSetting } from './liftColor'
import { checkedColorSetting } from './setting'

describe('liftColor', () => {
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
      transform: [],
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
    ).toEqual({ encoding: {}, transform: [af] })
  })

  it('- keeps none of lookups that do not read either', () => {
    expect(
      storedColorSetting({
        encoding: { color: { field: 'af' } },
        transform: [af, { ...af, ops: [{ op: 'min', as: 'af' }] }],
      }),
    ).toEqual({ encoding: {}, transform: [] })
  })
})
