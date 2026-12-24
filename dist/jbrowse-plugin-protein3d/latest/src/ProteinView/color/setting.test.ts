import { viewPresets } from './resolve'
import {
  checkedColorSetting,
  colorNotices,
  givenValues,
  lookupColumns,
  missingStructureNotices,
  settingRefusals,
  transformWithoutStructure,
  valuedColumnsOf,
  valuesByPosition,
  valuesBySite,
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
      'transform[0].ops[0].op is one of mean, max, min, count, distinct, not "median"',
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

  it('- refuses distinct with no field to count the values of', () => {
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: { trackId: 't' },
            ops: [
              { op: 'distinct', as: 'alleles' },
              { op: 'distinct', field: 'ALT', as: 'alts' },
            ],
          },
        ],
      }),
    ).toEqual([
      `transform[0].ops[0] is { op: "distinct" } with no field: name the field whose distinct values it counts`,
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
      'transform[0].fields is not a member of a lookup of values keyed by residue; `as` names its one column, or give rows for several',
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
    ).toEqual(['transform[0].from.key is "position" or "site", not "residue"'])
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
      /"mean_score" is none of the view's fields \(plddt, .*, exon, residue, residueCitation, position, alphaMissense, clinvarPathogenicCount, uniprotVariantCount, alignmentDomain, alignmentSite\)/,
    )
  })

  it('- reads position, the transcript position, as a field of the view', () => {
    const s = setting({ field: 'position' })
    expect(colorNotices(s, viewPresets(s))).toEqual([])
  })

  it('- reads a categorical scheme on an ordinal scale, with or without a domain', () => {
    for (const scale of [
      { scheme: 'set2' },
      { scheme: 'okabeito', domain: ['A', 'B'] },
    ]) {
      const s = setting({ field: 'chain', scale })
      expect(colorNotices(s, viewPresets(s))).toEqual([])
    }
  })

  it("- gives the host's notice for a ramp on an ordinal scale with no domain", () => {
    const s = setting({ field: 'chain', scale: { scheme: 'reds' } })
    expect(colorNotices(s, viewPresets(s))).toEqual([
      expect.stringMatching(
        /^encoding\.color\.scale\.scheme: an ordinal scale samples a ramp once per domain value.*name a categorical scheme \(tableau10, /,
      ),
    ])
  })

  it("- gives the host's notice for a categorical scheme on a ramp or threshold", () => {
    for (const scale of [
      { type: 'linear', scheme: 'tableau10' },
      { type: 'threshold', domain: [50], scheme: 'dark2' },
    ]) {
      const s = setting({ field: 'plddt', scale })
      expect(colorNotices(s, viewPresets(s))).toEqual([
        expect.stringMatching(
          new RegExp(
            `^encoding\\.color\\.scale\\.scheme: ${scale.scheme} is a categorical scheme, which an ordinal scale paints with, and a ${scale.type} scale reads a ramp`,
          ),
        ),
      ])
    }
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
      "transform[0] names a column plddt, the view's own field (pLDDT confidence (AlphaFold)); give it another name with `as` or `fields`",
      "transform[1] names a column exon, the view's own field (Exon); give it another name with `as` or `fields`",
    ])
  })

  it('- refuses a column named residue, the author residue number the view reads as a field', () => {
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 1: 2 } }, as: 'residue' },
        ],
      }),
    ).toEqual([
      "transform[0] names a column residue, the view's own field (Residue number); give it another name with `as` or `fields`",
    ])
  })

  it('- refuses a column named position, the lookup’s key space', () => {
    const refusal =
      "transform[0] names a column position, the view's own field (Transcript position); give it another name with `as` or `fields`"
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

  it('- refuses a legend.invalid that is no string', () => {
    expect(
      settingRefusals({
        encoding: { color: { field: 'chain', legend: { invalid: 3 } } },
      }),
    ).toEqual(['encoding.color.legend.invalid is a string'])
  })
})

