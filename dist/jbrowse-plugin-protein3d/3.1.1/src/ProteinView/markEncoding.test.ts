import { expect, test } from 'vitest'

import { encodedColor } from './markEncoding'

test('a CSS color paints as the opaque hex Mol* reads', () => {
  expect(encodedColor({ color: { value: 'crimson' } }, '#000000')).toBe(
    '#dc143c',
  )
  expect(
    encodedColor({ color: { value: 'rgba(0, 128, 0, 0.5)' } }, '#000000'),
  ).toBe('#008000')
  expect(encodedColor({ color: { value: '#2e9e6b' } }, '#000000')).toBe(
    '#2e9e6b',
  )
  expect(encodedColor(undefined, '#f28e2b')).toBe('#f28e2b')
})
