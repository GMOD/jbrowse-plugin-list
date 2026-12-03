import { genomeToTranscriptSeqMapping } from 'g2p_mapper'
import { describe, expect, test } from 'vitest'

import { literalNaming } from '../test_data/naming'
import { toAlignment, toStructure } from '../test_data/positionLookups'
import {
  alignmentScaleOf,
  connectedAlignmentDomains,
  domainRows,
  featureValue,
  msaColumnStatus,
  placeOnTranscript,
  readConnectedDomains,
  smallestByTranscriptPos,
} from './alignmentDomains'
import { SOURCE_COLORS } from './color/sources'

import type { ConnectedDomains } from './alignmentDomains'
import type { MsaLookup } from './color/setting'
import type { GenomeNaming } from './util'

// A minus-strand transcript like HBB's, two coding exons on chr11. Translation
// starts at the high end, so residues 0-3 are exon 2's bases 211..200 and
// residues 4-6 exon 1's 108..100.
const mapping = genomeToTranscriptSeqMapping({
  refName: 'chr11',
  start: 100,
  end: 212,
  strand: -1,
  subfeatures: [
    { refName: 'chr11', start: 100, end: 109, strand: -1, type: 'CDS' },
    { refName: 'chr11', start: 200, end: 212, strand: -1, type: 'CDS' },
  ],
})

// the genome view's assembly spells chr11 as 11, as msaview's regions do
const naming: GenomeNaming = {
  canonicalRefName: r => r.replace(/^chr/, ''),
  isAssembly: () => true,
}

// HBB's shape: a domain, and two sites inside it that share a residue, as the
// heme site and the tetramer interface share 103
const domains: ConnectedDomains = {
  features: [
    {
      name: 'Hb beta-like',
      accession: 'cd08925',
      kind: 'domain',
      fields: {},
      // residues 2-5, across the intron
      regions: [
        { refName: '11', start: 103, end: 109 },
        { refName: '11', start: 200, end: 206 },
      ],
    },
    {
      name: 'tetramer interface',
      accession: 'cd08925:tetramer',
      kind: 'site',
      fields: {},
      // residues 1, 3 and 4
      regions: [
        { refName: '11', start: 106, end: 109 },
        { refName: '11', start: 200, end: 203 },
        { refName: '11', start: 206, end: 209 },
      ],
    },
    {
      name: 'heme binding site',
      accession: 'cd08925:heme',
      kind: 'site',
      fields: {},
      // residue 4, plus one base of residue 1's codon
      regions: [
        { refName: '11', start: 106, end: 109 },
        { refName: '11', start: 208, end: 209 },
      ],
    },
    {
      name: 'elsewhere',
      accession: 'x',
      kind: 'domain',
      fields: {},
      regions: [{ refName: '12', start: 100, end: 212 }],
    },
  ],
  color: {
    domain: ['cd08925', 'cd08925:tetramer', 'cd08925:heme', 'x'],
    range: ['#F8766D', '#7CAE00', 'rgb(0, 191, 196)', 'blue'],
    names: ['Hb beta-like', 'tetramer interface', 'heme binding site', 'x'],
  },
}

describe('one value per residue, the smallest feature on top', () => {
  const placed = (kind: string) =>
    placeOnTranscript(
      domains.features.filter(f => f.kind === kind),
      mapping,
      naming,
    )

  test('the domains alone, under every site', () => {
    expect(smallestByTranscriptPos(placed('domain'), 'accession')).toEqual(
      new Map([
        [2, 'cd08925'],
        [3, 'cd08925'],
        [4, 'cd08925'],
        [5, 'cd08925'],
      ]),
    )
  })

  test('the sites, the smaller drawn on top where two meet', () => {
    expect(smallestByTranscriptPos(placed('site'), 'accession')).toEqual(
      new Map([
        [1, 'cd08925:heme'],
        [3, 'cd08925:tetramer'],
        [4, 'cd08925:heme'],
      ]),
    )
  })

  test('draw order follows size, not the order the features arrive in', () => {
    expect(
      smallestByTranscriptPos(placed('site').toReversed(), 'accession'),
    ).toEqual(smallestByTranscriptPos(placed('site'), 'accession'))
  })

  test('the two spellings of a chromosome meet only through the assembly', () => {
    expect(placeOnTranscript(domains.features, mapping, literalNaming)).toEqual(
      [],
    )
  })
})

