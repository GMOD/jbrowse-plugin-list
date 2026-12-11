import { OTHER_STATE, RARER_STATE, structuralForms } from '@gmod/gfa-tabix'

import {
  OTHER_FORMS,
  formName,
  formSources,
  formVariants,
  formWarnings,
} from './formRows.ts'

import type {
  Departure,
  HaplotypeDepartures,
  StructuralForms,
} from '@gmod/gfa-tabix'

const window = { start: 0, end: 24_000 }

const departure = (
  refStart: number,
  refEnd: number,
  altLength: number,
  extra: Partial<Departure> = {},
): Departure => ({
  refStart,
  refEnd,
  altLength,
  invertedBp: 0,
  repeatedBp: 0,
  ...extra,
})

const haplotype = (
  name: string,
  departures: Departure[],
  covered: [number, number][] = [[0, 30_000]],
): HaplotypeDepartures => ({
  haplotype: name,
  covered,
  departures,
})

const deletion = departure(1000, 3000, 0)
const insertion = departure(5000, 5000, 800)

// One haplotype or a few per mark kind, so every state is common and every
// site tells forms apart
const departures = [
  haplotype('A#1', [deletion, insertion]),
  haplotype('A#2', [deletion, insertion]),
  haplotype('B#1', [
    deletion,
    departure(10_000, 11_000, 1000, { invertedBp: 1000 }),
  ]),
  haplotype('B#2', [deletion]),
  haplotype('C#1', [insertion]),
  haplotype('C#2', [
    departure(8000, 8000, 1500, { repeatedBp: 1500, copied: [6500, 8000] }),
  ]),
  haplotype('D#1', [
    departure(8000, 8000, 1500, { repeatedBp: 1500, copied: [6500, 8000] }),
  ]),
  haplotype('D#2', [departure(10_000, 11_000, 1000, { invertedBp: 1000 })]),
  haplotype('E#1', [departure(13_000, 13_600, 2000)]),
  haplotype('E#2', [departure(15_000, 17_000, 500)]),
  haplotype('F#1', [
    departure(18_000, 19_500, 0),
    departure(19_600, 19_600, 1480),
  ]),
  haplotype('F#2', [departure(21_000, 21_000, 3000)]),
  haplotype('G#1', []),
  haplotype('G#2', [], [[0, 12_000]]),
  haplotype('H#1', [], []),
]

const result = structuralForms(departures, { window })
const variants = formVariants(result, Infinity)

// The form a haplotype fell into
const formOf = (name: string) =>
  formName(result.forms.findIndex(f => f.members.includes(name)))

const variantAt = (start: number) => {
  const v = variants.find(v => v.start === start)
  if (!v) {
    throw new Error(`no variant at ${start}`)
  }
  return v
}

test('each mark kind names its consequence, svType and SO type', () => {
  expect(
    variants.map(v => [v.start, v.end, v.consequence, v.svType, v.type, v.alt]),
  ).toEqual([
    [1000, 3000, 'loss', 'DEL', 'deletion', '<DEL>'],
    [5000, 5001, 'gain', 'INS', 'insertion', '<INS>'],
    [6500, 8000, 'gain', 'DUP', 'tandem_duplication', '<DUP:TANDEM>'],
    [10_000, 11_000, 'inversion', 'INV', 'inversion', '<INV>'],
    [13_000, 13_600, 'gain', 'CPX', 'complex_substitution', '<CPX>'],
    [15_000, 17_000, 'loss', 'CPX', 'complex_substitution', '<CPX>'],
    [18_000, 19_500, 'loss', 'DEL', 'deletion', '<DEL>'],
    [19_600, 19_601, 'gain', 'INS', 'insertion', '<INS>'],
    [21_000, 21_001, 'gain', 'INS', 'insertion', '<INS>'],
  ])
})

test('a replacement is one variant over its REF span', () => {
  const v = variantAt(13_000)
  expect(v.mark).toEqual(
    expect.objectContaining({
      kind: 'replacement',
      refEnd: 13_600,
      delta: 1400,
    }),
  )
  expect(v.name).toBe('repl 600bp->2kb')
})

