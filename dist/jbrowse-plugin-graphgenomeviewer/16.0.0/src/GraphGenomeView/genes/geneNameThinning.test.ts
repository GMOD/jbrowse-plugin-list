import {
  GENE_NAME_BIN_PX,
  THIN_GENE_NAMES_BP_PER_PX,
  geneHoverLine,
  geneKey,
  thinGeneNames,
} from './geneNameThinning'

import type { GenePin } from '@jbrowse/bandage-core/genes/genePins'

// A gene on the reference over node n<start>, pinned at its midpoint, x in bp
// as an anchored layout draws it
const pin = (
  name: string,
  start: number,
  end: number,
  more: Partial<GenePin> = {},
): GenePin => ({
  gene: {
    name,
    refName: 'chr7',
    start,
    end,
    strand: 1,
    exons: [{ start, end: start + 10 }],
  },
  exons: '',
  exonsByNode: [{ nodeId: `n${start}`, d: '', stretches: [] }],
  nodeIds: new Set([`n${start}`]),
  body: [],
  at: { x: (start + end) / 2, y: 0 },
  covered: 1,
  anchored: 1,
  onReference: true,
  walks: 1,
  ...more,
})

const WIDE = 1000
// one bin is this many bp at WIDE
const BIN_BP = GENE_NAME_BIN_PX * WIDE

const thin = (pins: GenePin[], bpPerPx: number | undefined, highlighted = {}) =>
  thinGeneNames(pins, {
    bpPerPx,
    pxPerUnit: 1 / (bpPerPx ?? WIDE),
    highlighted,
  })

const namesOf = (pins: GenePin[]) =>
  pins.map(p => p.gene.name).filter(name => name !== '')

// two bins: ACTB, FSCN1 and RNF216 in the first, the longest two tied; EIF2AK1
// alone in the second
const PINS = [
  pin('ACTB', 1000, 6000),
  pin('RNF216', 20_000, 40_000),
  pin('FSCN1', 60_000, 80_000),
  pin('EIF2AK1', BIN_BP + 5000, BIN_BP + 6000),
]

test('a wide view names the longest gene of each bin, ties by name, and keeps every exon', () => {
  const { pins, unnamed } = thin(PINS, WIDE)
  expect(namesOf(pins)).toEqual(['FSCN1', 'EIF2AK1'])
  expect(namesOf(unnamed)).toEqual(['ACTB', 'RNF216'])
  expect(pins).toHaveLength(PINS.length)
  pins.forEach((p, i) => {
    expect(p.exonsByNode).toBe(PINS[i]!.exonsByNode)
  })
})

test('a highlighted gene, by name or by a region over half of it, is named whatever its bin', () => {
  expect(namesOf(thin(PINS, WIDE, { genes: ['ACTB'] }).pins)).toEqual([
    'ACTB',
    'FSCN1',
    'EIF2AK1',
  ])
  const region = { refName: 'chr7', start: 25_000, end: 45_000 }
  expect(namesOf(thin(PINS, WIDE, { regions: [region] }).pins)).toEqual([
    'RNF216',
    'FSCN1',
    'EIF2AK1',
  ])
})

test('below the wide zoom, or with no zoom known, every gene keeps its name', () => {
  for (const bpPerPx of [THIN_GENE_NAMES_BP_PER_PX - 1, undefined]) {
    const { pins, unnamed } = thin(PINS, bpPerPx)
    expect(pins).toBe(PINS)
    expect(unnamed).toEqual([])
  }
  // at the threshold a bin is half as many bp, and ACTB shares one still
  expect(namesOf(thin(PINS, THIN_GENE_NAMES_BP_PER_PX).unnamed)).toEqual([
    'ACTB',
  ])
})

test("a gene left unnamed on the reference is not named on a haplotype's copy instead", () => {
  const copy = pin('ACTB', 1000, 6000, {
    onReference: false,
    gene: { ...PINS[0]!.gene, refName: 'HG00097#1#CM1' },
  })
  const { pins } = thin([...PINS, copy], WIDE)
  expect(namesOf(pins)).toEqual(['FSCN1', 'EIF2AK1'])
})

test('where no gene has a symbol, none is thinned, as a blank name would be named', () => {
  const ids = [
    pin('ENSG00000289697', 1000, 6000),
    pin('ENSG00000289698', 20_000, 40_000),
  ]
  expect(thin(ids, WIDE).pins).toBe(ids)
})

test("a node's hover lists every gene over it and counts those not named at this zoom", () => {
  const over = [
    pin('ACTB', 1000, 6000),
    pin('FSCN1', 1000, 2000),
    pin('RNF216', 1000, 3000),
  ]
  const unnamed = new Set([geneKey(over[0]!.gene), geneKey(over[2]!.gene)])
  expect(geneHoverLine(over, 'n1000', unnamed)).toBe(
    'ACTB, FSCN1, RNF216 (2 not named at this zoom)',
  )
  expect(geneHoverLine(over, 'n1000', new Set())).toBe('ACTB, FSCN1, RNF216')
  expect(geneHoverLine(over, 'n9', unnamed)).toBe('')
})