describe('readConnectedDomains', () => {
  test("reads msaview 5.6.0's flat color object, its labels as the names", () => {
    const { domain, range, names } = domains.color
    expect(
      readConnectedDomains({
        features: domains.features,
        color: { field: 'accession', domain, range, labels: names },
      }),
    ).toEqual(domains)
  })

  test('reads a color channel', () => {
    const { domain, range, names } = domains.color
    expect(
      readConnectedDomains({
        features: domains.features,
        color: {
          field: 'accession',
          scale: { domain, range, names },
          legend: { title: 'Domains' },
        },
      }),
    ).toEqual(domains)
  })

  test("reads msaview 5.5.0's array, with no kind and a color on each record, as domains", () => {
    const old = [
      {
        name: 'Hb beta-like',
        accession: 'cd08925',
        color: '#F8766D',
        regions: [{ refName: '11', start: 103, end: 109 }],
      },
      {
        name: 'heme binding site',
        accession: 'cd08925:heme',
        color: '#00BFC4',
        regions: [{ refName: '11', start: 106, end: 109 }],
      },
    ]
    expect(readConnectedDomains(old)).toEqual({
      features: [
        {
          name: 'Hb beta-like',
          accession: 'cd08925',
          kind: 'domain',
          fields: {},
          regions: [{ refName: '11', start: 103, end: 109 }],
        },
        {
          name: 'heme binding site',
          accession: 'cd08925:heme',
          kind: 'domain',
          fields: {},
          regions: [{ refName: '11', start: 106, end: 109 }],
        },
      ],
      color: {
        domain: ['cd08925', 'cd08925:heme'],
        range: ['#F8766D', '#00BFC4'],
        names: ['Hb beta-like', 'heme binding site'],
      },
    })
  })

  test('a domain with no color is left out of the fallback names', () => {
    const { names: _names, ...color } = domains.color
    const read = readConnectedDomains({
      ...domains,
      color: { ...color, range: color.range.slice(0, 2) },
    })
    expect(read!.color.domain).toEqual(['cd08925', 'cd08925:tetramer'])
    expect(read!.color.names).toEqual(['cd08925', 'cd08925:tetramer'])
  })

  test('a kind it does not know reads as a domain', () => {
    const [feature] = readConnectedDomains({
      ...domains,
      features: [{ ...domains.features[2], kind: 'motif' }],
    })!.features
    expect(feature!.kind).toBe('domain')
  })

  test('an accession the range gives no color is left out of the domain', () => {
    const short = {
      ...domains,
      color: { ...domains.color, range: domains.color.range.slice(0, 2) },
    }
    const read = readConnectedDomains(short)!
    expect(read.color.domain).toEqual(['cd08925', 'cd08925:tetramer'])
    expect(
      domainRows({
        domains: read,
        mapping,
        naming,
        transcriptToStructure: toStructure({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 }),
        structureToAlignment: toAlignment({ 1: 1, 2: 2, 3: 3, 4: 4, 5: 5 }),
      }).map(r => r.color),
    ).toEqual(['#F8766D', '#7CAE00'])
  })

  test("reads the fields msaview 5.23.0's features carry for the alignment's marks, as names, from their own member", () => {
    const [feature] = readConnectedDomains({
      ...domains,
      features: [
        {
          ...domains.features[2],
          note: 'flat',
          fields: { type: 'Site', kind: 'catalytic', score: 3 },
        },
      ],
    })!.features
    expect(feature!.fields).toEqual({ type: 'Site', kind: 'catalytic' })
    expect(feature!.kind).toBe('site')
  })

  test("a field named like the contract's own reads the contract's member, never a mark's scale for the feature's own field", () => {
    const read = connectedAlignmentDomains(
      [
        {
          type: 'MsaView',
          connectedViewId: 'lgv',
          connectedDomains: {
            ...domains,
            features: domains.features.map(f => ({
              ...f,
              fields: { kind: 'catalytic' },
            })),
          },
          connectedMarks: [
            {
              encoding: {
                color: {
                  field: 'kind',
                  scale: { domain: ['catalytic'], range: ['#d00'] },
                },
              },
            },
          ],
        },
      ],
      'lgv',
    ).domains
    expect(read?.features.map(f => featureValue(f, 'kind'))).toEqual(
      domains.features.map(f => f.kind),
    )
    expect(alignmentScaleOf(read)('kind')).toBeUndefined()
  })

  test('no features, or no color object, is nothing', () => {
    expect(readConnectedDomains([])).toBeUndefined()
    expect(readConnectedDomains({ ...domains, features: [] })).toBeUndefined()
    expect(readConnectedDomains({ features: domains.features })).toBeUndefined()
    expect(readConnectedDomains(undefined)).toBeUndefined()
  })
})

