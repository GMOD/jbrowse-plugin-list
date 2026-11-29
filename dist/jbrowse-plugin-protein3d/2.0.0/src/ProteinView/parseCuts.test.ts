import { expect, test } from 'vitest'

import { parseCuts } from './parseCuts'

test('cuts are numbers, each above the last', () => {
  expect(parseCuts('-1.328, -0.748')).toEqual([-1.328, -0.748])
  expect(parseCuts('1 2;3')).toEqual([1, 2, 3])
  expect(parseCuts('2, 1')).toBeUndefined()
  expect(parseCuts('1, a')).toBeUndefined()
  expect(parseCuts('')).toBeUndefined()
})
