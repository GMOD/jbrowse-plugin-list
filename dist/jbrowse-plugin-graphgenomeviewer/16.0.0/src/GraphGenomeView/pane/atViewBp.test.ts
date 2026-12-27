import { gfaGraph } from '@jbrowse/bandage-core/gfa/gfaTables'

import { atViewBp } from './loadActions'

const plain = gfaGraph(`S\tv1\tAAAAA\tLN:i:5\tSN:Z:chr1\tSO:i:0\tSR:i:0`)
const kept = {
  ...plain,
  variantFold: {
    belowBp: 10000,
    drawn: { start: 0, end: 10_000_000, viewBp: 10_000_000 },
  },
}

test('a cut whose fold kept sites is laid out at the bp the view takes in now', () => {
  const zoomed = atViewBp(kept, 6_200_000.4)
  expect(zoomed.variantFold?.drawn?.viewBp).toBe(6_200_000)
  expect(zoomed.nodes).toBe(kept.nodes)
  // one graph a bp, so the force cache holds it
  expect(atViewBp(kept, 6_200_000)).toBe(zoomed)
})

test('the cut as cut, at its own bp, without a view, or with no kept sites', () => {
  expect(atViewBp(kept, 10_000_000)).toBe(kept)
  expect(atViewBp(kept, undefined)).toBe(kept)
  expect(atViewBp(plain, 6_200_000)).toBe(plain)
})
