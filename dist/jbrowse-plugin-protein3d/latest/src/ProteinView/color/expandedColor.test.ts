import {
  ALIGNMENT_SITES_MARK,
  fieldsRead,
  expandedColor,
  storedColorSetting,
} from './expandedColor'
import { SOURCE_COLORS } from './sources'

describe('expandedColor', () => {
  it("- leaves a column of the user's named alignmentSite alone: no sites mark over it and no second step", () => {
    const own = {
      type: 'lookup',
      from: { values: { '1': 'catalytic' } },
      as: 'alignmentSite',
    }
    expect(
      expandedColor({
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
    expect(expandedColor(setting)).toEqual(setting)
  })
})

describe('expandedColor, a color given alone', () => {
  it('- takes a bare channel, a constant or one with a scale object, as written', () => {
    expect(expandedColor({ value: 'red' })).toEqual({
      encoding: { color: { value: 'red' } },
      transform: [],
    })
    expect(
      expandedColor({ field: 'plddt', scale: { type: 'linear' } }),
    ).toEqual({
      encoding: { color: { field: 'plddt', scale: { type: 'linear' } } },
      transform: [],
    })
  })
})

describe('storedColorSetting', () => {
  it('- writes out the sites mark an alignmentDomain color draws', () => {
    expect(
      storedColorSetting({
        encoding: { color: { field: 'alignmentDomain' } },
      }).marks,
    ).toEqual([ALIGNMENT_SITES_MARK])
  })

  it('- refuses a color it cannot paint, as setColor does', () => {
    expect(() =>
      storedColorSetting({
        encoding: { color: { field: 'plddt', scale: { type: 'nonsense' } } },
      }),
    ).toThrow(
      'encoding.color.scale.type is one of ordinal, linear, log, symlog, threshold',
    )
  })
})

describe('expandedColor, a field that named a source', () => {
  const clinVarStep = SOURCE_COLORS.clinvarPathogenicCount.step
  const amStep = SOURCE_COLORS.alphaMissense.step

  it('- adds the lookup it stands for on every spelling, keeping the field as its column', () => {
    for (const input of [
      { field: 'clinvarPathogenicCount' },
      { encoding: { color: { field: 'clinvarPathogenicCount' } } },
      {
        encoding: { color: { field: 'clinvarPathogenicCount' } },
        transform: [],
      },
    ]) {
      expect(expandedColor(input)).toEqual({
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
    expect(expandedColor({ field: 'alphaMissense' })).toEqual({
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
      expandedColor({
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
    expect(expandedColor(setting)).toEqual(setting)
    const lifted = expandedColor({ field: 'clinvarPathogenicCount' })
    expect(expandedColor(lifted)).toEqual(lifted)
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
      expandedColor({ encoding: { color: { field: 'chain' } } }, read),
    ).toEqual({
      encoding: { color: { field: 'chain' } },
      transform: [amStep, clinVarStep],
    })
    expect(
      expandedColor(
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
    })
  })
})
