import Adapter from './GfaTabixAdapter.ts'
import configSchema from './configSchema.ts'

import type { RepeatNameSource } from '../repeatNames/sourceNames'

const prefix = require
  .resolve('./test_data/walks8/rejoin.GRCh38.walks.gz')
  .replace(/\.walks\.gz$/, '')
const local = (path: string) => ({
  localPath: path,
  locationType: 'LocalPathLocation',
})
const NAMED = {
  'HG00642#2': { assembly: 'GCA_042028155.1', repeats: 'r/HG00642_2' },
  'HG01109#1': { assembly: 'GCA_018504645.2', repeats: 'r/HG01109_1' },
}
// the lead SVA_F insertion's alignments over its 2,921 bp, as HPRC's .out has
// them
const LEAD = { path: 'HG00642#2#CM086618.1', start: 26051784, bp: 2921 }
const LEAD_ALIGNMENTS = [
  { family: 'AluSx', className: 'SINE/Alu', start: 26051610, end: 26051790 },
  {
    family: 'SVA_F',
    className: 'Retroposon/SVA',
    start: 26051793,
    end: 26054314,
  },
  {
    family: '(GGGAGA)n',
    className: 'Simple_repeat',
    start: 26054314,
    end: 26054695,
  },
]

// The adapter with `source` where its names come from
class Named extends Adapter {
  constructor(source: RepeatNameSource | undefined) {
    super(
      configSchema.create({
        walksLocation: local(`${prefix}.walks.gz`),
        walksIndex: local(`${prefix}.walks.gz.idx`),
      }),
    )
    this.repeatNameSource = source
  }
}

// a source naming HG00642#2 and HG01109#1: the lead stretch has its
// alignments, any other none, and HG01109#1's file refuses every read
function fakeSource() {
  const asked: string[] = []
  const source: RepeatNameSource = {
    haplotypes: () => Promise.resolve(NAMED),
    alignments: (haplotype, region) => {
      asked.push(`${haplotype} ${region.refName}:${region.start}-${region.end}`)
      return haplotype === 'HG01109#1'
        ? Promise.reject(new Error('refused'))
        : Promise.resolve(
            region.refName === LEAD.path && region.start === LEAD.start
              ? LEAD_ALIGNMENTS
              : [],
          )
    },
  }
  return { source, asked }
}

test("the adapter names each carrier stretch from its haplotype's file, one at a time on the contig as the walk file names it: a name, none, or failed", async () => {
  const { source, asked } = fakeSource()
  const answer = await new Named(source).getRepeatNames([
    LEAD,
    { ...LEAD, start: 0 },
    { path: 'HG01109#1#CM092085.1', start: 26044987, bp: 2781 },
  ])
  expect(answer.haplotypes).toEqual(NAMED)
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
    { kind: 'failed' },
  ])
  expect(asked).toEqual([
    'HG00642#2 HG00642#2#CM086618.1:26051784-26054705',
    'HG00642#2 HG00642#2#CM086618.1:0-2921',
    'HG01109#1 HG01109#1#CM092085.1:26044987-26047768',
  ])
})

test('asked no stretch, the adapter says which haplotypes it names, and a carrier of a haplotype it does not name fails unasked', async () => {
  const { source, asked } = fakeSource()
  expect(await new Named(source).getRepeatNames([])).toEqual({
    haplotypes: NAMED,
    names: [],
  })
  expect(
    (
      await new Named(source).getRepeatNames([
        { path: 'HG00097#1#CM094061.1', start: 0, bp: 10 },
      ])
    ).names,
  ).toEqual([{ kind: 'failed' }])
  expect(asked).toEqual([])
})

test('with no source the adapter names no haplotype and fails every stretch', async () => {
  expect(await new Named(undefined).getRepeatNames([LEAD])).toEqual({
    haplotypes: undefined,
    names: [{ kind: 'failed' }],
  })
})

test('an aborted request rejects rather than answering failed', async () => {
  const controller = new AbortController()
  const { source } = fakeSource()
  const aborting: RepeatNameSource = {
    ...source,
    alignments: () => {
      controller.abort()
      return Promise.reject(new Error('aborted'))
    },
  }
  await expect(
    new Named(aborting).getRepeatNames([LEAD], { signal: controller.signal }),
  ).rejects.toThrow()
})
