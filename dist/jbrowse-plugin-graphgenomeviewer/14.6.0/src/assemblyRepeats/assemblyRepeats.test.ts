import { bedRepeatSource } from '../repeatNames/bedSource'
import { sourceRepeatNames } from '../repeatNames/sourceNames'
import {
  assemblyRepeatsOf,
  bedAlignment,
  bedAlignments,
} from './assemblyRepeats'
import bed4 from './test_data/bed4-rows.json'

import type { FeatureReader } from '../repeatNames/bedSource'

// bed4-rows.json: three stretches of HPRC's RepeatMasker rows as BED4 lines,
// `contig start end family#class`, and the features JBrowse's BedTabixAdapter
// row code (featureData) makes of them, read through a .csi index
const MAP = {
  source: 'HPRC release 2 RepeatMasker',
  haplotypes: {
    'HG00642#2': {
      assembly: 'GCA_042028155.1',
      repeats: 'http://repeats.test/HG00642_2.rmsk.bed.gz',
      index: 'http://repeats.test/HG00642_2.rmsk.bed.gz.csi',
    },
  },
}
const LEAD = { path: 'HG00642#2#CM086618.1', start: 26051784, bp: 2921 }

const byStart = (a: { start: number }, b: { start: number }) =>
  a.start - b.start

describe('a RepeatMasker BED4 row', () => {
  test('as BedTabixAdapter makes it, is the alignment its line states: contig start and end, family and class, as (TGGTGA)n and LINE/L1 are written', () => {
    const fromLines = bed4.lines.map(line => {
      const [, start, end, name = ''] = line.split('\t')
      const [family, className] = name.split('#')
      return { family, className, start: Number(start), end: Number(end) }
    })
    expect(bedAlignments(bed4.rows)?.sort(byStart)).toEqual(
      fromLines.sort(byStart),
    )
    expect(bed4.rows.map(row => row.refName)).toContain(
      'HG00097#1#JBIRDD010000043.1',
    )
    expect(fromLines.map(a => `${a.family} ${a.className}`)).toEqual(
      expect.arrayContaining(['(TGGTGA)n Simple_repeat', 'L1M5 LINE/L1']),
    )
  })

  test('gives no alignment, and its read none, where a field is missing or does not read', () => {
    const row = { ...bed4.rows[0] }
    const without = (field: string) =>
      Object.fromEntries(Object.entries(row).filter(([k]) => k !== field))
    for (const bad of [
      without('start'),
      without('end'),
      without('name'),
      { ...row, name: 'SVA_F' },
      { ...row, name: '#Retroposon/SVA' },
      { ...row, name: 'SVA_F#' },
      { ...row, start: 1.5 },
      { ...row, start: '26051793' },
      { ...row, end: row.start },
    ]) {
      expect(bedAlignment(bad)).toBeUndefined()
      expect(bedAlignments([...bed4.rows.slice(1), bad])).toBeUndefined()
    }
    expect(bedAlignment(row)).toBeDefined()
  })
})

describe('the assembly repeats map', () => {
  test('reads as the generator writes it, and not where an entry lacks a field', () => {
    expect(assemblyRepeatsOf(MAP)).toEqual(MAP)
    expect(
      assemblyRepeatsOf({
        ...MAP,
        haplotypes: { 'HG00642#2': { assembly: 'x', repeats: 'y' } },
      }),
    ).toBeUndefined()
    expect(assemblyRepeatsOf({ haplotypes: {} })).toBeUndefined()
  })
})

describe('repeat names read from the BED files', () => {
  const reader = (asked: string[]): FeatureReader => ({
    getFeatures: region => ({
      subscribe: observer => {
        asked.push(`${region.refName}:${region.start}-${region.end}`)
        for (const row of bed4.rows.filter(r => r.refName === region.refName)) {
          observer.next({ toJSON: () => row })
        }
        observer.complete()
      },
    }),
  })

  test('read the map once, and each stretch from its haplotype’s file at the contig name as written', async () => {
    const asked: string[] = []
    const opened: unknown[] = []
    let mapReads = 0
    const source = bedRepeatSource(
      () => {
        mapReads++
        return Promise.resolve(JSON.stringify(MAP))
      },
      entry => {
        opened.push(entry)
        return Promise.resolve(reader(asked))
      },
    )
    const answer = await sourceRepeatNames(
      source,
      [LEAD, { ...LEAD, path: 'HG00642#2#CM999999.1' }],
      {},
    )
    expect(mapReads).toBe(1)
    expect(answer.haplotypes).toEqual(MAP.haplotypes)
    expect(answer.names).toEqual([
      {
        kind: 'named',
        name: {
          family: 'SVA_F',
          className: 'Retroposon/SVA',
          bp: 2521,
          of: 2921,
        },
      },
      { kind: 'none' },
    ])
    expect(asked).toEqual([
      'HG00642#2#CM086618.1:26051784-26054705',
      'HG00642#2#CM999999.1:26051784-26054705',
    ])
    expect(opened).toEqual([
      MAP.haplotypes['HG00642#2'],
      MAP.haplotypes['HG00642#2'],
    ])
  })

  test('a host with no BED tabix adapter, a file that refuses, or a row that does not read names nothing and fails', async () => {
    const map = () => Promise.resolve(JSON.stringify(MAP))
    for (const source of [
      bedRepeatSource(map, () => Promise.resolve(undefined)),
      bedRepeatSource(map, () => Promise.reject(new Error('blocked'))),
      bedRepeatSource(map, () =>
        Promise.resolve({
          getFeatures: () => ({
            subscribe: observer => {
              observer.next({
                toJSON: () => ({ start: 0, end: 10, name: 'x' }),
              })
              observer.complete()
            },
          }),
        }),
      ),
    ]) {
      expect((await sourceRepeatNames(source, [LEAD], {})).names).toEqual([
        { kind: 'failed' },
      ])
    }
  })

  test('a map that does not read rejects with why, and is read again when next asked', async () => {
    const answers = [
      () => Promise.reject(new Error('404')),
      () => Promise.resolve('not json'),
      () => Promise.resolve('{}'),
      () => Promise.resolve(JSON.stringify(MAP)),
    ]
    const source = bedRepeatSource(
      () => answers.shift()!(),
      () => Promise.resolve(reader([])),
    )
    await expect(sourceRepeatNames(source, [], {})).rejects.toThrow('404')
    await expect(sourceRepeatNames(source, [], {})).rejects.toThrow(/JSON/)
    await expect(sourceRepeatNames(source, [], {})).rejects.toThrow(/not a map/)
    expect((await sourceRepeatNames(source, [], {})).haplotypes).toEqual(
      MAP.haplotypes,
    )
  })
})
