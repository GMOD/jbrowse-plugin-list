import { expect, test } from 'vitest'

import { columnNamesOf, settingRefusals } from './color/setting'
import {
  checkedFigure,
  checkedStoredFigure,
  distanceProblems,
  liftSurface,
  markProblems,
  surfaceProblems,
} from './markProblems'
import { drawnSurface } from './surface'

const TEXT_EXAMPLE =
  "{ site: 'A:*', mark: 'text', encoding: { text: { value: 'VHL' } } }"

const MARK_DEFS = [
  { site: 'A:1', mark: { type: 'sphere' } },
  {
    site: 'A:2',
    mark: { type: 'text' },
    encoding: { text: { value: 'x' } },
  },
  { filter: [{ field: 'plddt', lt: 50 }], mark: { type: 'stick' } },
]

const MARK_TYPE_STRINGS = [
  { site: 'A:1', mark: 'sphere' },
  { site: 'A:2', mark: 'text', encoding: { text: { value: 'x' } } },
  { filter: [{ field: 'plddt', lt: 50 }], mark: 'stick' },
]

const FILTER_EXAMPLE = "{ mark: 'stick', filter: [{ field: 'plddt', lt: 50 }] }"

const FILTER_TEXT_EXAMPLE =
  "{ mark: 'text', filter: [{ field: 'plddt', lt: 50 }], encoding: { text: { field: 'residueName' } } }"

const pathogenic = [{ field: 'clinvarPathogenicCount', gte: 1 }]

test('a partner chain drawn as its own cartoon passes', () => {
  expect(
    markProblems(
      [
        {
          site: 'G:*',
          mark: 'cartoon',
          encoding: { color: { value: '#2e9e6b' } },
        },
        { site: 'A:1101', mark: 'sphere' },
      ],
      [{ filter: [{ field: 'chain', oneOf: ['B'] }] }],
    ),
  ).toEqual([])
})

test('a mark or distance member it does not read is refused by name', () => {
  expect(
    markProblems(
      [{ site: 'A:1', color: '#d1007a', label: 'R1', legend: 'hot' }],
      [{}],
    ),
  ).toEqual([
    'marks[0].color is not a member of a mark, which takes site, filter, structure, mark, encoding',
    'marks[0].label is not a member of a mark, which takes site, filter, structure, mark, encoding',
    'marks[0].legend is not a member of a mark, which takes site, filter, structure, mark, encoding',
  ])
  expect(
    distanceProblems([{ a: 'A:1', b: 'A:2', color: '#d1007a' }], [{}]),
  ).toEqual([
    'distances[0].color is not a member of a distance, which takes a, b, structure, encoding',
  ])
})

test('a site, mark or color that does not parse is named', () => {
  expect(
    markProblems(
      [
        { site: 'not a site!', mark: ['cartoon'] },
        { site: 'A:12', encoding: { color: { value: 'not a color' } } },
      ],
      [{}],
    ),
  ).toEqual([
    'marks[0].site is a site such as A:248, A:248@NH2, MOV or G:*, not not a site!',
    'marks[0].mark is one of sphere, stick, cartoon, text, not ["cartoon"]',
    'marks[1].encoding.color.value is a CSS color, not "not a color"',
  ])
})

test('a cartoon over a chain the structure already draws is refused', () => {
  const mark = { site: 'G:*', mark: 'cartoon' }
  const message =
    "marks[0] draws chain G as a cartoon over the one the structure draws; leave G out of the structure's chain predicate, such as { field: 'chain', oneOf: ['A'] }"
  const drawing = (...chains: string[]) => [
    { filter: [{ field: 'chain', oneOf: chains }] },
  ]
  expect(markProblems([mark], drawing('B', 'G'))).toEqual([message])
  expect(markProblems([mark], [{}])).toEqual([message])
  expect(markProblems([mark], drawing('B'))).toEqual([])
  expect(
    markProblems(
      [mark],
      [{ filter: [{ field: 'chain', equal: 'B', oneOf: ['B', 'G'] }] }],
    ),
  ).toEqual([])
  expect(
    markProblems(
      [mark],
      [
        {
          filter: [
            { field: 'chain', oneOf: ['B', 'G'] },
            { field: 'chain', equal: 'B' },
          ],
        },
      ],
    ),
  ).toEqual([])
  // a filtered structure draws part of G, so a cartoon of the whole chain
  // adds the rest rather than covering it
  expect(
    markProblems(
      [mark],
      [
        {
          filter: [
            { field: 'chain', oneOf: ['G'] },
            { field: 'residue', lte: 184 },
          ],
        },
      ],
    ),
  ).toEqual([])
})