describe('a lookup of a named source', () => {
  function refusals(from: object, ops: readonly object[]) {
    return settingRefusals({ transform: [{ type: 'lookup', from, ops }] })
  }

  it('- takes the sources the view reads by name, and refuses another', () => {
    expect(
      refusals({ source: 'clinvar' }, [
        { op: 'distinct', field: 'substitution', as: 'cv' },
      ]),
    ).toEqual([])
    expect(
      refusals({ source: 'alphaMissense' }, [
        { op: 'max', field: 'score', as: 'am' },
        { op: 'distinct', field: 'am_class', as: 'classes' },
        { op: 'count', as: 'substitutions' },
      ]),
    ).toEqual([])
    expect(refusals({ source: 'gnomad' }, [{ op: 'count', as: 'n' }])).toEqual([
      'transform[0].from.source is one of clinvar, alphaMissense, uniprot, msa, not "gnomad"',
    ])
    expect(
      refusals({ source: 'clinvar', viewId: 'msa' }, [
        { op: 'count', as: 'n' },
      ]),
    ).toEqual([
      'transform[0].from.viewId is not a member of a lookup of a named source',
    ])
  })

  it("- reads the connected alignment's features by any field, a residue taking the smallest feature's value", () => {
    expect(
      refusals({ source: 'msa', filter: [{ field: 'kind', equal: 'site' }] }, [
        { op: 'smallest', field: 'accession', as: 'site' },
        { op: 'smallest', field: 'type', as: 'type' },
      ]),
    ).toEqual([])
    expect(
      refusals({ source: 'msa', filter: [{ field: 'kind', equal: 'motif' }] }, [
        { op: 'count', as: 'n' },
        { op: 'smallest', as: 'x' },
      ]),
    ).toEqual([
      'transform[0].from.filter[0] tests kind for "motif", which the connected alignment never writes; it takes domain, site',
      'transform[0].ops[0].op is one of smallest, not "count"',
      'transform[0].ops[1] is { op: "smallest" } with no field: name the feature field it reads, such as accession',
    ])
  })

  it('- refuses a field the source does not yield, naming those it does', () => {
    expect(
      refusals({ source: 'clinvar' }, [
        { op: 'distinct', field: 'variant', as: 'cv' },
      ]),
    ).toEqual([
      'transform[0].ops[0].field is a field of ClinVar\'s records (category, substitution), not "variant"',
    ])
    expect(
      refusals(
        { source: 'alphaMissense', filter: [{ field: 'stars', gte: 2 }] },
        [{ op: 'count', as: 'n' }],
      ),
    ).toEqual([
      'transform[0].from.filter[0].field is a field of AlphaMissense\'s records (score, am_class, substitution), not "stars"',
    ])
  })

  it('- refuses ops that do not fit the fields they read', () => {
    expect(
      refusals({ source: 'clinvar' }, [
        { op: 'mean', as: 'a' },
        { op: 'max', field: 'category', as: 'b' },
        { op: 'count', field: 'substitution', as: 'c' },
        { op: 'distinct', as: 'd' },
        { op: 'count', field: 'bogus', as: 'e' },
      ]),
    ).toEqual([
      "transform[0].ops[0].op is mean, but ClinVar's records carry no number; count them with count, or their values with distinct",
      'transform[0].ops[1].op max reads a number, and category is a name; count its values with distinct',
      'transform[0].ops[2].field is refused: count counts records and reads none',
      `transform[0].ops[3] is { op: "distinct" } with no field: name the field whose distinct values it counts`,
      'transform[0].ops[4].field is refused: count counts records and reads none',
    ])
    expect(
      refusals({ source: 'alphaMissense' }, [{ op: 'mean', as: 'am' }]),
    ).toEqual([
      'transform[0].ops[0] is { op: "mean" } with no field: name the number it reads (score)',
    ])
  })

  it('- refuses a value a closed field never takes, listing those it does', () => {
    expect(
      refusals(
        {
          source: 'alphaMissense',
          filter: [{ field: 'am_class', equal: 'likely_pathogenic' }],
        },
        [{ op: 'count', as: 'n' }],
      ),
    ).toEqual([
      'transform[0].from.filter[0] tests am_class for "likely_pathogenic", which AlphaMissense never writes; it takes LPath, Amb, LBen',
    ])
    expect(
      refusals(
        {
          source: 'clinvar',
          filter: [{ field: 'category', oneOf: ['pathogenic', 'Pathogenic'] }],
        },
        [{ op: 'count', as: 'n' }],
      ),
    ).toEqual([
      'transform[0].from.filter[0] tests category for "Pathogenic", which ClinVar never writes; it takes pathogenic, likely pathogenic, conflicting, uncertain, likely benign, benign, other',
    ])
  })

  it("- reads UniProt's features by type and description, and refuses a type UniProt never writes or a number it has none of", () => {
    expect(
      refusals(
        {
          source: 'uniprot',
          filter: [{ field: 'type', oneOf: ['Active site', 'Binding site'] }],
        },
        [{ op: 'distinct', field: 'type', as: 'site' }],
      ),
    ).toEqual([])
    // a type UniProt writes but the strip leaves uncolored, as SELENOP's
    // selenocysteines are
    expect(
      refusals(
        {
          source: 'uniprot',
          filter: [{ field: 'type', equal: 'Non-standard residue' }],
        },
        [{ op: 'count', as: 'n' }],
      ),
    ).toEqual([])
    const [typo] = refusals(
      { source: 'uniprot', filter: [{ field: 'type', equal: 'Active Site' }] },
      [{ op: 'count', as: 'n' }],
    )
    expect(typo).toMatch(
      /^transform\[0\]\.from\.filter\[0\] tests type for "Active Site", which UniProt never writes; it takes Domain, .*Active site, Binding site/,
    )
    expect(
      refusals(
        { source: 'uniprot', filter: [{ field: 'ligand', equal: 'heme' }] },
        [{ op: 'max', field: 'description', as: 'd' }],
      ),
    ).toEqual([
      'transform[0].from.filter[0].field is a field of UniProt\'s records (type, description), not "ligand"',
      'transform[0].ops[0].op max reads a number, and description is a name; count its values with distinct',
    ])
  })

  it('- refuses valid on a field every record has, and on a count or distinct column', () => {
    expect(
      refusals(
        { source: 'clinvar', filter: [{ field: 'category', valid: true }] },
        [{ op: 'count', as: 'n' }],
      ),
    ).toEqual([
      'transform[0].from.filter[0].valid is refused: every ClinVar record has a category',
    ])
    expect(
      valuedColumnsOf([
        {
          type: 'lookup',
          from: { source: 'clinvar' },
          ops: [
            { op: 'distinct', field: 'substitution', as: 'cv' },
            { op: 'count', as: 'n' },
          ],
        },
        {
          type: 'lookup',
          from: { source: 'alphaMissense' },
          ops: [{ op: 'mean', field: 'score', as: 'am' }],
        },
      ]),
    ).toEqual({
      cv: 'a distinct reads 0 where no record passes, so valid tells only whether a residue is placed; test equal: 0 for the residues with none',
      n: 'a count reads 0 where no record passes, so valid tells only whether a residue is placed; test equal: 0 for the residues with none',
    })
  })

  it('- names a column a source gives as a lookup column, so a filter may test it', () => {
    expect(
      lookupColumns([
        {
          type: 'lookup',
          from: { source: 'alphaMissense' },
          ops: [{ op: 'mean', field: 'score', as: 'am' }],
        },
      ]).map(c => [c.kind, c.name]),
    ).toEqual([['source', 'am']])
  })
})

