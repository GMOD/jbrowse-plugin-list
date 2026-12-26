import { geneColors } from '@jbrowse/bandage-core/genes/geneColor'
import { cssAbgr } from '@jbrowse/bandage-core/grammar/scale'
import PluginManager from '@jbrowse/core/PluginManager'
import SimpleFeature from '@jbrowse/core/util/simpleFeature'
import {
  colorConfigSchema,
  colorSnapshotOf,
} from '@jbrowse/display-kit/colorConfigSchema'

import { geneModelsFrom } from './geneFeatures'
import { geneColor, statedGeneColor, withColorValue } from './geneTrackColor'

import type { GeneColorSource } from './geneTrackColor'

const { jexl } = new PluginManager([])
const RED = '#ff0000'
const BLUE = '#0000ff'
const GREY = '#808080'
const LIME = '#00ff00'
const GOLDENROD = '#daa520'
const GOLD = undefined

type Attributes = Record<string, unknown>
let made = 0
const row = (
  type: string,
  attributes: Attributes = {},
  ...subfeatures: object[]
) => ({
  uniqueId: `f${made++}`,
  type,
  refName: 'chr',
  start: 0,
  end: 100,
  strand: 1,
  ...attributes,
  subfeatures,
})
const mRNA = (attributes: Attributes = {}, cds: Attributes = {}) =>
  row(
    'mRNA',
    attributes,
    row('five_prime_UTR', { end: 10 }),
    row('CDS', { start: 10, ...cds }),
  )
const gene = (attributes: Attributes, ...subfeatures: object[]) => ({
  ...row('gene', { name: 'lacZ', ...attributes }),
  subfeatures,
})
const pseudogene = row(
  'pseudogene',
  { name: 'p' },
  row('pseudogenic_transcript', {}, row('pseudogenic_exon')),
)

const settingOf = (color: string | Attributes) =>
  colorSnapshotOf(colorConfigSchema.create(color as Attributes))

function inksOf(source: GeneColorSource | undefined, rows: object[]) {
  const features = rows.map(r => new SimpleFeature(r as never))
  const colors = geneColors(
    { genes: { encoding: { color: source?.channel } } },
    false,
  )
  return Object.fromEntries(
    withColorValue(geneModelsFrom(features), source).map(model => [
      model.name,
      colors?.inkOf(model),
    ]),
  )
}
const mirrored = (color: string | Attributes, ...rows: object[]) =>
  inksOf(geneColor(settingOf(color), 'as in genes', jexl), rows)
const stated = (color: string | Attributes, ...rows: object[]) =>
  inksOf(statedGeneColor(settingOf(color), jexl), rows)
const ink = (css: string | undefined) =>
  css === undefined ? undefined : cssAbgr(css)

const by = (field: string, domain: unknown[], rest: Attributes = {}) => ({
  field,
  scale: { domain, range: [RED, BLUE], ...rest },
})
const identity = { field: 'color', scale: { type: 'identity' } }
const when = (test: string) => ({ value: `jexl:${test}?'${RED}':'${BLUE}'` })

