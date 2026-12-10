import { expect, test } from 'vitest'

import { DEFAULT_MARK_COLOR } from './residueMarks'
import { upgradeSnapshot } from './upgradeSnapshot'

test('a current snapshot passes through as it is', () => {
  const snapshot = {
    type: 'ProteinView',
    structures: [
      { url: 'a.cif', show: false, filter: [{ field: 'residue', lte: 9 }] },
    ],
    encoding: { color: { field: 'plddt', legend: { invalid: 'none' } } },
    transform: [],
    marks: [
      {
        site: 'A:1',
        mark: 'sphere',
        encoding: { color: { value: '#d62728', name: 'hot' } },
      },
      { site: 'A:2', mark: 'text', encoding: { text: { value: 'R2' } } },
    ],
    distances: [{ a: 'A:1', b: 'A:2' }],
    surface: { encoding: { opacity: { value: 0.3 } } },
  }
  expect(upgradeSnapshot(snapshot)).toEqual({ snapshot, notices: [] })
})

test('a 2.x structure hidden and a 3.x predicate range read as show and gte, lte', () => {
  expect(
    upgradeSnapshot({
      structures: [
        {
          url: 'a.cif',
          hidden: true,
          filter: [{ field: 'plddt', range: [0, 100], gte: 70 }],
        },
      ],
      transform: [
        {
          type: 'lookup',
          from: {
            trackId: 't',
            filter: [{ field: 'INFO.AF', range: [0.1, 1] }],
          },
          ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
        },
      ],
    }).snapshot,
  ).toEqual({
    structures: [
      {
        url: 'a.cif',
        show: false,
        filter: [{ field: 'plddt', gte: 70, lte: 100 }],
      },
    ],
    transform: [
      {
        type: 'lookup',
        from: {
          trackId: 't',
          filter: [{ field: 'INFO.AF', gte: 0.1, lte: 1 }],
        },
        ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
      },
    ],
  })
})

test('a 2.x colorScheme reads as its field, and a 1.36 flat color is named for the banner', () => {
  expect(upgradeSnapshot({ colorScheme: 'alphamissense' })).toEqual({
    snapshot: { encoding: { color: { field: 'alphaMissense' } } },
    notices: [],
  })
  const flat = upgradeSnapshot({ color: { field: 'track', trackId: 't' } })
  expect(flat.snapshot).toEqual({})
  expect(flat.notices).toHaveLength(1)
})

test('a 2.x legend.missingLabel reads as legend.invalid, on the view and a mark', () => {
  const legend = { title: 'x', missingLabel: 'none' }
  expect(
    upgradeSnapshot({
      encoding: { color: { field: 'plddt', legend } },
      marks: [
        {
          mark: 'sphere',
          filter: [{ field: 'plddt', lt: 50 }],
          encoding: { color: { field: 'plddt', legend } },
        },
      ],
    }).snapshot,
  ).toEqual({
    encoding: {
      color: { field: 'plddt', legend: { title: 'x', invalid: 'none' } },
    },
    marks: [
      {
        mark: 'sphere',
        filter: [{ field: 'plddt', lt: 50 }],
        encoding: {
          color: { field: 'plddt', legend: { title: 'x', invalid: 'none' } },
        },
      },
    ],
  })
})

test('1.24 and 2.x marks and distances read in the encoding spelling', () => {
  expect(
    upgradeSnapshot({
      marks: [
        { site: 'A:1', style: 'stick', color: '#d1007a' },
        { site: 'A:2', mark: 'spheres', legend: 'active site' },
        { site: 'A:3', mark: 'none', label: 'VHL', color: '#111111' },
        { site: 'A:4', mark: 'none' },
        {
          site: 'A:5',
          mark: 'sphere',
          label: 'G12',
          encoding: { color: { value: '#222222' } },
        },
      ],
      distances: [{ a: 'A:1', b: 'A:2', color: '#333333' }],
      surface: { show: false, opacity: 0.5 },
    }).snapshot,
  ).toEqual({
    marks: [
      { site: 'A:1', mark: 'stick', encoding: { color: { value: '#d1007a' } } },
      {
        site: 'A:2',
        mark: 'sphere',
        encoding: {
          color: { value: DEFAULT_MARK_COLOR, name: 'active site' },
        },
      },
      {
        site: 'A:3',
        mark: 'text',
        encoding: { text: { value: 'VHL' }, color: { value: '#111111' } },
      },
      {
        site: 'A:5',
        mark: 'sphere',
        encoding: { color: { value: '#222222' } },
      },
      {
        site: 'A:5',
        mark: 'text',
        encoding: { text: { value: 'G12' }, color: { value: '#222222' } },
      },
    ],
    distances: [
      { a: 'A:1', b: 'A:2', encoding: { color: { value: '#333333' } } },
    ],
    surface: { show: false, encoding: { opacity: { value: 0.5 } } },
  })
})