test('checkedFigure throws every problem at once', () => {
  expect(() =>
    checkedFigure(
      {
        marks: [{ site: 'A:1', mark: 'balls' }],
        distances: [{ a: 'A:1', b: '??' }],
      },
      [{}],
    ),
  ).toThrow(
    'marks[0].mark is one of sphere, stick, cartoon, text, not "balls"; distances[0].b is a site such as A:248, A:248@NH2, MOV or G:*, not ??',
  )
})

test('a distance needs both sites', () => {
  expect(distanceProblems([{ a: 'A:46@NZ' }], [{}])).toEqual([
    'distances[0].b is a site such as A:248, A:248@NH2, MOV or G:*, not undefined',
  ])
})

test('a mark or distance on a structure the view does not have is refused', () => {
  const structures = [{}, {}]
  expect(
    markProblems(
      [
        { site: 'A:1', structure: 1 },
        { site: 'A:1', structure: 2 },
        { site: 'A:1', structure: 0.5 },
      ],
      structures,
    ),
  ).toEqual([
    "marks[1].structure is the index of one of the view's 2 structures, not 2",
    "marks[2].structure is the index of one of the view's 2 structures, not 0.5",
  ])
  expect(
    distanceProblems(
      [
        { a: 'A:1', b: 'A:2', structure: 1 },
        { a: 'A:1', b: 'A:2', structure: '1' },
      ],
      structures,
    ),
  ).toEqual([
    `distances[1].structure is the index of one of the view's 2 structures, not "1"`,
  ])
})

test('a text mark writes its encoding.text, in its color and size', () => {
  expect(
    markProblems(
      [
        {
          site: 'A:*',
          mark: 'text',
          encoding: {
            text: { value: 'VHL' },
            color: { value: '#d62728', name: 'VHL' },
            size: { value: 2 },
          },
        },
      ],
      [{}],
    ),
  ).toEqual([])
})

test('a text mark needs its text, and a geometry mark writes none', () => {
  expect(
    markProblems(
      [
        { site: 'A:*', mark: 'text' },
        { site: 'A:*', mark: 'text', encoding: { text: { value: ' ' } } },
        { site: 'A:*', mark: 'text', encoding: { text: 'VHL' } },
        {
          site: 'A:*',
          mark: 'text',
          encoding: { text: { value: 'VHL', field: 'gene' } },
        },
        { site: 'A:1', mark: 'stick', encoding: { text: { value: 'x' } } },
        { site: 'A:1', encoding: { text: { value: 'x' } } },
      ],
      [{}],
    ),
  ).toEqual([
    `marks[0] is a text mark with no encoding.text: write its text as ${TEXT_EXAMPLE}`,
    'marks[1].encoding.text.value is the text to write, not " "',
    "marks[2].encoding.text is an object such as { value: 'VHL' }",
    "marks[3].encoding.text takes a value or a field, not both: a value writes the same text on each residue, a field each residue's own",
    `marks[4].encoding.text is refused: a stick mark writes no text; add a text mark at the same site, such as ${TEXT_EXAMPLE}`,
    `marks[5].encoding.text is refused: a sphere mark writes no text; add a text mark at the same site, such as ${TEXT_EXAMPLE}`,
  ])
})

test('a name keying two colors is refused where it is written, and a saved session draws it in the first’s color', () => {
  const named = (site: string, value: string) => ({
    site,
    encoding: { color: { value, name: 'active site' } },
  })
  const marks = [named('A:1', '#d62728'), named('A:2', '#2e9e6b')]
  expect(() => checkedFigure({ marks }, [{}])).toThrow(
    `marks[1].encoding.color.name "active site" also names the color of marks[0], and the key draws one entry, in that mark's color; give each color a name of its own`,
  )
  expect(checkedStoredFigure({ marks }, [{}])).toEqual({ marks })
  const alike = [named('A:1', 'red'), named('A:2', '#FF0000')]
  expect(checkedFigure({ marks: alike }, [{}])).toEqual({ marks: alike })
})