// what JBrowse paints, off its feature track's own code
test.each<[string, string | Attributes, object, string | undefined]>([
  [
    "a transcript's value over its gene's",
    by('bt', ['a', 'b']),
    gene({ bt: 'b' }, mRNA({ bt: 'a' })),
    RED,
  ],
  [
    "a gene's value where its transcripts have none",
    by('bt', ['a']),
    gene({ bt: 'a' }, mRNA()),
    RED,
  ],
  [
    'a value on the CDS alone, past the exons it covers',
    by('bt', ['a']),
    gene({}, row('mRNA', {}, row('exon'), row('CDS', { bt: 'a' }))),
    RED,
  ],
  [
    'a childless transcript under a gene, read off the gene',
    by('type', ['tRNA'], { unknown: GREY }),
    gene({}, row('tRNA')),
    GREY,
  ],
  [
    'a CDS in lower case',
    by('type', ['gene'], { unknown: GREY }),
    gene({}, row('cds')),
    RED,
  ],
  [
    'a pseudogene, by its transcript',
    by('type', ['mRNA', 'pseudogenic_transcript'], { unknown: GREY }),
    pseudogene,
    BLUE,
  ],
  [
    'start_codon and stop_codon rows, which are not drawn',
    by('type', ['mRNA']),
    gene(
      {},
      row('mRNA', {}, row('start_codon'), row('CDS'), row('stop_codon')),
    ),
    RED,
  ],
  [
    'an intron row, which is not drawn',
    by('type', ['mRNA']),
    gene({}, row('mRNA', {}, row('exon'), row('intron'))),
    RED,
  ],
  [
    'transcripts of two colours',
    by('bt', ['a', 'b']),
    gene({}, mRNA({ bt: 'a' }), mRNA({ bt: 'b' })),
    GOLD,
  ],
  [
    'transcripts of two values the scale paints alike',
    by('bt', ['a', 'b'], { range: [RED, RED] }),
    gene({}, mRNA({ bt: 'a' }), mRNA({ bt: 'b' })),
    RED,
  ],
  [
    'transcripts of two values the domain leaves out',
    by('bt', ['a'], { unknown: GREY }),
    gene({}, mRNA({ bt: 'x' }), mRNA({ bt: 'y' })),
    GREY,
  ],
  [
    'a value the track deals a colour of its own',
    by('bt', ['a']),
    gene({ bt: 'x' }, mRNA()),
    GOLD,
  ],
  [
    'a list holding a null',
    by('bt', ['a'], { unknown: GREY }),
    gene({ bt: [null, 'a'] }, mRNA()),
    RED,
  ],
  ['a field with no domain', { field: 'bt' }, gene({ bt: 'a' }), GOLD],
  ["strand's own colours", 'strand', gene({}, mRNA()), '#ff6347'],
  [
    'a strand the domain leaves out',
    by('strand', ['1']),
    gene({ strand: -1 }),
    '#6495ed',
  ],
  [
    "no strand, which strand's scale has a colour for beside unknown",
    by('strand', ['1', '-1'], { unknown: LIME }),
    gene({ strand: 0 }),
    GOLDENROD,
  ],
  [
    'no strand under invalid',
    by('strand', ['1', '-1'], { invalid: LIME }),
    gene({ strand: 0 }),
    LIME,
  ],
  [
    'a named scheme',
    { field: 'bt', scale: { domain: ['a'], scheme: 'set1' } },
    gene({ bt: 'a' }),
    '#e41a1c',
  ],
  [
    'text that is no number on a threshold',
    by('bt', [5], { type: 'threshold' }),
    gene({ bt: 'x' }),
    GREY,
  ],
  [
    'a ramp with both ends',
    by('score', [], { domainMin: 0, domainMax: 10 }),
    gene({ score: 10 }),
    BLUE,
  ],
  ['a ramp with open ends', by('score', []), gene({ score: 10 }), GOLD],
  [
    'a CDS of its own colour, over its transcript',
    identity,
    gene({}, mRNA({ color: BLUE }, { color: RED })),
    RED,
  ],
  [
    'a feature with no colour of its own',
    identity,
    gene({}, mRNA()),
    GOLDENROD,
  ],
  [
    "a BED row's itemRgb, where the track states it",
    { scale: { type: 'identity' } },
    row('mRNA', { name: 'b', itemRgb: '255,0,0' }),
    RED,
  ],
  [
    'a callback on the CDS, whatever it gives the UTRs',
    when("feature.type=='CDS'"),
    gene({}, mRNA()),
    RED,
  ],
  [
    'a callback on a childless transcript',
    when("feature.bt=='a'"),
    gene({}, row('mRNA', { bt: 'a' })),
    RED,
  ],
  [
    'a callback on a pseudogenic exon',
    when("feature.type=='pseudogenic_exon'"),
    pseudogene,
    RED,
  ],
  [
    'a callback on cleavage products, not their CDS',
    when("feature.type=='mat_peptide'"),
    gene({}, row('CDS', {}, row('mat_peptide'))),
    RED,
  ],
  [
    'a callback that parts a coding transcript from another',
    when("feature.type=='CDS'"),
    gene({}, mRNA(), row('lnc_RNA', {}, row('exon'))),
    GOLD,
  ],
  ['a callback that throws', { value: 'jexl:nofunc(feature)' }, gene({}), GREY],
])('a gene takes the colour its track paints: %s', (_, color, drawn, css) => {
  expect(Object.values(mirrored(color, drawn))).toEqual([ink(css)])
  if (css !== undefined) {
    expect(Object.values(stated(color, drawn))).toEqual([ink(css)])
  }
})

