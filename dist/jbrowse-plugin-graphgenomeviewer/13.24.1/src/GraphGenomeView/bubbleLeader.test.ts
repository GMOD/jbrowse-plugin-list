import { leaderBubble, leaderEnd, pinnedBubbles } from './bubbleLeader'

import type { MinigraphBubble } from '@jbrowse/bandage-core/bubbles/bubbleLine'

const bubble = (segments: string, extra: Partial<MinigraphBubble> = {}) =>
  ({ segments, start: 0, end: 10, ...extra }) as MinigraphBubble

const outer = bubble('1,2,3,4,5,6')
const inner = bubble('2,3,4')
const source = (props: Partial<Parameters<typeof leaderBubble>[0]>) => ({
  hoveredBubble: null,
  hoveredNode: null,
  litNode: null,
  selectedNode: null,
  chosenHover: 'nodes',
  bubbles: [outer, inner],
  ...props,
})
const hovering = (id: string) => ({ hoveredNode: id, litNode: id })

test('a node in nested bubbles leads to the innermost', () => {
  expect(leaderBubble(source(hovering('3+')))).toBe(inner)
  expect(leaderBubble(source(hovering('5-')))).toBe(outer)
})

test('node names are matched as written, an s prefix included', () => {
  const named = bubble('s1,s3,s9')
  expect(leaderBubble(source({ ...hovering('s3+'), bubbles: [named] }))).toBe(
    named,
  )
  expect(leaderBubble(source({ ...hovering('3+'), bubbles: [named] }))).toBe(
    null,
  )
})

test('a hovered node wins over a hovered bubble, then the selected node', () => {
  expect(
    leaderBubble(source({ hoveredBubble: outer, ...hovering('3+') })),
  ).toBe(inner)
  expect(leaderBubble(source({ hoveredBubble: outer }))).toBe(outer)
  expect(leaderBubble(source({ ...hovering('5+'), selectedNode: '3+' }))).toBe(
    outer,
  )
  expect(leaderBubble(source({ selectedNode: '3+' }))).toBe(inner)
  expect(leaderBubble(source({}))).toBeNull()
})

test('with hover off only the selection leads', () => {
  const off = {
    chosenHover: 'off',
    hoveredBubble: outer,
    hoveredNode: null,
    litNode: null,
  }
  expect(leaderBubble(source(off))).toBeNull()
  expect(leaderBubble(source({ ...off, selectedNode: '3+' }))).toBe(inner)
})

test('a covering bubble and a node in no bubble lead nowhere', () => {
  expect(
    leaderBubble(
      source({
        ...hovering('3+'),
        bubbles: [bubble('1,3,9', { covering: true })],
      }),
    ),
  ).toBeNull()
  expect(leaderBubble(source(hovering('42+')))).toBeNull()
})

describe('pinnedBubbles', () => {
  const at = (segments: string, start: number, end: number, extra = {}) =>
    bubble(segments, { start, end, ...extra })
  const del = at('10,11,12', 1000, 1053)
  const ins = at('20,21,22', 2000, 2000)
  const around = at('9,10,11,12,13', 990, 1060)

  test('a pin finds the innermost bubble within its span on its refName', () => {
    const found = pinnedBubbles(
      [{ refName: 'chr9', start: 999, end: 1054 }],
      [around, del],
      'chr9',
    )[0]!.bubble
    expect(found).toBe(del)
    expect(
      pinnedBubbles(
        [{ refName: 'chr9', start: 2000, end: 2000 }],
        [ins],
        'chr9',
      )[0]!.bubble,
    ).toBe(ins)
  })

  test('a pin finds its bubble whether it writes chr9 or 9', () => {
    expect(
      pinnedBubbles(
        [{ refName: '9', start: 999, end: 1054 }],
        [del],
        'chr9',
      )[0]!.bubble,
    ).toBe(del)
    expect(
      pinnedBubbles(
        [{ refName: 'chr9', start: 999, end: 1054 }],
        [del],
        '9',
      )[0]!.bubble,
    ).toBe(del)
  })

  test('a node picks one of several bubbles in the span', () => {
    const other = at('30,31,32', 1010, 1020)
    expect(
      pinnedBubbles(
        [{ refName: 'chr9', start: 1000, end: 1053, node: '11' }],
        [other, del],
        'chr9',
      )[0]!.bubble,
    ).toBe(del)
  })

  test('a pin on another refName, or over no bubble, finds none', () => {
    const pins = [
      { refName: 'chr1', start: 999, end: 1054 },
      { refName: 'chr9', start: 5000, end: 6000 },
      { refName: 'chr9', start: 999, end: 1054, node: '99' },
    ]
    expect(pinnedBubbles(pins, [del], 'chr9').map(p => p.bubble)).toEqual([
      undefined,
      undefined,
      undefined,
    ])
  })

  test('covering and off-reference bubbles are never pinned', () => {
    const pins = [{ refName: 'chr9', start: 0, end: 5000 }]
    expect(
      pinnedBubbles(
        pins,
        [
          at('1,2,3', 10, 20, { covering: true }),
          at('4,5,6', 30, 40, { offReference: true }),
        ],
        'chr9',
      )[0]!.bubble,
    ).toBeUndefined()
  })
})

test("a leader ends at the nearest point of its bubble's bounds, and slides along their edge off a name it would cross", () => {
  const bounds = { x0: 100, x1: 200, y0: 300, y1: 400 }
  // from above and to the right, the bounds' top right corner
  expect(leaderEnd({ x: 250, y: 0 }, bounds)).toEqual({ x: 200, y: 300 })
  // from straight above, the top edge under it, never the centre
  expect(leaderEnd({ x: 150, y: 0 }, bounds)).toEqual({ x: 150, y: 300 })
  // a tick's name in the way: the nearest point of the top edge clear of it
  const name = { x0: 170, x1: 260, y0: 200, y1: 215 }
  const end = leaderEnd({ x: 220, y: 0 }, bounds, [name])
  expect(end.y).toBe(300)
  expect(end.x).toBeLessThan(170)
  expect(end.x).toBeGreaterThan(130)
  // nowhere clear: the nearest point
  const wall = { x0: 0, x1: 1000, y0: 100, y1: 120 }
  expect(leaderEnd({ x: 220, y: 0 }, bounds, [wall])).toEqual({
    x: 200,
    y: 300,
  })
})
