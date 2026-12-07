import { parseGFA } from '@jbrowse/bandage-core/gfa-core/index'
import { convertGFAToGraph } from '@jbrowse/bandage-core/gfa/gfaConverter'
import { buildNeighbors } from '@jbrowse/bandage-core/referenceSpan'

import { spanIn } from './graphViews'

// chr1 runs v1 -> v2; `bubble` is inserted between v1 and v2, and
// `edge` leaves v2 at the window's edge with no flank past it
const GFA = `S\tv1\tAAAAA\tLN:i:5\tSN:Z:chr1\tSO:i:0\tSR:i:0
S\tv2\tCCCCC\tLN:i:5\tSN:Z:chr1\tSO:i:5\tSR:i:0
S\tbubble\tGGG\tLN:i:3\tSN:Z:alt\tSO:i:0\tSR:i:1
S\tedge\tTTTT\tLN:i:4\tSN:Z:alt\tSO:i:0\tSR:i:1
L\tv1\t+\tv2\t+\t0M
L\tv1\t+\tbubble\t+\t0M
L\tbubble\t+\tv2\t+\t0M
L\tv2\t+\tedge\t+\t0M`

const graph = convertGFAToGraph(parseGFA(GFA))
const nodeById = new Map(graph.nodes.map(node => [node.id, node]))
const neighbors = buildNeighbors(graph)

test('a node takes the span the data gives it: its own, or between two flanks', () => {
  expect(spanIn('v2+', nodeById, neighbors, undefined)).toEqual({
    start: 5,
    end: 10,
  })
  expect(spanIn('bubble+', nodeById, neighbors, undefined)).toEqual({
    start: 5,
    end: 5,
  })
})

test('a node with one flank in the window has no span', () => {
  expect(spanIn('edge+', nodeById, neighbors, undefined)).toBeUndefined()
})

// chr18:20,767,157: the flanks of a fold's insertion abut, though every
// carrier leaves out 168 bp of the reference there
test("a fold's node off the reference spans what its carriers replace, and nothing where it does not say", () => {
  const folded = new Map(nodeById)
  folded.set('bubble+', {
    ...nodeById.get('bubble+')!,
    replaces: { start: 5, end: 8 },
  })
  expect(spanIn('bubble+', folded, neighbors, [])).toEqual({
    start: 5,
    end: 8,
  })
  expect(spanIn('v2+', folded, neighbors, [])).toEqual({ start: 5, end: 10 })
  expect(spanIn('edge+', folded, neighbors, [])).toBeUndefined()
})