test('a gold gene keeps its value for the key, and one of several values has none', () => {
  const source = geneColor(settingOf(by('bt', ['a'])), 'as in genes', jexl)
  const fieldsOf = (drawn: object) =>
    withColorValue(geneModelsFrom([new SimpleFeature(drawn as never)]), source)
      .map(model => model.fields)
      .at(0)
  expect(fieldsOf(gene({}, mRNA({ bt: 'x' })))).toEqual({ bt: 'x' })
  expect(fieldsOf(gene({}, mRNA({ bt: 'x' }), mRNA({ bt: 'y' })))).toEqual({
    bt: null,
  })
})

test('a BED track gives one row per transcript, and each is read', () => {
  const bed = (bt: string) => row('mRNA', { name: 'AMY1C', bt })
  const color = by('bt', ['a', 'b'])
  expect(mirrored(color, bed('a'), bed('a'))).toEqual({ AMY1C: ink(RED) })
  expect(mirrored(color, bed('a'), bed('b'))).toEqual({ AMY1C: GOLD })
})

test("an operon's genes are each drawn in their own colour", () => {
  const operon = row(
    'operon',
    { name: 'lac' },
    gene({ name: 'lacZ' }, row('CDS')),
    gene({ name: 'lacY' }, row('CDS')),
  )
  expect(mirrored(by('name', ['lacZ', 'lacY']), operon)).toEqual({
    lacZ: ink(RED),
    lacY: ink(BLUE),
  })
})

test("a colour stated by `gene` reads the gene's name for each transcript with no such attribute, and a track's own does not", () => {
  const color = by('gene', ['lacZ', 'b0344'], { invalid: GREY })
  for (const [drawn, css] of [
    [gene({}, mRNA()), RED],
    [gene({}, mRNA({ gene: 'lacZ' }), mRNA()), RED],
    [gene({ gene: 'b0344' }, mRNA()), BLUE],
    [gene({}, mRNA({ gene: 'b0344' }), mRNA()), GOLD],
  ] as const) {
    expect(stated(color, drawn)).toEqual({ lacZ: ink(css) })
  }
  expect(mirrored(color, gene({}, mRNA()))).toEqual({ lacZ: ink(GREY) })
})

test('a stated field with no scale takes hashed hues, and a range or a ramp with no domain says why it is gold', () => {
  const { a, b } = stated('bt', gene({ name: 'a', bt: 'x' }), {
    ...gene({ name: 'b', bt: 'y' }),
    start: 200,
    end: 300,
  })
  expect(a).toBeDefined()
  expect(b).toBeDefined()
  expect(a).not.toBe(b)
  for (const color of ['score', { field: 'bt', scale: { range: [RED] } }]) {
    const source = statedGeneColor(settingOf(color), jexl)
    expect(source?.channel).toBe(undefined)
    expect(source?.problem).toMatch('states no scale.domain')
  }
  expect(statedGeneColor(settingOf({}), jexl)).toBe(undefined)
})

test('an expression names itself in no key, and one that does not compile is named and colours nothing', () => {
  const field = "jexl:feature.biotype + ''"
  const color = by(field, ['a'])
  const legendOf = (legend: Attributes) =>
    statedGeneColor(settingOf({ ...color, legend }), jexl)?.channel?.legend
  expect(legendOf({})).toEqual({ title: 'gene colors', invalid: 'no value' })
  expect(legendOf({ title: 'Biotype' })).toEqual({
    title: 'Biotype',
    invalid: 'no value',
  })
  const broken = statedGeneColor(settingOf(by('jexl:feature.(', ['a'])), jexl)
  expect(broken?.problem).toMatch('genes.encoding.color does not compile')
  expect(broken?.channel).toBe(undefined)
})