test('a mark written as the host’s { type } is stored as its type, on every input', () => {
  expect(checkedFigure({ marks: MARK_DEFS }, [{}])).toEqual({
    marks: MARK_TYPE_STRINGS,
  })
  expect(checkedStoredFigure({ marks: MARK_DEFS }, [{}])).toEqual({
    marks: MARK_TYPE_STRINGS,
  })
})

test('a mark definition with a member other than type, or no type, is refused by name', () => {
  expect(
    markProblems(
      [
        { site: 'A:1', mark: { type: 'sphere', size: 2 } },
        { site: 'A:2', mark: {} },
        { site: 'A:3', mark: { type: 'ball' } },
      ],
      [{}],
    ),
  ).toEqual([
    'marks[0].mark.size is not a member of a mark, which takes type and atoms',
    'marks[1].mark.type is one of sphere, stick, cartoon, text, not undefined',
    'marks[2].mark is one of sphere, stick, cartoon, text, not "ball"',
  ])
})

test("a sphere or stick mark draws each residue's atoms or its side chain, by its definition's atoms", () => {
  const filter = [{ field: 'plddt', lt: 50 }]
  expect(
    checkedFigure(
      {
        marks: [
          { site: 'A:1', mark: { type: 'stick', atoms: 'sidechain' } },
          { filter, mark: { type: 'sphere', atoms: 'all' } },
        ],
      },
      [{}],
    ),
  ).toEqual({
    marks: [
      { site: 'A:1', mark: { type: 'stick', atoms: 'sidechain' } },
      { filter, mark: 'sphere' },
    ],
  })
  expect(
    markProblems(
      [
        { site: 'G:*', mark: { type: 'cartoon', atoms: 'sidechain' } },
        { site: 'A:2', mark: { type: 'stick', atoms: 'backbone' } },
        {
          site: 'A:3',
          mark: { type: 'text', atoms: 'sidechain' },
          encoding: { text: { value: 'x' } },
        },
      ],
      [{ filter: [{ field: 'chain', equal: 'A' }] }],
    ),
  ).toEqual([
    'marks[0].mark.atoms is refused on a cartoon mark: atoms picks what a sphere or stick mark draws of each residue',
    'marks[1].mark.atoms is one of all, sidechain, not "backbone"',
    'marks[2].mark.atoms is refused on a text mark: atoms picks what a sphere or stick mark draws of each residue',
  ])
})

test('a cartoon or text mark refuses atoms whatever its value, all included', () => {
  expect(
    markProblems(
      [
        { site: 'G:*', mark: { type: 'cartoon', atoms: 'all' } },
        { site: 'H:*', mark: { type: 'cartoon', atoms: 'backbone' } },
        {
          site: 'A:3',
          mark: { type: 'text', atoms: 'all' },
          encoding: { text: { value: 'x' } },
        },
      ],
      [{ filter: [{ field: 'chain', equal: 'A' }] }],
    ),
  ).toEqual([
    'marks[0].mark.atoms is refused on a cartoon mark: atoms picks what a sphere or stick mark draws of each residue',
    'marks[1].mark.atoms is refused on a cartoon mark: atoms picks what a sphere or stick mark draws of each residue',
    'marks[2].mark.atoms is refused on a text mark: atoms picks what a sphere or stick mark draws of each residue',
  ])
})

test('a constant color names its key entry with name', () => {
  const marks = [
    {
      site: 'A:57',
      encoding: { color: { value: '#1f77b4', name: 'active site' } },
    },
  ]
  expect(checkedFigure({ marks }, [{}])).toEqual({ marks })
  expect(
    markProblems(
      [
        {
          site: 'A:2',
          encoding: { color: { value: '#d62728', legend: { title: 'x' } } },
        },
        { site: 'A:3', encoding: { color: { value: '#d62728', name: ' ' } } },
      ],
      [{}],
    ),
  ).toEqual([
    "marks[0].encoding.color.legend is refused beside a value: a constant color's key entry is its name, such as { value: '#d62728', name: 'active site' }",
    'marks[1].encoding.color.name is the text for the key, not " "',
  ])
  expect(
    distanceProblems(
      [
        {
          a: 'A:1',
          b: 'A:2',
          encoding: { color: { value: '#111', name: 'x' } },
        },
      ],
      [{}],
    ),
  ).toEqual([
    'distances[0].encoding.color.name is not a member of a constant color, which takes a value',
  ])
})

