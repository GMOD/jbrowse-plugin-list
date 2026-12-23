import { abgrHex } from '@jbrowse/bandage-core/renderer/colorBits'
import { threadLayers } from '@jbrowse/bandage-core/threadFold'
import {
  encodingStops,
  resolveEncoding,
} from '@jbrowse/bandage-core/walkEncoding'

import { pickColors } from './pickColors'

import type { Graph } from '@jbrowse/bandage-core/types'

const isReference = (walk: string) => walk.startsWith('mm39#')
const picks = [
  { walk: 'mm39#0#chr9' },
  { walk: 'C3H_HeJ#1#chr9' },
  { walk: 'DBA_2J#1#chr9' },
]

// a folded cut whose threads each carry the haplotypes named
const folded = (threads: Record<string, string[]>) =>
  ({
    threadFold: { belowBp: 100 },
    paths: Object.entries(threads).map(([name, members]) => ({
      name,
      nodeIds: ['1'],
      members,
    })),
  }) as unknown as Pick<Graph, 'paths' | 'threadFold'>

const colorsOn = (graph: Pick<Graph, 'paths' | 'threadFold'>) =>
  Object.fromEntries(
    threadLayers(graph, pickColors(picks, isReference)).map(layer => [
      layer.walk,
      layer.color?.value,
    ]),
  )

test('a pick keeps its colour however many pieces an earlier pick is in', () => {
  const whole = colorsOn(
    folded({
      t1: ['mm39#0#chr9'],
      t2: ['C3H_HeJ#1#chr9'],
      t3: ['DBA_2J#1#chr9'],
    }),
  )
  const pieces = colorsOn(
    folded({
      t1: ['mm39#0#chr9'],
      t2: ['C3H_HeJ#1#chr9'],
      t3: ['C3H_HeJ#1#chr9'],
      t4: ['C3H_HeJ#1#chr9'],
      t5: ['DBA_2J#1#chr9'],
    }),
  )
  expect(pieces.t5).toBe(whole.t3)
  expect(pieces.t2).toBe(whole.t2)
  // every piece of one haplotype in its one colour
  expect(new Set([pieces.t2, pieces.t3, pieces.t4]).size).toBe(1)
  expect(whole.t2).not.toBe(whole.t3)
  // the reference keeps core's grey
  expect(whole.t1).toBeUndefined()
})

test('a pick absent from the cut leaves the later picks their colours', () => {
  const all = colorsOn(
    folded({ t2: ['C3H_HeJ#1#chr9'], t3: ['DBA_2J#1#chr9'] }),
  )
  const without = colorsOn(folded({ t3: ['DBA_2J#1#chr9'] }))
  expect(without.t3).toBe(all.t3)
})

// core's flat colour for the walk at `at` among those lifted together
const flatAt = (at: number) => {
  const encoding = resolveEncoding({ walk: 'w' }, false, at, false)
  return {
    scheme: encoding.scheme,
    value: abgrHex(encodingStops(encoding)[0]!.abgr),
  }
}

test("each haplotype takes core's flat colour at its place, its family stated beside it", () => {
  expect(pickColors(picks, isReference).map(l => l.color)).toEqual([
    undefined,
    flatAt(0),
    flatAt(1),
  ])
})

test('records of one haplotype share its place', () => {
  const colored = pickColors(
    [
      { walk: 'C3H_HeJ#1#chr9:0-200' },
      { walk: 'C3H_HeJ#1#chr9:300-600' },
      { walk: 'DBA_2J#1#chr9' },
    ],
    isReference,
  )
  expect(colored.map(l => l.color)).toEqual([flatAt(0), flatAt(0), flatAt(1)])
})

test('one haplotype takes its family only, so core ramps it whole and draws its pieces in one hue', () => {
  const { scheme } = flatAt(0)
  expect(pickColors([{ walk: 'DBA_2J#1#chr9' }], isReference)).toEqual([
    { walk: 'DBA_2J#1#chr9', color: { scheme } },
  ])
  // a hovered row's haplotype in two records is still one haplotype
  expect(
    pickColors(
      [{ walk: 'DBA_2J#1#chr9:0-200' }, { walk: 'DBA_2J#1#chr9:300-600' }],
      isReference,
    ).map(l => l.color),
  ).toEqual([{ scheme }, { scheme }])
  const lone = threadLayers(
    folded({ t1: ['DBA_2J#1#chr9'], t2: ['DBA_2J#1#chr9'] }),
    pickColors([{ walk: 'DBA_2J#1#chr9' }], isReference),
  )
  expect(lone.map(l => l.color)).toEqual([{ scheme }, { scheme }])
})

test('a pick stating its colour is left to core', () => {
  const stated = {
    walk: 'DBA_2J#1#chr9',
    color: { field: 'progress' as const },
  }
  expect(pickColors([picks[1]!, stated], isReference)[1]).toBe(stated)
})

test('picks past the fourth take the next shade, not a repeat', () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ walk: `S${i}#1#chr9` }))
  const values = pickColors(many, () => false).map(l => l.color?.value)
  expect(new Set(values).size).toBe(8)
})