test('a replacement is one at any ratio of its sides, and colours by its net change', () => {
  const forms = structuralForms(
    [
      haplotype('A#1', [departure(2000, 8460, 94)]),
      haplotype('B#1', [departure(12_000, 12_178, 13_900)]),
      haplotype('C#1', [departure(16_000, 16_600, 500)]),
      haplotype('D#1', []),
    ],
    { window },
  )
  expect(
    formVariants(forms).map(v => [v.name, v.mark.kind, v.alt, v.consequence]),
  ).toEqual([
    ['repl 6.46kb->94bp', 'replacement', '<CPX>', 'loss'],
    ['repl 178bp->13.9kb', 'replacement', '<CPX>', 'gain'],
    ['repl 600bp->500bp', 'replacement', '<CPX>', 'loss'],
  ])
})

const named = (prefix: string, count: number) =>
  Array.from({ length: count }, (_, i) => `${prefix}${i}#1`)

test('genotypes are 1 in the forms carrying a state, 0 in the rest', () => {
  const { genotypes, description } = variantAt(1000)
  const carriers = ['A#1', 'A#2', 'B#1', 'B#2'].map(formOf)
  for (const [form, genotype] of Object.entries(genotypes)) {
    expect([form, genotype]).toEqual([
      form,
      carriers.includes(form) ? '1' : '0',
    ])
  }
  expect(description).toBe('4 of 14 haplotypes with data')
})

test('a form whose walks do not span a site has no call there', () => {
  expect(variantAt(1000).genotypes[formOf('G#2')]).toBe('0')
  expect(variantAt(13_000).genotypes[formOf('G#2')]).toBe('.')
  expect(variantAt(13_000).genotypes[formOf('E#1')]).toBe('1')
})

test('a row with no call at a site draws it there, though no row of its own carries the change', () => {
  const hidden = structuralForms(
    [
      ...named('R', 5).map(name => haplotype(name, [])),
      ...named('N', 4).map(name => haplotype(name, [], [[0, 10_000]])),
      ...named('A', 3).map(name => haplotype(name, [departure(1000, 2000, 0)])),
      ...named('D', 2).map(name =>
        haplotype(name, [departure(15_000, 19_000, 0)]),
      ),
    ],
    { window, floorBp: 50, minCarriers: 2 },
  )
  const sources = formSources(hidden, 2)
  const variants = formVariants(hidden, 2)
  expect(variants.map(v => [v.start, v.end])).toEqual([[15_000, 19_000]])
  expect(variants[0]!.description).toBe('2 of 10 haplotypes with data')
  expect(
    sources.map(({ name, label }) => [label, variants[0]!.genotypes[name]]),
  ).toEqual([
    ['36% · ref', '0'],
    ['29% · no call', '.'],
    ['other forms · 36%', undefined],
  ])
})

test('a site where the shown rows carry one state and a hidden form another gives one variant', () => {
  const split = structuralForms(
    [
      ...named('R', 4).map(name => haplotype(name, [])),
      ...named('A', 3).map(name => haplotype(name, [departure(1000, 3000, 0)])),
      ...named('B', 2).map(name =>
        haplotype(name, [departure(1000, 3000, 900)]),
      ),
      ...named('C', 2).map(name => haplotype(name, [departure(9000, 9500, 0)])),
    ],
    { window, floorBp: 50, minCarriers: 2 },
  )
  expect(split.sites[0]!.states.map(s => s.key)).toHaveLength(3)
  const variants = formVariants(split, 2)
  expect(variants.map(v => [v.name, v.description, v.genotypes])).toEqual([
    ['del 2kb', '3 of 11 haplotypes with data', { F1: '0', F2: '1' }],
  ])
})

test('a row with a different change at a site draws nothing there, not reference', () => {
  const split = structuralForms(
    [
      ...named('R', 4).map(name => haplotype(name, [])),
      ...named('A', 3).map(name => haplotype(name, [departure(1000, 3000, 0)])),
      ...named('B', 2).map(name =>
        haplotype(name, [departure(1000, 3000, 900)]),
      ),
    ],
    { window, floorBp: 50, minCarriers: 2 },
  )
  expect(formVariants(split).map(v => [v.name, v.genotypes])).toEqual([
    ['del 2kb', { F1: '0', F2: '1' }],
    ['repl 2kb->900bp', { F1: '0', F3: '1' }],
  ])
})