test("a mark's size above 0 and at most 10 passes, and any other is named", () => {
  const sized = (value: unknown) => ({
    site: 'A:1',
    encoding: { color: { value: '#d62728' }, size: { value } },
  })
  const refusal = (i: number, value: string) =>
    `marks[${i}].encoding.size.value is a number above 0 and at most 10, a multiple of the default thickness, not ${value}`
  expect(
    markProblems(
      [
        sized(0.5),
        sized(10),
        sized(0),
        sized(-1),
        sized('0.5'),
        sized(10.5),
        sized(Infinity),
        sized(NaN),
        sized(null),
        { site: 'A:1', encoding: { size: 'big' } },
        { site: 'A:1', encoding: { size: { value: 0.5, factor: 2 } } },
      ],
      [{}],
    ),
  ).toEqual([
    refusal(2, '0'),
    refusal(3, '-1'),
    refusal(4, '"0.5"'),
    refusal(5, '10.5'),
    refusal(6, 'Infinity'),
    refusal(7, 'NaN'),
    refusal(8, 'null'),
    'marks[9].encoding.size is a number such as 0.5, or { value: 0.5 }, not "big"',
    'marks[10].encoding.size.factor is not a member of a size, which takes a value',
  ])
})

test("a distance line's strokeWidth is checked the way a mark's size is", () => {
  expect(
    distanceProblems(
      [
        {
          a: 'A:46@NZ',
          b: 'A:80@NZ',
          encoding: { color: { value: '#111111' }, strokeWidth: { value: 2 } },
        },
        { a: 'A:46@NZ', b: 'A:80@NZ', encoding: { strokeWidth: { value: 0 } } },
        { a: 'A:46@NZ', b: 'A:80@NZ', encoding: { strokeWidth: { width: 2 } } },
      ],
      [{}],
    ),
  ).toEqual([
    'distances[1].encoding.strokeWidth.value is a number above 0 and at most 10, a multiple of the default thickness, not 0',
    'distances[2].encoding.strokeWidth.width is not a member of a strokeWidth, which takes a value',
    'distances[2].encoding.strokeWidth.value is a number above 0 and at most 10, a multiple of the default thickness, not undefined',
  ])
})

test('checkedFigure refuses a mark size that is not above 0', () => {
  expect(() =>
    checkedFigure(
      { marks: [{ site: 'A:78', encoding: { size: { value: 0 } } }] },
      [{}],
    ),
  ).toThrow('marks[0].encoding.size.value is a number above 0')
})

test('a surface turned off with show keeps its settings, and show is a boolean', () => {
  const surface = { show: false, encoding: { opacity: { value: 0.2 } } }
  expect(surfaceProblems(surface)).toEqual([])
  expect(drawnSurface(surface)).toBeUndefined()
  expect(drawnSurface({ ...surface, show: true })).toEqual({
    ...surface,
    show: true,
  })
  expect(liftSurface({ show: false, encoding: { opacity: 0.5 } })).toEqual({
    show: false,
    encoding: { opacity: { value: 0.5 } },
  })
  expect(surfaceProblems({ show: 'no' })).toEqual([
    'surface.show is true or false, not "no"',
  ])
})

test('a surface that writes an encoding is not lifted, and its opacity is refused beside it', () => {
  const surface = { opacity: 0.5, encoding: { opacity: { value: 0.2 } } }
  expect(liftSurface(surface)).toBe(surface)
  expect(surfaceProblems(surface)).toEqual([
    'surface.opacity is not a member of a surface, which takes show and an encoding',
  ])
})

test('a bare number is the host’s shorthand for a value, stored as the object it stands for', () => {
  const figure = checkedFigure(
    {
      surface: { encoding: { opacity: 0.3 } },
      marks: [{ site: 'A:1', encoding: { size: 0.5 } }],
      distances: [{ a: 'A:1', b: 'A:2', encoding: { strokeWidth: 2 } }],
    },
    [{}],
  )
  expect(figure).toEqual({
    surface: { encoding: { opacity: { value: 0.3 } } },
    marks: [{ site: 'A:1', encoding: { size: { value: 0.5 } } }],
    distances: [
      { a: 'A:1', b: 'A:2', encoding: { strokeWidth: { value: 2 } } },
    ],
  })
  expect(checkedFigure(figure, [{}])).toEqual(figure)
  expect(() =>
    checkedFigure({ surface: { encoding: { opacity: 2 } } }, []),
  ).toThrow('surface.encoding.opacity.value is a number from 0 to 1, not 2')
  // a bare string is the host's shorthand for a field, not a constant
  expect(() =>
    checkedFigure(
      { marks: [{ site: 'A:1', encoding: { color: '#d62728' } }] },
      [{}],
    ),
  ).toThrow("marks[0].encoding.color is an object such as { value: '#2e9e6b' }")
})

