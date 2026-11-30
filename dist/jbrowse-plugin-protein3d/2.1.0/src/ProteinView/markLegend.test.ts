import { expect, test } from 'vitest'

import { markLegend } from './markLegend'

test('marks with the same legend text share one entry', () => {
  expect(
    markLegend([
      {
        site: 'A:57',
        legend: 'active site',
        encoding: { color: { value: '#d62728' } },
      },
      {
        site: 'A:102',
        legend: 'active site',
        encoding: { color: { value: '#d62728' } },
      },
      { site: 'A:195', legend: 'ligand', mark: 'sticks' },
    ]),
  ).toEqual([
    { label: 'active site', color: '#d62728' },
    { label: 'ligand', color: '#f28e2b' },
  ])
})

test('a mark without legend text has no entry', () => {
  expect(markLegend([{ site: 'A:57' }])).toEqual([])
  expect(markLegend(undefined)).toEqual([])
})
