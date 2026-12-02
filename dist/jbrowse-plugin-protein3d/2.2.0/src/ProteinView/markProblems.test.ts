import { expect, test } from 'vitest'

import {
  checkedFigure,
  checkedStoredFigure,
  distanceProblems,
  liftSurface,
  markProblems,
  readableLayers,
  surfaceProblems,
} from './markProblems'
import { drawnSurface } from './surface'

test('a partner chain drawn as its own cartoon passes', () => {
  expect(
    markProblems(
      [
        {
          site: 'G:*',
          mark: 'cartoon',
          encoding: { color: { value: '#2e9e6b' } },
        },
        { site: 'A:1101', mark: 'spheres' },
      ],
      [{ chains: ['B'] }],
    ),
  ).toEqual([])
})

test('the spelling 1.24 read is migrated to the encoding spelling', () => {
  expect(
    checkedFigure(
      {
        marks: [{ site: 'A:220', style: 'sticks', color: '#d1007a' }],
        distances: [{ a: 'A:46', b: 'A:80', color: '#111111' }],
      },
      [{}],
    ),
  ).toEqual({
    marks: [
      {
        site: 'A:220',
        mark: 'sticks',
        encoding: { color: { value: '#d1007a' } },
      },
    ],
    distances: [
      { a: 'A:46', b: 'A:80', encoding: { color: { value: '#111111' } } },
    ],
  })
})

test("a mark's 1.24 string color joins an encoding that has no color, and is refused beside one that does", () => {
  expect(
    checkedFigure(
      {
        marks: [
          {
            site: 'A:78',
            color: '#d62728',
            encoding: { size: { value: 0.5 } },
          },
        ],
      },
      [{}],
    ),
  ).toEqual({
    marks: [
      {
        site: 'A:78',
        encoding: { size: { value: 0.5 }, color: { value: '#d62728' } },
      },
    ],
  })
  expect(() =>
    checkedFigure(
      {
        marks: [
          {
            site: 'A:79',
            color: '#d62728',
            encoding: { color: { value: '#1f77b4' } },
          },
        ],
      },
      [{}],
    ),
  ).toThrow("marks[0].color is now encoding: { color: { value: '#2e9e6b' } }")
})

test("a distance's 1.24 string color joins an encoding that has no color", () => {
  expect(
    checkedFigure(
      {
        distances: [
          {
            a: 'A:46',
            b: 'A:80',
            color: '#111111',
            encoding: { strokeWidth: { value: 2 } },
          },
        ],
      },
      [{}],
    ),
  ).toEqual({
    distances: [
      {
        a: 'A:46',
        b: 'A:80',
        encoding: { strokeWidth: { value: 2 }, color: { value: '#111111' } },
      },
    ],
  })
})

test('a color that is not a string is left for the check to name', () => {
  expect(
    markProblems([{ site: 'A:1', color: { value: '#d1007a' } }], [{}]),
  ).toEqual(["marks[0].color is now encoding: { color: { value: '#2e9e6b' } }"])
})

test('a site, mark or color that does not parse is named', () => {
  expect(
    markProblems(
      [
        { site: 'not a site!', mark: { type: 'cartoon' } },
        { site: 'A:12', encoding: { color: { value: 'not a color' } } },
      ],
      [{}],
    ),
  ).toEqual([
    'marks[0].site is a site such as A:248, A:248@NH2, MOV or G:*, not not a site!',
    'marks[0].mark is one of spheres, sticks, cartoon, none, not {"type":"cartoon"}',
    'marks[1].encoding.color.value is a CSS color, not "not a color"',
  ])
})

test('a cartoon over a chain the structure already draws is refused', () => {
  const mark = { site: 'G:*', mark: 'cartoon' }
  const message =
    'marks[0] draws chain G as a cartoon over the one the structure draws; list the other chains in chains'
  expect(markProblems([mark], [{ chains: ['B', 'G'] }])).toEqual([message])
  expect(markProblems([mark], [{}])).toEqual([message])
  expect(markProblems([mark], [{ chains: ['B'] }])).toEqual([])
  // a filtered structure draws part of G, so a cartoon of the whole chain
  // adds the rest rather than covering it
  expect(
    markProblems(
      [mark],
      [{ chains: ['G'], filter: [{ field: 'residue', lte: 184 }] }],
    ),
  ).toEqual([])
})