test('a surface, its encoding and its opacity are objects, not lists', () => {
  expect(surfaceProblems([])).toEqual([
    'surface is an object such as { encoding: { opacity: { value: 0.5 } } }',
  ])
  expect(surfaceProblems({ encoding: [] })).toEqual([
    'surface.encoding is an object such as { opacity: { value: 0.5 } }',
  ])
  expect(surfaceProblems({ encoding: { opacity: [] } })).toEqual([
    'surface.encoding.opacity is a number such as 0.5, or { value: 0.5 }',
  ])
})

test('a mark or distance names a channel it does not read', () => {
  expect(
    markProblems(
      [
        { site: 'A:1', encoding: { strokeWidth: { value: 3 } } },
        { site: 'A:2', encoding: { opacity: { value: 0.5 } } },
        { site: 'A:3', encoding: 'big' },
        { site: 'A:4', encoding: { color: { field: 'plddt' } } },
      ],
      [{}],
    ),
  ).toEqual([
    'marks[0].encoding.strokeWidth is not a channel of a mark, which reads color and size',
    'marks[1].encoding.opacity is not a channel of a mark, which reads color and size',
    "marks[2].encoding is an object such as { color: { value: '#2e9e6b' } }",
    'marks[3].encoding.color.field is refused: a site mark draws one color, { value }; a mark with a filter colors by a field',
  ])
  expect(
    distanceProblems(
      [{ a: 'A:46', b: 'A:80', encoding: { size: { value: 3 } } }],
      [{}],
    ),
  ).toEqual([
    'distances[0].encoding.size is not a channel of a distance, which reads color and strokeWidth',
  ])
})

test('a mark takes any CSS color, as the view color does', () => {
  expect(
    markProblems(
      [
        { site: 'A:1', encoding: { color: { value: 'crimson' } } },
        { site: 'A:2', encoding: { color: { value: 'rgb(0, 128, 0)' } } },
      ],
      [{}],
    ),
  ).toEqual([])
})

test('a mark refuses a channel it does not read', () => {
  expect(() =>
    checkedFigure(
      { marks: [{ site: 'A:1', encoding: { opacity: { value: 0.5 } } }] },
      [{}],
    ),
  ).toThrow('marks[0].encoding.opacity is not a channel of a mark')
})

test('a mark draws at a site or on the residues a filter passes, never both and never neither', () => {
  expect(
    markProblems(
      [
        { mark: 'stick' },
        { site: 'A:12', filter: pathogenic, mark: 'stick' },
        { mark: 'text', filter: pathogenic },
        { mark: 'stick', filter: pathogenic },
      ],
      [{}],
      { columns: ['clinvarPathogenicCount'] },
    ),
  ).toEqual([
    `marks[0] names no site or filter: a mark draws at a site such as { site: 'A:248' }, or on the residues a filter passes, such as ${FILTER_EXAMPLE}`,
    'marks[1] names both a site and a filter: a mark draws at a site, or on the residues a filter passes, not both',
    `marks[2] is a text mark with no encoding.text: write its text as ${FILTER_TEXT_EXAMPLE}`,
  ])
})

test('a mark’s filter reads the residue table a structure’s filter reads, columns included', () => {
  const marks = [
    { mark: 'sphere', filter: [{ field: 'plddt', lt: 50 }] },
    { mark: 'stick', filter: [{ field: 'af', gte: 0.01 }] },
    { mark: 'stick', filter: [{ field: 'structure', equal: 'x' }] },
  ]
  expect(markProblems(marks, [{}], { columns: ['af'] })).toEqual([
    'marks[2].filter[0].field is one of plddt, chain, secondaryStructure, hydrophobicity, residueName, bFactor, moleculeType, mappedChain, exon, residue, residueCitation, position or a lookup column (af), not "structure": structure is a color field: a structure\'s filter reads its own residues, and a mark names its structure with structure',
  ])
  expect(markProblems(marks.slice(0, 2), [{}], { columns: [] })).toEqual([
    'marks[1].filter[0].field is one of plddt, chain, secondaryStructure, hydrophobicity, residueName, bFactor, moleculeType, mappedChain, exon, residue, residueCitation, position, not "af"',
  ])
  // before the view lifts its color, a launch's columns are not known yet
  expect(markProblems(marks.slice(0, 2), [{}])).toEqual([])
})