const views = [
  {
    id: 'msa',
    type: 'MsaView',
    connectedViewId: 'lgv',
    connectedDomains: { features: [], color: domains.color },
  },
  {
    id: 'msa2',
    type: 'MsaView',
    connectedViewId: 'lgv',
    connectedDomains: domains,
  },
]

const { alignmentDomain, alignmentSite } = SOURCE_COLORS

function status(
  over: Partial<Parameters<typeof msaColumnStatus>[0]> = {},
  step: MsaLookup = alignmentDomain.step,
) {
  // the crystal lacks residue 0 and starts at label_seq_id 1
  return msaColumnStatus({
    views,
    connectedViewId: 'lgv',
    mapping,
    naming,
    entity: { entityId: '1', seqIds: [1, 2, 3, 4, 5, 6] },
    transcriptToStructure: toStructure({ 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 }),
    step,
    aggregate: step.ops[0]!,
    ...over,
  })
}

test("places each layer's accessions on the mapped entity through the structure's alignment", () => {
  expect(status()).toEqual({
    pending: false,
    placed: {
      entityId: '1',
      byLabelSeqId: new Map([
        [2, 'cd08925'],
        [3, 'cd08925'],
        [4, 'cd08925'],
        [5, 'cd08925'],
      ]),
    },
  })
  expect(status({}, alignmentSite.step).placed).toEqual({
    entityId: '1',
    byLabelSeqId: new Map([
      [1, 'cd08925:heme'],
      [3, 'cd08925:tetramer'],
      [4, 'cd08925:heme'],
    ]),
  })
})

test('says why a column stays empty, and waits for the alignment', () => {
  expect(status({ connectedViewId: undefined }).message).toBe(
    'No genome view to read alignment domains through',
  )
  expect(status({ connectedViewId: 'other' }).message).toBe(
    "No alignment is connected to this structure's genome view",
  )
  expect(status({ views: views.slice(0, 1) }).message).toBe(
    'The connected alignment shows no domains',
  )
  expect(status({ mapping: undefined }).message).toBe(
    'No transcript to place alignment domains on',
  )
  expect(status({ naming: literalNaming }).message).toBe(
    "The alignment's features and this transcript share no sequence name: the features lie on 11, 12, the transcript on chr11",
  )
  expect(
    status(
      {},
      {
        ...alignmentDomain.step,
        from: { source: 'msa', filter: [{ field: 'kind', equal: 'motif' }] },
      },
    ).message,
  ).toBe('The connected alignment shows no feature where kind = motif')
  expect(status({ transcriptToStructure: undefined })).toEqual({
    pending: true,
  })
  expect(
    status({ transcriptToStructure: undefined, alignmentFailure: 'no chain' }),
  ).toEqual({ pending: false, message: 'no chain' })
})

