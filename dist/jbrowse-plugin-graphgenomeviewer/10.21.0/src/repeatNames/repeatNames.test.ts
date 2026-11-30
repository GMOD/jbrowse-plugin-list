import {
  EMPTY_LEDGER,
  FAILED_FILES_BEFORE_STOP,
  ledgerAfter,
  mayAsk,
  repeatReadKey,
  siteNameCarriers,
  siteNameOf,
  siteNamesOf,
} from './repeatNames'

const SVA_F = {
  family: 'SVA_F',
  className: 'Retroposon/SVA',
  bp: 2521,
  of: 2921,
}
const LEAD = { path: 'HG00642#2#CM086618.1', start: 26051784, bp: 2921 }
const NAMED = {
  'HG00642#2': {
    assembly: 'GCA_042028155.1',
    repeats: 'https://repeats.test/HG00642_2.rmsk.bed.gz',
  },
}

describe('a named site', () => {
  test('is named from the most carried length of the haplotypes named, first by path name, and only where its length is placed', () => {
    const graph = {
      nodes: [
        {
          id: 'n',
          carriers: [
            { path: 'HG00097#1#CM094061.1', start: 0, bp: 2921 },
            LEAD,
          ],
        },
        { id: 'm', carriers: [LEAD] },
        { id: 'plain' },
      ],
    }
    expect(siteNameCarriers(graph, ['n', 'n', 'plain'], NAMED, 8)).toEqual([
      { node: 'n', carrier: LEAD, named: NAMED['HG00642#2'] },
    ])
    expect(siteNameCarriers(graph, ['n', 'm'], NAMED, 1)).toHaveLength(1)
  })

  test('the lead SVA_F insertion at chr2:25,999,420 reads its chip and hover', () => {
    expect(siteNameOf(LEAD, SVA_F, 'GCA_042028155.1')).toEqual({
      chip: 'SVA_F · HG00642#2',
      lines: [
        'RepeatMasker: SVA_F, Retroposon/SVA',
        "2,521 of HG00642#2's 2,921 bp",
        'HG00642#2#CM086618.1:26,051,785-26,054,705',
        'Assembly GCA_042028155.1',
        'Other haplotypes here are not named',
      ],
    })
  })
})

describe('the named sites of a graph', () => {
  const OTHER = { path: 'HG00642#2#CM086618.1', start: 900_000, bp: 2921 }
  const graph = {
    nodes: [
      { id: 'lead', carriers: [LEAD] },
      { id: 'other', carriers: [OTHER] },
    ],
  }
  const repeats = NAMED['HG00642#2'].repeats

  test('are the sites whose carrier stretch was read from its haplotype’s file, each by what was read for it', () => {
    const names = new Map([
      [repeatReadKey(repeats, LEAD), SVA_F],
      [repeatReadKey(repeats, OTHER), null],
    ])
    expect([...siteNamesOf(graph, NAMED, names)]).toEqual([
      ['lead', siteNameOf(LEAD, SVA_F, 'GCA_042028155.1')],
    ])
  })

  test('name no site whose stretch was not read, nor one read from another file', () => {
    expect(
      siteNamesOf(
        graph,
        NAMED,
        new Map([[repeatReadKey(repeats, OTHER), SVA_F]]),
      ).get('lead'),
    ).toBeUndefined()
    expect(
      siteNamesOf(
        graph,
        NAMED,
        new Map([
          [repeatReadKey('https://elsewhere.test/x.bed.gz', LEAD), SVA_F],
        ]),
      ).size,
    ).toBe(0)
  })
})

describe('the ledger of what a session has read', () => {
  const SVA = { family: 'SVA_F', className: 'Retroposon/SVA', bp: 9, of: 10 }

  test('keeps each answer by its read, a name or none, and each file that failed', () => {
    const named = ledgerAfter(EMPTY_LEDGER, 'a', 'a c:0-10', {
      kind: 'named',
      name: SVA,
    })
    const none = ledgerAfter(named, 'a', 'a c:20-30', { kind: 'none' })
    const failed = ledgerAfter(none, 'b', 'b c:0-10', { kind: 'failed' })
    expect([...failed.names]).toEqual([
      ['a c:0-10', SVA],
      ['a c:20-30', null],
    ])
    expect(mayAsk(failed, 'a')).toBe(true)
    expect(mayAsk(failed, 'b')).toBe(false)
  })

  test('stops asking any file once three files fail one after another, and a file answering between failures resets the count', () => {
    expect(FAILED_FILES_BEFORE_STOP).toBe(3)
    const ask = (files: string[], answering: Set<string>) => {
      let ledger = EMPTY_LEDGER
      const asked: string[] = []
      for (const file of files) {
        if (mayAsk(ledger, file)) {
          asked.push(file)
          ledger = ledgerAfter(
            ledger,
            file,
            `${file} c:0-10`,
            answering.has(file) ? { kind: 'none' } : { kind: 'failed' },
          )
        }
      }
      return { asked, stopped: ledger.stopped }
    }
    expect(ask(['f1', 'f2', 'f3', 'f4', 'f5'], new Set())).toEqual({
      asked: ['f1', 'f2', 'f3'],
      stopped: true,
    })
    expect(ask(['f1', 'f2', 'ok', 'f3', 'f4'], new Set(['ok']))).toEqual({
      asked: ['f1', 'f2', 'ok', 'f3', 'f4'],
      stopped: false,
    })
  })
})