test('a filter mark colors by a field through the view color’s channel, and a site mark by one color', () => {
  expect(
    markProblems(
      [
        {
          mark: 'sphere',
          filter: pathogenic,
          encoding: {
            color: {
              field: 'alphaMissense',
              scale: { type: 'linear' },
              legend: { title: 'AlphaMissense' },
            },
          },
        },
        {
          mark: 'sphere',
          filter: pathogenic,
          encoding: { color: { field: 'residue' } },
        },
        {
          mark: 'sphere',
          filter: pathogenic,
          encoding: { color: { field: 'gnomad', scale: { type: 'bent' } } },
        },
        {
          mark: 'stick',
          filter: pathogenic,
          encoding: { color: { field: 'alignmentDomain' } },
        },
        {
          mark: 'stick',
          filter: pathogenic,
          legend: 'pathogenic',
          encoding: { color: { field: 'plddt' } },
        },
        {
          mark: 'stick',
          filter: pathogenic,
          encoding: { color: { value: '#d62728', name: 'pathogenic' } },
        },
        {
          mark: 'stick',
          filter: pathogenic,
          encoding: { color: { field: 'plddt', name: 'confidence' } },
        },
      ],
      [{}],
      { columns: ['clinvarPathogenicCount', 'alphaMissense'] },
    ),
  ).toEqual([
    'marks[2].encoding.color.scale.type is one of ordinal, linear, log, symlog, threshold',
    'marks[2].encoding.color.field is a field of the view or a lookup column (clinvarPathogenicCount, alphaMissense), not "gnomad"',
    'marks[3].encoding.color.field is a field of the view or a lookup column (clinvarPathogenicCount, alphaMissense), not "alignmentDomain"',
    'marks[4].legend is not a member of a mark, which takes site, filter, structure, mark, encoding',
    "marks[6].encoding.color.name is refused beside a field: a field color's key is its legend, such as { field, legend: { title } }",
  ])
})

test('a cartoon at a residue or on the residues a filter passes is refused, doubling the structure’s own', () => {
  expect(
    markProblems(
      [
        { mark: 'cartoon', filter: [{ field: 'chain', equal: 'G' }] },
        { mark: 'cartoon', site: 'A:248' },
      ],
      [{ filter: [{ field: 'chain', equal: 'A' }] }],
    ),
  ).toEqual(
    [0, 1].map(
      i =>
        `marks[${i}] is refused: a cartoon mark draws a whole chain, a site such as G:*, beside the structure's own cartoon, and over the residues the structure draws it doubles that cartoon; mark residues with a sphere or stick mark`,
    ),
  )
})

test('a saved filter mark keeps its field color, and a round trip is stable', () => {
  const marks = [
    {
      mark: 'sphere',
      filter: [{ field: 'af', gte: 0.01 }],
      structure: 1,
      encoding: {
        color: { field: 'af', legend: { title: 'Allele frequency' } },
        size: { value: 0.5 },
      },
    },
  ]
  const reading = { columns: ['af'] }
  const stored = checkedStoredFigure({ marks }, [{}, {}], reading)
  expect(stored).toEqual({ marks })
  expect(checkedFigure(stored, [{}, {}], reading)).toEqual(stored)
})

const PATHOGENIC_STICKS = {
  mark: 'stick',
  filter: [{ field: 'pathogenic', gte: 1 }],
  encoding: { color: { field: 'alphaMissense' } },
}

test('a mark colored by a source field reads the column its lookup gives, which the view lifts before it checks', () => {
  // per-residue-values.md, "Mark the residues the table selects"
  const transform = [
    {
      type: 'lookup',
      from: {
        source: 'clinvar',
        filter: [
          { field: 'category', oneOf: ['pathogenic', 'likely pathogenic'] },
        ],
      },
      ops: [{ op: 'distinct', field: 'substitution', as: 'pathogenic' }],
    },
    {
      type: 'lookup',
      from: { source: 'alphaMissense' },
      ops: [{ op: 'mean', field: 'score', as: 'alphaMissense' }],
    },
  ]
  expect(settingRefusals({ transform })).toEqual([])
  expect(
    markProblems([PATHOGENIC_STICKS], [{}], {
      columns: columnNamesOf(transform),
    }),
  ).toEqual([])
  expect(
    markProblems([PATHOGENIC_STICKS], [{}], {
      columns: columnNamesOf(transform.slice(0, 1)),
    }),
  ).toEqual([
    'marks[0].encoding.color.field is a field of the view or a lookup column (pathogenic), not "alphaMissense"',
  ])
})

