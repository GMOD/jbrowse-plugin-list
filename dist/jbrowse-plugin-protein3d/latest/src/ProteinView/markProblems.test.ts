import { expect, test } from 'vitest'

import {
  checkedFigure,
  checkedStoredFigure,
  distanceProblems,
  liftSurface,
  markProblems,
  surfaceProblems,
} from './markProblems'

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

test('a color that is not a string is left for the check to name', () => {
  expect(
    markProblems([{ site: 'A:1', color: { value: '#d1007a' } }], [{}]),
  ).toEqual(["marks[0].color is now encoding: { color: { value: '#rrggbb' } }"])
})

test('a site, mark or color that does not parse is named', () => {
  expect(
    markProblems(
      [
        { site: 'not a site!', mark: { type: 'cartoon' } },
        { site: 'A:12', encoding: { color: { value: 'green' } } },
      ],
      [{}],
    ),
  ).toEqual([
    'marks[0].site is a site such as A:248, A:248@NH2, MOV or G:*, not not a site!',
    'marks[0].mark is one of spheres, sticks, cartoon, none, not {"type":"cartoon"}',
    'marks[1].encoding.color.value is a #rrggbb color, not "green"',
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

test('a surface that writes an encoding is not lifted, and its opacity is refused beside it', () => {
  const surface = { opacity: 0.5, encoding: { opacity: { value: 0.2 } } }
  expect(liftSurface(surface)).toBe(surface)
  expect(surfaceProblems(surface)).toEqual([
    'surface.opacity is not a member of a surface, which takes an encoding',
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
