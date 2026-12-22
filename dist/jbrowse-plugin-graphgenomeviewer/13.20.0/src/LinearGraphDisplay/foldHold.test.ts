import { foldServes } from './foldHold'

const STEP = Math.SQRT2

test('a cut asked for a fold of 19.6 bp, held as 20, serves one square-root-of-two step either way and lets go at the second, as a fold that rounds to itself does', () => {
  const asked = 19.6
  const steps = [-2, -1, 0, 1, 2].map(k => asked * STEP ** k)
  expect(steps.map(want => foldServes(asked, want))).toEqual([
    false,
    true,
    true,
    true,
    false,
  ])
  expect(steps.map(want => foldServes(20, want * (20 / asked)))).toEqual([
    false,
    true,
    true,
    true,
    false,
  ])
})

test('nothing held serves nothing, and a fold under 1 bp serves as 1 bp', () => {
  expect(foldServes(undefined, 20)).toBe(false)
  expect(foldServes(0.3, 1.5)).toBe(true)
  expect(foldServes(0.3, 2)).toBe(false)
})
