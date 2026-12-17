// @vitest-environment jsdom
import { createElement } from 'react'

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'

import { GradientKey } from './ColorKey'

afterEach(() => {
  cleanup()
})

const ramp = {
  title: 'AlphaMissense pathogenicity',
  minLabel: 'Likely benign',
  maxLabel: 'Likely pathogenic',
  colors: ['#3d5a80', '#d7191c'],
  testId: 'structure-legend',
}

test('a ramp key ends with its no-value swatch on the same line', () => {
  render(
    createElement(GradientKey, {
      ...ramp,
      noValue: { label: '(no value)', color: '#cccccc' },
    }),
  )
  const key = screen.getByTestId('structure-legend')
  expect(key.textContent).toBe(
    'AlphaMissense pathogenicity:Likely benignLikely pathogenic(no value)',
  )
  const entry = screen.getByText('(no value)')
  expect(entry.parentElement).toBe(key)
  expect(entry.firstElementChild).toHaveProperty(
    'style.background',
    'rgb(204, 204, 204)',
  )
})

test('a ramp key without a no-value entry is the ramp alone', () => {
  render(createElement(GradientKey, ramp))
  expect(screen.getByTestId('structure-legend').textContent).toBe(
    'AlphaMissense pathogenicity:Likely benignLikely pathogenic',
  )
})