test('a column the alignment leaves empty is quiet; one with no transcript or no alignment to the structure is not', () => {
  const siteless = (filter: readonly { field: string; equal: string }[]) =>
    status({}, { ...alignmentSite.step, from: { source: 'msa', filter } })
  expect(status({ connectedViewId: undefined }).quiet).toBe(true)
  expect(status({ connectedViewId: 'other' }).quiet).toBe(true)
  expect(status({ views: views.slice(0, 1) }).quiet).toBe(true)
  expect(siteless([{ field: 'kind', equal: 'motif' }]).quiet).toBeUndefined()
  expect(status({ naming: literalNaming }).quiet).toBeUndefined()
  expect(
    status({
      views: [
        {
          type: 'MsaView',
          connectedViewId: 'lgv',
          connectedDomains: {
            ...domains,
            features: domains.features.map(f => ({
              ...f,
              regions: [{ refName: '11', start: 300, end: 400 }],
            })),
          },
        },
      ],
    }),
  ).toMatchObject({
    message: "None of the alignment's domains fall on this transcript",
    quiet: true,
  })
  expect(
    status({ transcriptToStructure: toStructure({ 99: 0 }) }),
  ).toMatchObject({ pending: false, quiet: true })
  expect(status({ mapping: undefined }).quiet).toBeUndefined()
  expect(
    status({ transcriptToStructure: undefined, alignmentFailure: 'no chain' })
      .quiet,
  ).toBeUndefined()
  expect(status().quiet).toBeUndefined()
})

test('reads the first connected alignment that shows domains, and no view after it', () => {
  const reads: string[] = []
  const view = (id: string, connectedDomains: unknown) => ({
    type: 'MsaView',
    connectedViewId: 'lgv',
    get connectedDomains() {
      reads.push(`${id} domains`)
      return connectedDomains
    },
    get connectedMarks() {
      reads.push(`${id} marks`)
      return []
    },
  })
  const { domains: read } = connectedAlignmentDomains(
    [
      view('empty', { features: [], color: domains.color }),
      view('first', domains),
      view('second', domains),
    ],
    'lgv',
  )
  expect(read?.features).toHaveLength(domains.features.length)
  expect(reads).toEqual(['empty domains', 'first domains', 'first marks'])
})

test("a field of the alignment's marks reads through their colors, the accession through its one color object", () => {
  const read = connectedAlignmentDomains(
    [
      {
        type: 'MsaView',
        connectedViewId: 'lgv',
        connectedDomains: {
          ...domains,
          features: domains.features.map(f => ({
            ...f,
            fields: { type: f.kind },
          })),
        },
        connectedMarks: [
          {
            encoding: {
              color: {
                field: 'type',
                scale: { domain: ['domain', 'site'], range: ['#aaa', '#d00'] },
                legend: { title: 'Feature type' },
              },
            },
          },
          { encoding: { color: { value: '#000' } } },
        ],
      },
    ],
    'lgv',
  ).domains
  const scaleOf = alignmentScaleOf(read)
  expect(scaleOf('type')).toEqual({
    field: 'type',
    scale: {
      domain: ['domain', 'site'],
      range: ['#aaa', '#d00'],
      names: ['domain', 'site'],
    },
    title: 'Feature type',
  })
  expect(scaleOf('accession')).toEqual({ scale: domains.color })
  expect(scaleOf('name')).toBeUndefined()
  expect(alignmentScaleOf(domains)('type')).toBeUndefined()
  expect(
    status(
      {
        views: [
          {
            type: 'MsaView',
            connectedViewId: 'lgv',
            connectedDomains: {
              ...domains,
              features: domains.features.map(f => ({
                ...f,
                fields: { type: f.kind },
              })),
            },
          },
        ],
      },
      {
        type: 'lookup',
        from: { source: 'msa' },
        ops: [{ op: 'smallest', field: 'type', as: 'type' }],
      },
    ).placed?.byLabelSeqId,
  ).toEqual(
    new Map([
      [1, 'site'],
      [2, 'domain'],
      [3, 'site'],
      [4, 'site'],
      [5, 'domain'],
    ]),
  )
})

