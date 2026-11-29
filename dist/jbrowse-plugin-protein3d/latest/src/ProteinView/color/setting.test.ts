import { viewPresets } from './resolve'
import {
  checkedColorSetting,
  colorNotices,
  lookupColumns,
  settingRefusals,
  valuesByPosition,
} from './setting'

import type { ColorSetting, ValuesLookup } from './setting'

function setting(color: object, transform: ColorSetting['transform'] = []) {
  return checkedColorSetting({ encoding: { color }, transform })
}

describe('settingRefusals', () => {
  it('- refuses members of the wrong type', () => {
    expect(
      settingRefusals({
        encoding: {
          color: {
            field: 3,
            scale: { type: 'rainbow', range: ['notacolor'], domainMin: 'a' },
            legend: { title: 4 },
          },
        },
      }),
    ).toEqual([
      'encoding.color.field is a string',
      'encoding.color.scale.range is a list of CSS colors',
      'encoding.color.scale.type is one of ordinal, linear, log, symlog, threshold',
      'encoding.color.scale.domainMin is a number',
      'encoding.color.legend.title is a string',
    ])
  })

  it('- refuses a lookup without its source', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: '' },
            ops: [{ op: 'median', as: 'm' }],
          },
          { type: 'lookup', from: { values: { 0: 1 } } },
          { type: 'filter' },
        ],
      }),
    ).toEqual([
      'transform[0].from.trackId is a track id',
      'transform[0].ops[0].op is one of mean, max, min, count',
      'transform[1].from.values is numbers or names keyed by 1-based transcript position',
      "transform[2] is a lookup step, { type: 'lookup', from, ops or fields }",
    ])
  })

  it('- refuses an op without as, naming the step and the op', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 't' },
            ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }, { op: 'count' }],
          },
          {
            type: 'lookup',
            from: { trackId: 'u' },
            ops: [{ op: 'max', field: 'INFO.AF_EXAC' }],
          },
        ],
      }),
    ).toEqual([
      "transform[0].ops[1] is { op: \"count\" } with no as: name the column it makes, such as { op: 'max', field: 'INFO.AF', as: 'af' }",
      "transform[1].ops[0] is { op: \"max\", field: \"INFO.AF_EXAC\" } with no as: name the column it makes, such as { op: 'max', field: 'INFO.AF', as: 'af' }",
    ])
  })

  it('- refuses fields on values keyed by position, naming as', () => {
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 1: 2 } }, fields: ['value'] },
        ],
      }),
    ).toEqual([
      'transform[0].fields is not a member of a lookup of values keyed by position; `as` names its one column, or give rows for several',
    ])
  })

  it('- takes rows with or without key, and refuses another key', () => {
    const rows = [{ position: 1, dms: 2 }]
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: rows }, fields: ['dms'] },
          {
            type: 'lookup',
            from: { values: rows, key: 'position' },
            fields: ['abundance'],
          },
        ],
      }),
    ).toEqual([])
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { values: rows, key: 'residue' },
            fields: ['dms'],
          },
        ],
      }),
    ).toEqual(['transform[0].from.key is "position" for rows of values'])
  })

  it('- refuses rows with no fields, and as on rows', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { values: [{ position: 1, dms: 2 }] },
            as: 'dms',
          },
        ],
      }),
    ).toEqual([
      'transform[0].as is not a member of a lookup of rows of values',
      'transform[0].fields is a list of column names',
    ])
  })

  it('- takes a default on either form, a number or a name, and refuses another', () => {
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 1: 'a' } }, default: 'rest' },
          {
            type: 'lookup',
            from: { values: [{ position: 1, dms: 2 }] },
            fields: ['dms'],
            default: 0,
          },
        ],
      }),
    ).toEqual([])
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 1: 1 } }, default: [0] },
          {
            type: 'lookup',
            from: { trackId: 't' },
            ops: [{ op: 'count', as: 'n' }],
            default: 0,
          },
        ],
      }),
    ).toEqual([
      'transform[0].default is a number or a name',
      'transform[1].default is not a member of a lookup of a genome track',
    ])
  })

  it('- names the one column of values keyed by position value, or by as', () => {
    expect(
      lookupColumns([
        { type: 'lookup', from: { values: { 1: 2 } } },
        { type: 'lookup', from: { values: { 1: 2 } }, as: 'dms' },
      ]).map(c => c.name),
    ).toEqual(['value', 'dms'])
  })

  it('- takes a setting the host grammar would only notice', () => {
    expect(
      settingRefusals({
        encoding: {
          color: { field: 'chain', scale: { type: 'linear', unknown: '#ccc' } },
        },
      }),
    ).toEqual([])
  })
})

describe('colorNotices', () => {
  it("- gives the host's notices over the view's presets", () => {
    const s = setting({
      field: 'secondaryStructure',
      scale: { domain: ['alphaHelix', 'loop'] },
    })
    expect(colorNotices(s, viewPresets(s))).toEqual([
      expect.stringMatching(
        /^encoding\.color\.scale\.domain: secondaryStructure takes only the values .* "loop"/,
      ),
    ])
  })

  it('- names a field that is no protein field or lookup column', () => {
    const s = setting({ field: 'mean_score' })
    expect(colorNotices(s, viewPresets(s))[0]).toMatch(
      /"mean_score" is none of the view's fields/,
    )
  })

  it('- notes the one member the view does not read yet, an ordinal scheme', () => {
    const s = setting({ field: 'chain', scale: { scheme: 'reds' } })
    expect(colorNotices(s, viewPresets(s))).toContain(
      'encoding.color.scale.scheme: the protein view deals an ordinal scale its palette for now, and reads no scheme there',
    )
  })

  it('- reads a scheme on a ramp, whether the scale is written or the field’s own', () => {
    const own = setting({ field: 'plddt', scale: { scheme: 'reds' } })
    expect(colorNotices(own, viewPresets(own))).toEqual([])
    const written = setting(
      {
        field: 'af',
        scale: { type: 'symlog', scheme: 'magma', domainQuantile: 0.99 },
      },
      [
        {
          type: 'lookup',
          from: { trackId: 't' },
          ops: [{ op: 'max', as: 'af' }],
        },
      ],
    )
    expect(colorNotices(written, viewPresets(written))).toEqual([])
  })
})