test('a variant counts the rare changes grouped with it, as its rows do', () => {
  const replaced = (prefix: string, n: number, altLength: number) =>
    named(prefix, n).map(name =>
      haplotype(name, [departure(10_000, 10_100, altLength)]),
    )
  const folded = structuralForms(
    [
      ...named('R', 10).map(name => haplotype(name, [])),
      ...replaced('C', 6, 7900),
      ...replaced('A', 3, 9500),
      ...replaced('B', 3, 9600),
    ],
    { window, floorBp: 50, minCarriers: 5 },
  )
  expect(formSources(folded).map(s => s.haplotypes)).toEqual([10, 6, 6])
  expect(formVariants(folded).map(v => v.description)).toEqual([
    '6 of 22 haplotypes with data',
    '6 of 22 haplotypes with data',
  ])
})

test('a rarer row and the other form get no genotype, so neither reads as reference', () => {
  const mark = {
    kind: 'deletion' as const,
    refStart: 1000,
    refEnd: 3000,
    refLength: 2000,
    altLength: 0,
    delta: -2000,
  }
  const key = '-2000@1000'
  const siteMark = { ...mark, site: 0, state: key }
  const result: StructuralForms = {
    sites: [
      {
        refStart: 1000,
        refEnd: 3000,
        edge: false,
        shared: false,
        covered: 6,
        states: [
          {
            key,
            delta: -2000,
            marks: [siteMark],
            carriers: ['A', 'B'],
            members: ['A', 'B'],
          },
        ],
      },
    ],
    informative: [0],
    forms: [
      {
        members: ['A', 'B'],
        key,
        states: [key],
        marks: [siteMark],
        net: -2000,
      },
      {
        members: ['C', 'D'],
        key: RARER_STATE,
        states: [RARER_STATE],
        marks: [],
        net: 0,
      },
      {
        members: ['E', 'F'],
        key: OTHER_STATE,
        states: [OTHER_STATE],
        marks: [],
        net: 0,
      },
    ],
    placed: 6,
    unplaced: [],
    pastEdge: [],
    rareCarriers: [],
    floorBp: 50,
    minCarriers: 2,
  }
  expect(formVariants(result).map(v => v.genotypes)).toEqual([{ F1: '1' }])
})

test('an edge site draws, its carriers 1 and the forms with no call there .', () => {
  const edged = structuralForms(
    [
      ...['S1', 'S2', 'S3', 'S4', 'S5', 'S6'].map(name =>
        haplotype(`${name}#1`, [], [[0, 10_000]]),
      ),
      ...['E1', 'E2', 'E3'].map(name =>
        haplotype(`${name}#1`, [departure(15_000, 19_000, 0)]),
      ),
      ...['F1', 'F2'].map(name => haplotype(`${name}#1`, [])),
    ],
    { window, floorBp: 50, minCarriers: 2 },
  )
  expect(edged.sites.map(s => s.edge)).toEqual([true])
  const sources = formSources(edged)
  const variants = formVariants(edged)
  expect(variants).toHaveLength(1)
  expect(
    sources.map(({ name, label }) => [label, variants[0]!.genotypes[name]]),
  ).toEqual([
    ['55% · no call', '.'],
    ['27% · del 4kb', '1'],
    ['18% · ref', '0'],
  ])
})

test('sources are the forms, labelled by share and largest change, and by what tells apart two that would read alike', () => {
  const sources = formSources(result, Infinity)
  expect(sources).toHaveLength(result.forms.length)
  expect(sources[0]).toEqual({
    name: 'F1',
    label: '14% · del 2kb, ins 800bp',
    haplotypes: 2,
  })
  expect(sources.find(s => s.name === formOf('G#1'))?.label).toBe('7% · ref')
  expect(sources.find(s => s.name === formOf('B#1'))?.label).toBe(
    '7% · del 2kb, inv 1kb',
  )
})