test('checkedFigure throws every problem at once', () => {
  expect(() =>
    checkedFigure(
      {
        marks: [{ site: 'A:1', style: 'balls' }],
        distances: [{ a: 'A:1', b: '??' }],
      },
      [{}],
    ),
  ).toThrow(
    'marks[0].mark is one of spheres, sticks, cartoon, none, not "balls"; distances[0].b is a site such as A:248, A:248@NH2, MOV or G:*, not ??',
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

test('a saved session drops a mark or distance past its structures, and refuses one that is no index', () => {
  const structures = [{}, {}]
  expect(
    checkedStoredFigure(
      {
        marks: [
          { site: 'A:1', structure: 0 },
          { site: 'A:2', structure: 2 },
        ],
        distances: [{ a: 'A:1', b: 'A:2', structure: 3 }],
      },
      structures,
    ),
  ).toEqual({ marks: [{ site: 'A:1', structure: 0 }], distances: [] })
  expect(() =>
    checkedStoredFigure(
      { marks: [{ site: 'A:1', structure: '0' }] },
      structures,
    ),
  ).toThrow(
    `marks[0].structure is the index of one of the view's 2 structures, not "0"`,
  )
})

test('a label is text to write', () => {
  expect(markProblems([{ site: 'A:*', label: 'VHL' }], [{}])).toEqual([])
  expect(markProblems([{ site: 'A:*', label: ' ' }], [{}])).toEqual([
    'marks[0].label is the text to write, not " "',
  ])
})

test('a legend is text for the key', () => {
  expect(markProblems([{ site: 'A:57', legend: 'active site' }], [{}])).toEqual(
    [],
  )
  expect(markProblems([{ site: 'A:57', legend: '' }], [{}])).toEqual([
    'marks[0].legend is the text for the key, not ""',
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
        { site: 'A:1', encoding: { size: 0.5 } },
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
    'marks[9].encoding.size is an object such as { value: 0.5 }',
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

test('a 1.x surface opacity lifts, keeping the members beside it for the check to refuse', () => {
  expect(liftSurface({ opacity: 0.5 })).toEqual({
    encoding: { opacity: { value: 0.5 } },
  })
  expect(checkedFigure({ surface: { opacity: 0.5 } }, [])).toEqual({
    surface: { encoding: { opacity: { value: 0.5 } } },
  })
  expect(() =>
    checkedFigure({ surface: { opacity: 0.5, bogus: 1 } }, []),
  ).toThrow('surface.bogus is not a member of a surface')
})

test('a surface turned off with show keeps its settings, and show is a boolean', () => {
  const surface = { show: false, encoding: { opacity: { value: 0.2 } } }
  expect(surfaceProblems(surface)).toEqual([])
  expect(drawnSurface(surface)).toBeUndefined()
  expect(drawnSurface({ ...surface, show: true })).toEqual({
    ...surface,
    show: true,
  })
  expect(liftSurface({ show: false, opacity: 0.5 })).toEqual({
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

test('a 1.x opacity out of range is reported under the path the user wrote', () => {
  expect(surfaceProblems({ opacity: 2 })).toEqual([
    'surface.opacity is a number from 0 to 1, not 2',
  ])
  expect(() => checkedFigure({ surface: { opacity: '0.5' } }, [])).toThrow(
    'surface.opacity is a number from 0 to 1, not "0.5"',
  )
})

test('a surface, its encoding and its opacity are objects, not lists', () => {
  expect(surfaceProblems([])).toEqual([
    'surface is an object such as { encoding: { opacity: { value: 0.5 } } }',
  ])
  expect(surfaceProblems({ encoding: [] })).toEqual([
    'surface.encoding is an object such as { opacity: { value: 0.5 } }',
  ])
  expect(surfaceProblems({ encoding: { opacity: [] } })).toEqual([
    'surface.encoding.opacity is an object such as { value: 0.5 }',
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
        {
          site: 'A:5',
          mark: 'none',
          label: 'x',
          encoding: { size: { value: 2 } },
        },
      ],
      [{}],
    ),
  ).toEqual([
    'marks[0].encoding.strokeWidth is not a channel of a mark, which reads color and size',
    'marks[1].encoding.opacity is not a channel of a mark, which reads color and size',
    "marks[2].encoding is an object such as { color: { value: '#2e9e6b' } }",
    'marks[3].encoding.color.field is not a member of a constant color, which takes a value',
    'marks[3].encoding.color.value is a CSS color, not undefined',
    'marks[4].encoding.size is refused: a none mark draws no geometry to size',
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

test('a saved session opens as 2.1 drew it, less what the view does not read', () => {
  expect(
    checkedStoredFigure(
      {
        marks: [
          {
            site: 'A:1',
            encoding: {
              color: { value: '#d62728', legend: { title: 'x' } },
              opacity: { value: 0.5 },
              size: { value: 12 },
            },
          },
          {
            site: 'A:2',
            mark: 'none',
            label: 'x',
            encoding: { size: { value: 2 } },
          },
          {
            site: 'A:3',
            color: '#111111',
            encoding: { color: { value: '#222222' } },
          },
          { site: 'A:4', encoding: null },
          { site: 'A:5', encoding: { color: {} } },
          {
            site: 'A:6',
            style: 'none',
            label: 'y',
            encoding: { size: { value: 2 } },
          },
        ],
        distances: [
          {
            a: 'A:1',
            b: 'A:2',
            encoding: { size: { value: 3 }, strokeWidth: { value: 2 } },
          },
        ],
      },
      [{}],
    ),
  ).toEqual({
    marks: [
      { site: 'A:1', encoding: { color: { value: '#d62728' } } },
      { site: 'A:2', mark: 'none', label: 'x' },
      { site: 'A:3', encoding: { color: { value: '#222222' } } },
      { site: 'A:4' },
      { site: 'A:5' },
      { site: 'A:6', mark: 'none', label: 'y' },
    ],
    distances: [
      { a: 'A:1', b: 'A:2', encoding: { strokeWidth: { value: 2 } } },
    ],
  })
})

test('applyFigure refuses what a saved session drops', () => {
  expect(() =>
    checkedFigure(
      { marks: [{ site: 'A:1', encoding: { opacity: { value: 0.5 } } }] },
      [{}],
    ),
  ).toThrow('marks[0].encoding.opacity is not a channel of a mark')
})

test('a launch names the size it drops from a 1.24 none mark, and drops a 1.24 color that does not parse beside an encoding', () => {
  expect(
    readableLayers('marks', [
      {
        site: 'A:1',
        style: 'none',
        label: 'x',
        encoding: { size: { value: 2 } },
      },
      { site: 'A:2', color: 'zzz', encoding: { opacity: { value: 0.5 } } },
    ]),
  ).toEqual({
    readable: [{ site: 'A:1', style: 'none', label: 'x' }, { site: 'A:2' }],
    dropped: [
      'marks[0].encoding.size is refused: a none mark draws no geometry to size',
      "marks[1].color is now encoding: { color: { value: '#2e9e6b' } }",
      'marks[1].encoding.opacity is not a channel of a mark, which reads color and size',
    ],
  })
})