describe('lookup columns', () => {
  it('- are named by as, one per op', () => {
    expect(
      lookupColumns([
        {
          type: 'lookup',
          from: { trackId: 't' },
          ops: [
            { op: 'max', field: 'INFO.AF', as: 'af' },
            { op: 'count', as: 'variants' },
            { op: 'min', field: 'x', as: 'lowest' },
          ],
        },
      ]).map(c => c.name),
    ).toEqual(['af', 'variants', 'lowest'])
  })

  it('- read values keyed by position, or rows', () => {
    const compact: ValuesLookup = {
      type: 'lookup',
      from: { values: { 2: 0.5 } },
    }
    const named: ValuesLookup = { ...compact, as: 'dms' }
    const rows: ValuesLookup = {
      type: 'lookup',
      from: {
        values: [{ position: 2, dms: 0.5, abundance: 3 }],
      },
      fields: ['dms', 'abundance'],
    }
    expect([...valuesByPosition(compact, 'value')]).toEqual([[1, 0.5]])
    expect([...valuesByPosition(compact, 'dms')]).toEqual([])
    expect([...valuesByPosition(named, 'dms')]).toEqual([[1, 0.5]])
    expect([...valuesByPosition(named, 'value')]).toEqual([])
    expect([...valuesByPosition(rows, 'abundance')]).toEqual([[1, 3]])
  })
})

describe('lookup columns and the view’s fields', () => {
  it('- refuses a column named as one of the view’s own fields', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 't' },
            ops: [{ op: 'max', as: 'plddt' }],
          },
          { type: 'lookup', from: { values: { 1: 2 } }, as: 'exon' },
        ],
      }),
    ).toEqual([
      "transform[0] names a column plddt, the view's own field; give it another name with `as` or `fields`",
      "transform[1] names a column exon, the view's own field; give it another name with `as` or `fields`",
    ])
  })

  it('- refuses a column named residue, the filter’s author residue number', () => {
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 1: 2 } }, as: 'residue' },
        ],
      }),
    ).toEqual([
      "transform[0] names a column residue, which a structure's filter reads as the author residue number; give it another name with `as` or `fields`",
    ])
  })

  it('- refuses a column named position, the lookup’s key space', () => {
    const refusal =
      'transform[0] names a column position, which keys a lookup by 1-based transcript position; give it another name with `as` or `fields`'
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 1: 2 } }, as: 'position' },
        ],
      }),
    ).toEqual([refusal])
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 't' },
            ops: [{ op: 'max', as: 'position' }],
          },
        ],
      }),
    ).toEqual([refusal])
  })

  it('- refuses a column two steps both give', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 'a' },
            ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
          },
          {
            type: 'lookup',
            from: { trackId: 'b' },
            ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
          },
          { type: 'lookup', from: { values: { 1: 2 } } },
          {
            type: 'lookup',
            from: { values: [{ position: 1, value: 3 }], key: 'position' },
            fields: ['value'],
          },
        ],
      }),
    ).toEqual([
      'transform[1] gives the column af, which transform[0] already gives; give one of them another name with `as` or `fields`',
      'transform[3] gives the column value, which transform[2] already gives; give one of them another name with `as` or `fields`',
    ])
  })

  it('- refuses a column one step gives twice', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 'a' },
            ops: [
              { op: 'max', as: 'x' },
              { op: 'min', as: 'x' },
            ],
          },
        ],
      }),
    ).toEqual([
      'transform[0] gives the column x twice; give one of them another name with `as` or `fields`',
    ])
  })

  it('- takes several steps whose columns differ', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 'a' },
            ops: [{ op: 'count', as: 'n' }],
          },
          { type: 'lookup', from: { values: { 1: 2 } } },
        ],
      }),
    ).toEqual([])
  })

  it('- refuses a legend member it does not read, naming it', () => {
    expect(
      settingRefusals({
        encoding: {
          color: {
            field: 'chain',
            legend: { title: 'Chains', orient: 'left', labelFontSize: 9 },
          },
        },
      }),
    ).toEqual([
      'encoding.color.legend.orient is not a member of a legend',
      'encoding.color.legend.labelFontSize is not a member of a legend',
    ])
  })

  it('- refuses a channel member it does not read, naming it', () => {
    expect(
      settingRefusals({
        encoding: {
          color: {
            field: 'plddt',
            scheme: 'viridis',
            title: 'x',
            aggregate: 'max',
          },
        },
      }),
    ).toEqual([
      'encoding.color.scheme is not a member of a color channel',
      'encoding.color.title is not a member of a color channel',
      'encoding.color.aggregate is not a member of a color channel',
    ])
  })

  it('- refuses a channel other than color, naming it', () => {
    expect(
      settingRefusals({
        encoding: { color: { field: 'chain' }, opacity: { value: 0.5 } },
      }),
    ).toEqual([
      'encoding.opacity is not a channel the protein view reads; it reads color',
    ])
  })

  it('- refuses a missingLabel that is no string', () => {
    expect(
      settingRefusals({
        encoding: { color: { field: 'chain', legend: { missingLabel: 3 } } },
      }),
    ).toEqual(['encoding.color.legend.missingLabel is a string'])
  })
})