test('past maxForms the smaller forms share one empty row', () => {
  expect(result.forms).toHaveLength(12)
  const sources = formSources(result, 4)
  expect(sources.map(s => s.name)).toEqual(['F1', 'F2', 'F3', 'F4', 'other'])
  expect(sources.at(-1)).toEqual({
    name: OTHER_FORMS,
    label: 'other forms · 57%',
    haplotypes: 8,
    forms: 8,
  })
  expect(formWarnings(result, 4)[0]).toBe(
    '8 smaller forms, 8 haplotypes, share the empty "other forms" row; maxForms sets how many forms get a row of their own',
  )
  const capped = formVariants(result, 4)
  expect(capped.every(v => Object.keys(v.genotypes).length === 4)).toBe(true)
  expect(
    capped.every(v =>
      Object.values(v.genotypes).some(g => g === '1' || g === '.'),
    ),
  ).toBe(true)
  expect(capped.length).toBeLessThan(variants.length)
  expect(variantAt(1000).description).toBe(
    capped.find(v => v.start === 1000)?.description,
  )
})

test('one form past maxForms keeps its own row', () => {
  expect(formSources(result, 11).map(s => s.name)).not.toContain(OTHER_FORMS)
  expect(formSources(result, 10).at(-1)?.name).toBe(OTHER_FORMS)
})

test('warnings name the haplotypes in no row', () => {
  expect(formWarnings(result, Infinity)).toEqual([
    '1 haplotype is in no row: its walk across the pinned window could not be placed (H#1)',
  ])
})

test("a variant counts its state's carriers in the other form too", () => {
  const many = (prefix: string, n: number, changes: Departure[]) =>
    Array.from({ length: n }, (_, i) => haplotype(`${prefix}${i}#1`, changes))
  const forms = structuralForms(
    [
      ...many('D', 100, [deletion]),
      ...many('R', 99, []),
      haplotype('X#1', [deletion, departure(9000, 9000, 4000)]),
    ],
    { window },
  )
  const other = forms.forms.find(f => f.key === '*')
  expect(other?.members).toContain('X#1')
  expect(
    formVariants(forms).find(v => v.start === deletion.refStart)?.description,
  ).toBe('101 of 200 haplotypes with data')
})

test('a change every form shares is a variant carried by all of them', () => {
  const shared = departure(2000, 2500, 0)
  const forms = structuralForms(
    [
      haplotype('A#1', [shared, insertion]),
      haplotype('A#2', [shared, insertion]),
      haplotype('B#1', [shared]),
    ],
    { window },
  )
  expect(formSources(forms).map(s => s.label)).toEqual([
    '67% · ins 800bp',
    '33% · shared',
  ])
  expect(
    formVariants(forms).map(v => [v.start, v.consequence, v.genotypes]),
  ).toEqual([
    [2000, 'loss', { F1: '1', F2: '1' }],
    [5000, 'gain', { F1: '1', F2: '0' }],
  ])
})

// a site over 1 kb wide keeps each mark apart; graph-walks sums the marks of a
// narrower one into a single change
test('a state of several marks is a variant per mark, carried alike', () => {
  const forms = structuralForms(
    [
      haplotype('A#1', [departure(2000, 2600, 0), departure(2660, 2660, 900)]),
      haplotype('B#1', [departure(1900, 3200, 0)]),
      haplotype('C#1', []),
    ],
    { window },
  )
  const carriedBy = (name: string) =>
    Object.fromEntries(
      forms.forms.flatMap((f, i) =>
        f.members.includes(name)
          ? [[formName(i), '1']]
          : f.members.includes('C#1')
            ? [[formName(i), '0']]
            : [],
      ),
    )
  expect(
    formVariants(forms)
      .map(v => [v.start, v.end, v.name, v.genotypes])
      .sort((a, b) => Number(a[0]) - Number(b[0])),
  ).toEqual([
    [1900, 3200, 'del 1.3kb', carriedBy('B#1')],
    [2000, 2600, 'del 600bp', carriedBy('A#1')],
    [2660, 2661, 'ins 900bp', carriedBy('A#1')],
  ])
})