test('a text mark with a filter writes a field of the view or a lookup column on each residue, or one value', () => {
  expect(
    markProblems(
      [
        {
          mark: 'text',
          filter: pathogenic,
          encoding: { text: { field: 'residueName' } },
        },
        {
          mark: { type: 'text' },
          filter: pathogenic,
          encoding: {
            text: { field: 'alphaMissense' },
            color: { value: '#d62728', name: 'pathogenic' },
            size: { value: 0.8 },
          },
        },
        {
          mark: 'text',
          filter: [{ field: 'plddt', lt: 50 }],
          encoding: { text: { value: '*' } },
        },
      ],
      [{}],
      { columns: ['clinvarPathogenicCount', 'alphaMissense'] },
    ),
  ).toEqual([])
})

test('a text mark writes a field only beside a filter, one known to the view, in one color', () => {
  expect(
    markProblems(
      [
        {
          site: 'A:248',
          mark: 'text',
          encoding: { text: { field: 'residueName' } },
        },
        {
          mark: 'text',
          filter: pathogenic,
          encoding: { text: { field: 'gnomad' } },
        },
        {
          mark: 'text',
          filter: pathogenic,
          encoding: { text: { field: 3 } },
        },
        {
          mark: 'text',
          filter: pathogenic,
          encoding: { text: { field: 'residue', value: 'x' } },
        },
        {
          mark: 'text',
          filter: pathogenic,
          encoding: { text: { field: 'residue', format: '.1f' } },
        },
        {
          mark: 'text',
          filter: pathogenic,
          encoding: {
            text: { field: 'residue' },
            color: { field: 'alphaMissense' },
          },
        },
        { mark: 'text', filter: pathogenic, encoding: { text: 'residue' } },
      ],
      [{}],
      { columns: ['clinvarPathogenicCount', 'alphaMissense'] },
    ),
  ).toEqual([
    `marks[0].encoding.text.field is refused: a site mark writes one text, { value }; a mark with a filter writes a field's value on each residue it passes, such as ${FILTER_TEXT_EXAMPLE}`,
    'marks[1].encoding.text.field is a field of the view or a lookup column (clinvarPathogenicCount, alphaMissense), not "gnomad"',
    'marks[2].encoding.text.field is a field of the view or a lookup column (clinvarPathogenicCount, alphaMissense), not 3',
    "marks[3].encoding.text takes a value or a field, not both: a value writes the same text on each residue, a field each residue's own",
    'marks[4].encoding.text.format is not a member of a text, which takes a value or a field',
    'marks[5].encoding.color.field is refused: a text mark writes in one color, { value }',
    "marks[6].encoding.text is an object such as { field: 'residueName' } or { value: 'VHL' }",
  ])
})

test('a filter text mark is stored as written, its text a field or a value', () => {
  const marks = [
    {
      mark: { type: 'text' },
      filter: pathogenic,
      encoding: { text: { field: 'residueName' }, size: 0.8 },
    },
    { mark: 'text', filter: pathogenic, encoding: { text: { value: '*' } } },
  ]
  expect(
    checkedFigure({ marks }, [{}], {
      columns: ['clinvarPathogenicCount'],
    }).marks,
  ).toEqual([
    {
      mark: 'text',
      filter: pathogenic,
      encoding: { text: { field: 'residueName' }, size: { value: 0.8 } },
    },
    { mark: 'text', filter: pathogenic, encoding: { text: { value: '*' } } },
  ])
})

test('a setColor that drops the column a text mark writes is refused, as one its filter tests', () => {
  expect(
    markProblems(
      [
        {
          mark: 'text',
          filter: [{ field: 'plddt', lt: 50 }],
          encoding: { text: { field: 'alphaMissense' } },
        },
      ],
      [{}],
      { freshlyWritten: false, columns: [] },
    ),
  ).toEqual([
    'marks[0].encoding.text.field is a field of the view or a lookup column, not "alphaMissense"',
  ])
})
