import {
  PLANTED_SHIFTS,
  basesVerdict,
  contigsCheck,
  faiLengths,
  outRow,
  walkContigs,
} from './repeatsFile'
import hg00642 from './test_data/HG00642-2.chr6.bases.json'

// HPRC's RepeatMasker .out over HG00642#2's SVA_F insertion at
// chr2:25,999,420, its three-line header repeated between its lines as it
// recurs through the file
const OUT = [
  '   SW   perc perc perc  query                        position in query              matching                           repeat              position in repeat',
  'score   div. del. ins.  sequence                     begin    end          (left)   repeat                             class/family      begin  end    (left)     ID',
  '',
  ' 1019   14.5  6.7  0.5  HG00642#2#CM086618.1   26051611  26051790 (216739508) C AluSx                                 SINE/Alu              (1)     311     121  38171  ',
  ' 6723    7.4  2.1  7.2  HG00642#2#CM086618.1   26051794  26054314 (216736984) C SVA_F                                 Retroposon/SVA        (0)    1375      58  38172  ',
  '',
  '   SW   perc perc perc  query                        position in query              matching                           repeat              position in repeat',
  'score   div. del. ins.  sequence                     begin    end          (left)   repeat                             class/family      begin  end    (left)     ID',
  '',
  '  447    0.0  0.0  0.0  HG00642#2#CM086618.1   26054315  26054695 (216736603) + (GGGAGA)n                             Simple_repeat           1     381     (0)  38173  ',
  ' 1044    9.8  0.0  0.0  HG00642#2#CM086618.1   26054698  26054830 (216736468) C AluSp                                 SINE/Alu            (179)     134       2  38174  ',
]

describe('a RepeatMasker .out', () => {
  test('gives a BED4 row per alignment, 0-based half-open and named family#class, and skips its header wherever it comes', () => {
    expect(OUT.flatMap(line => outRow(line)?.bed ?? [])).toEqual([
      'HG00642#2#CM086618.1\t26051610\t26051790\tAluSx#SINE/Alu',
      'HG00642#2#CM086618.1\t26051793\t26054314\tSVA_F#Retroposon/SVA',
      'HG00642#2#CM086618.1\t26054314\t26054695\t(GGGAGA)n#Simple_repeat',
      'HG00642#2#CM086618.1\t26054697\t26054830\tAluSp#SINE/Alu',
    ])
    expect(OUT.filter(line => outRow(line) === undefined)).toHaveLength(
      OUT.length - 4,
    )
  })

  test('states each contig’s length as an alignment’s end and what it leaves', () => {
    expect(new Set(OUT.flatMap(line => outRow(line)?.length ?? []))).toEqual(
      new Set([242791298]),
    )
  })
})

describe('the contigs check', () => {
  const walked =
    walkContigs(
      'W\tHG00642\t2\tCM086618.1\t0\t1000\t>1\nW\tHG00642\t2\tCM086618.1\t5000\t9000\t>2\nW\tHG01109\t1\tCM1\t0\t5\t>3\n',
    ).get('HG00642#2') ?? new Map<string, number>()
  const fai = faiLengths('HG00642#2#CM086618.1\t242791298\t22\t60\t61\n')

  test('passes where every walk contig is in the .out at its assembly’s length and the walks stay inside it', () => {
    expect([...walked]).toEqual([['HG00642#2#CM086618.1', 9000]])
    expect(
      contigsCheck(walked, new Map([['HG00642#2#CM086618.1', 242791298]]), fai),
    ).toEqual({ unannotated: [], problem: undefined })
  })

  test('lists, and passes, a walk contig its assembly does not name by that name, as the walk file’s mitochondrion JBHDSU010000072.2 beside the assembly’s .1', () => {
    const withMito = new Map([
      ...walked,
      ['HG00642#2#JBHDSU010000072.2', 16564],
    ])
    expect(
      contigsCheck(
        withMito,
        new Map([
          ['HG00642#2#CM086618.1', 242791298],
          ['HG00642#2#JBHDSU010000072.1', 16564],
        ]),
        faiLengths(
          'HG00642#2#CM086618.1\t242791298\t22\t60\t61\nHG00642#2#JBHDSU010000072.1\t16564\t3083373552\t60\t61\n',
        ),
      ),
    ).toEqual({
      unannotated: ['HG00642#2#JBHDSU010000072.2'],
      problem: undefined,
    })
  })

  test('fails where a walk contig of the assembly is missing from the .out, of another length, or walked past its end', () => {
    expect(contigsCheck(walked, new Map(), fai).problem).toMatch(
      /is in the assembly and not in it/,
    )
    expect(
      contigsCheck(walked, new Map([['HG00642#2#CM086618.1', 242791297]]), fai)
        .problem,
    ).toMatch(/242791297 bp in it and 242791298 bp in the assembly/)
    expect(
      contigsCheck(
        walked,
        new Map([['HG00642#2#CM086618.1', 8000]]),
        faiLengths('HG00642#2#CM086618.1\t8000\t22\t60\t61\n'),
      ).problem,
    ).toMatch(/walked to 9000, past its 8000 bp/)
    expect(contigsCheck(new Map(), new Map(), fai).problem).toMatch(
      /no contigs/,
    )
    expect(contigsCheck(walked, new Map(), new Map()).problem).toMatch(
      /no contigs of it in its assembly/,
    )
  })
})

describe('the bases check', () => {
  const { hapStart, ownBp, start, bases } = hg00642
  const contigAt = (shift: number) => {
    const at = hapStart + shift - start
    return at < 0 || at + ownBp > bases.length
      ? undefined
      : bases.slice(at, at + ownBp)
  }

  test('trusts a stretch the same as its contig at its start and different at each planted shift', () => {
    const own = contigAt(0) ?? ''
    expect(own).toHaveLength(ownBp)
    expect(PLANTED_SHIFTS(ownBp)).toEqual([1, -1, 37, ownBp])
    expect(basesVerdict(own.toLowerCase(), contigAt)).toEqual({ trusted: true })
  })

  test('refuses a stretch that differs from its contig at its start, or that its contig repeats at a planted shift', () => {
    const own = contigAt(0) ?? ''
    expect(basesVerdict(`${own.slice(0, -1)}N`, contigAt)).toEqual({
      refusal: 'its own bases differ from its contig at their start',
    })
    const polyA = 'A'.repeat(600)
    expect(basesVerdict(polyA, () => polyA)).toEqual({
      refusal: 'its contig is the same at the planted shift 1, -1, 37, 600',
    })
    expect(
      basesVerdict(own, shift => (shift === 37 ? own : contigAt(shift))),
    ).toEqual({ refusal: 'its contig is the same at the planted shift 37' })
  })
})
