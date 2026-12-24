import { expect, test } from 'vitest'

import { plddtBand } from './presets'

test('a pLDDT names the AlphaFold band its key names', () => {
  expect([45, 50, 69.9, 70, 90, 100].map(plddtBand)).toEqual([
    'Very low (< 50)',
    'Low (50–70)',
    'Low (50–70)',
    'Confident (70–90)',
    'Very high (≥ 90)',
    'Very high (≥ 90)',
  ])
})
