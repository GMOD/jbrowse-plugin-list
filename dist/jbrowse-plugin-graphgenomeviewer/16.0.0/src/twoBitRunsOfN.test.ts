import { expect, test } from 'vitest'

import { twoBitRunsOfN } from './twoBitRunsOfN'

type Sequence = [name: string, runs: [start: number, end: number][]]

// a .2bit with its header, index and the head of each record, which is all that is
// read; `big` for a file of the other byte order, `wide` for offsets of 8 bytes
function twoBit(
  sequences: Sequence[],
  { big = false, wide = false }: { big?: boolean; wide?: boolean } = {},
) {
  const index = sequences.reduce(
    (n, [name]) => n + 1 + name.length + (wide ? 8 : 4),
    16,
  )
  const bytes = sequences.reduce(
    (n, [, runs]) => n + 8 + 8 * runs.length,
    index,
  )
  const view = new DataView(new ArrayBuffer(bytes))
  const u32 = (at: number, value: number) => {
    view.setUint32(at, value, !big)
  }
  u32(0, 0x1a412743)
  u32(4, wide ? 1 : 0)
  u32(8, sequences.length)
  let at = 16
  let record = index
  for (const [name, runs] of sequences) {
    view.setUint8(at, name.length)
    new Uint8Array(view.buffer).set(new TextEncoder().encode(name), at + 1)
    at += 1 + name.length
    if (wide) {
      view.setBigUint64(at, BigInt(record), !big)
    } else {
      u32(at, record)
    }
    at += wide ? 8 : 4
    u32(record, 1_000_000)
    u32(record + 4, runs.length)
    runs.forEach(([start, end], i) => {
      u32(record + 8 + 4 * i, start)
      u32(record + 8 + 4 * (runs.length + i), end - start)
    })
    record += 8 + 8 * runs.length
  }
  const reads: number[] = []
  return {
    reads,
    file: {
      read: (length: number, position: number) => {
        reads.push(length)
        return Promise.resolve(
          new Uint8Array(view.buffer).slice(position, position + length),
        )
      },
    },
  }
}

const CHR6: Sequence = [
  'chr6',
  [
    [0, 60_000],
    [95_020, 95_070],
  ],
]

test.each([
  ['as UCSC writes it', {}],
  ['of the other byte order', { big: true }],
  ['with offsets of 8 bytes', { wide: true }],
])('lists the runs of N of a sequence, %s', async (_, options) => {
  const { file } = twoBit([['chr1', [[5, 9]]], CHR6, ['chrM', []]], options)
  expect(await twoBitRunsOfN(file, 'chr6')).toEqual(CHR6[1])
  expect(await twoBitRunsOfN(file, 'chrM')).toEqual([])
  expect(await twoBitRunsOfN(file, 'chr7')).toBeUndefined()
})

test('an index and a list longer than one read are read on', async () => {
  const many = Array.from({ length: 9000 }, (_, i): Sequence => [
    `scaffold_${i}`,
    [],
  ])
  const runs = Array.from({ length: 2000 }, (_, i): [number, number] => [
    i * 100,
    i * 100 + 20,
  ])
  const { file, reads } = twoBit([...many, ['last', runs]])
  expect(await twoBitRunsOfN(file, 'last')).toEqual(runs)
  expect(reads.length).toBeLessThan(8)
})

test('another kind of file is refused', async () => {
  const file = { read: (n: number) => Promise.resolve(new Uint8Array(n)) }
  await expect(twoBitRunsOfN(file, 'chr1')).rejects.toThrow('not a .2bit')
})