describe('the overview rows', () => {
  // exons of 10 and 11 bases: residue 3 is bases 201, 200 and 109, a codon
  // the intron splits
  const split = genomeToTranscriptSeqMapping({
    refName: 'chr11',
    start: 100,
    end: 211,
    strand: -1,
    subfeatures: [
      { refName: 'chr11', start: 100, end: 110, strand: -1, type: 'CDS' },
      { refName: 'chr11', start: 200, end: 211, strand: -1, type: 'CDS' },
    ],
  })
  // a CDD site as msaview sends it: residues 1, 3 and 5, each codon its own
  // region, residue 3's in two pieces either side of the intron
  const site: ConnectedDomains = {
    features: [
      {
        name: 'domain',
        accession: 'd',
        kind: 'domain',
        fields: {},
        regions: [
          { refName: '11', start: 100, end: 110 },
          { refName: '11', start: 200, end: 211 },
        ],
      },
      {
        name: 'site',
        accession: 's',
        kind: 'site',
        fields: {},
        regions: [
          { refName: '11', start: 205, end: 208 },
          { refName: '11', start: 200, end: 202 },
          { refName: '11', start: 109, end: 110 },
          { refName: '11', start: 103, end: 106 },
        ],
      },
    ],
    color: {
      domain: ['s', 'd'],
      range: ['#619CFF', '#F8766D'],
      names: ['heme binding site', 'Hb beta-like'],
    },
  }
  // the structure lacks residue 0; an insertion in the structure puts
  // residue 4 two columns after residue 3
  const transcriptToStructure = toStructure({
    1: 0,
    2: 1,
    3: 2,
    4: 3,
    5: 4,
    6: 5,
  })
  const structureToAlignment = toAlignment({
    0: 1,
    1: 2,
    2: 3,
    3: 5,
    4: 6,
    5: 7,
  })

  const rows = domainRows({
    domains: site,
    mapping: split,
    naming,
    transcriptToStructure,
    structureToAlignment,
  })

  test('follow the color domain, each named and colored by the color object', () => {
    expect(split.p2gCodon[3]).toEqual([201, 200, 109])
    expect(rows.map(r => [r.accession, r.label, r.color, r.kind])).toEqual([
      ['s', 'heme binding site', '#619CFF', 'site'],
      ['d', 'Hb beta-like', '#F8766D', 'domain'],
    ])
  })

  test("a site's bars sit on its own residues, the split codon's included", () => {
    expect(rows[0]!.bars).toEqual([
      {
        structureStart: 0,
        structureEnd: 1,
        alignmentStart: 1,
        alignmentEnd: 1,
      },
      {
        structureStart: 2,
        structureEnd: 3,
        alignmentStart: 3,
        alignmentEnd: 3,
      },
      {
        structureStart: 4,
        structureEnd: 5,
        alignmentStart: 6,
        alignmentEnd: 6,
      },
    ])
  })

  test('a contiguous domain breaks only where the columns do', () => {
    expect(rows[1]!.bars).toEqual([
      {
        structureStart: 0,
        structureEnd: 3,
        alignmentStart: 1,
        alignmentEnd: 3,
      },
      {
        structureStart: 3,
        structureEnd: 6,
        alignmentStart: 5,
        alignmentEnd: 7,
      },
    ])
  })
})

test("no feature passing the filter is quiet only for a lifted layer's kind; a field no feature carries and a session's own filter are not", () => {
  const domainOnly = [
    {
      id: 'msa',
      type: 'MsaView',
      connectedViewId: 'lgv',
      connectedDomains: {
        ...domains,
        features: domains.features.filter(f => f.kind === 'domain'),
      },
    },
  ]
  const own = (filter: MsaLookup['from']['filter']) =>
    status({}, { ...alignmentSite.step, from: { source: 'msa', filter } })
  expect(status({ views: domainOnly }, alignmentSite.step)).toMatchObject({
    message: 'The connected alignment shows no feature where kind = site',
    quiet: true,
  })
  expect(own([{ field: 'shape', equal: 'Zinc finger' }])).toEqual({
    pending: false,
    message:
      "The connected alignment's features carry no field shape; they carry accession, name, kind",
    severity: 'error',
  })
  expect(own([{ field: 'kind', equal: 'motif' }])).toEqual({
    pending: false,
    message: 'The connected alignment shows no feature where kind = motif',
  })
  expect(own([{ field: 'kind', oneOf: ['motif'] }]).quiet).toBeUndefined()
  expect(
    own([
      { field: 'kind', equal: 'site' },
      { field: 'name', equal: 'zinc finger' },
    ]).quiet,
  ).toBeUndefined()
  expect(
    status(
      { connectedViewId: 'other' },
      {
        ...alignmentSite.step,
        from: { source: 'msa', filter: [{ field: 'shape', equal: 'x' }] },
      },
    ).quiet,
  ).toBe(true)
})