describe('values keyed by site', () => {
  const map: ValuesLookup = {
    type: 'lookup',
    from: { key: 'site', values: { 'A:248': 'contact', 'A:52B': 'loop' } },
    as: 'part',
  }
  const rows: ValuesLookup = {
    type: 'lookup',
    from: {
      key: 'site',
      values: [
        { site: 'A:1', part: 'x', n: 1 },
        { site: 'A:1', part: 'y', structure: 1 },
        { site: 'B:2', part: 'z', structure: 2 },
      ],
    },
    fields: ['part', 'n'],
  }

  it('- reads a map and rows, and a map on the first structure alone', () => {
    expect(settingRefusals({ transform: [map] })).toEqual([])
    expect(settingRefusals({ transform: [rows] })).toEqual([])
    expect([...valuesBySite(map, 'part', 0)]).toEqual([
      ['A:248', 'contact'],
      ['A:52B', 'loop'],
    ])
    expect(valuesBySite(map, 'part', 1).size).toBe(0)
    expect(valuesBySite(map, 'other', 0).size).toBe(0)
    expect([...valuesBySite(rows, 'part', 0)]).toEqual([['A:1', 'x']])
    expect([...valuesBySite(rows, 'part', 1)]).toEqual([['A:1', 'y']])
    expect(valuesBySite(rows, 'n', 1).size).toBe(0)
    expect(givenValues(rows, 'part')).toEqual(['x', 'y', 'z'])
  })

  it('- counts a value a later one replaces for nothing, by position and by site', () => {
    const twice = (key: 'position' | 'site', at: number | string) => ({
      type: 'lookup' as const,
      from: {
        key,
        values: [
          { [key]: at, p: 'x' },
          { [key]: at, p: 5 },
        ],
      },
      fields: ['p'],
    })
    for (const step of [twice('position', 1), twice('site', 'A:1')]) {
      expect(givenValues(step as ValuesLookup, 'p')).toEqual([5])
      const setting = { encoding: {}, transform: [step as ValuesLookup] }
      expect(viewPresets(setting).p?.scale.type).toBe('linear')
    }
  })

  it('- refuses a key that names no one residue', () => {
    for (const site of ['248', 'A:248@CA', 'G:*', 'HEM', 'A']) {
      expect(
        settingRefusals({
          transform: [
            { type: 'lookup', from: { key: 'site', values: { [site]: 1 } } },
          ],
        }),
      ).toEqual([
        'transform[0].from.values is numbers or names keyed by site, a residue such as A:248',
      ])
    }
    expect(
      settingRefusals({
        transform: [
          {
            type: 'lookup',
            from: {
              key: 'site',
              values: [{ site: 'A:1', n: 1, structure: -1 }],
            },
            fields: ['n', 'site'],
          },
        ],
      }),
    ).toEqual([
      'transform[0].fields names site, the key of its rows; give the column another name',
      "transform[0].from.values is a list of rows of numbers or names, each with a site such as A:248 and, off the first structure, its structure's 0-based index",
    ])
  })

  it('- names the key that sites written without it need', () => {
    expect(
      settingRefusals({
        transform: [
          { type: 'lookup', from: { values: { 'A:248': 1 } }, as: 'a' },
          {
            type: 'lookup',
            from: { values: [{ site: 'A:248', b: 1 }] },
            fields: ['b'],
          },
        ],
      }),
    ).toEqual([
      'transform[0].from.values is numbers or names keyed by 1-based transcript position; values keyed by site take from.key "site"',
      'transform[1].from.values is a list of rows of numbers or names, each with a 1-based position; values keyed by site take from.key "site"',
    ])
  })

  it("- keeps each value on its structure when another is removed, and drops the removed one's", () => {
    const [left] = transformWithoutStructure([rows], 1)
    expect(left!.from).toEqual({
      key: 'site',
      values: [
        { site: 'A:1', part: 'x', n: 1 },
        { site: 'B:2', part: 'z', structure: 1 },
      ],
    })
    const [first] = transformWithoutStructure([map], 0)
    expect(first!.from).toEqual({ key: 'site', values: {} })
    const byPosition: ValuesLookup = {
      type: 'lookup',
      from: { values: { 1: 2 } },
    }
    expect(transformWithoutStructure([map, byPosition], 1)).toEqual([
      map,
      byPosition,
    ])
  })

  it('- says which rows name a structure the view has not got', () => {
    expect(missingStructureNotices([map, rows], 3)).toEqual([])
    expect(missingStructureNotices([map, rows], 1)).toEqual([
      'transform[1] gives values on structures[1], structures[2], and the view has 1 structure',
    ])
  })
})
