import { readFileSync } from 'node:fs'
import path from 'node:path'

import { type Instance, getParent, types } from '@jbrowse/mobx-state-tree'
import { beforeEach, expect, test, vi } from 'vitest'

import { colorParentOf } from '../test_data/colorSetting'
import { entityValues } from '../test_data/entityValues'
import { parseStructure } from '../test_data/molstarStructure'
import { tablePredicates } from './residueFilter'
import { residuesPassing } from './residueSelection'
import Structure from './structureModel'
import { loadUniProtFeatures } from './uniprotFeatures'

import type { StructureFilter } from './residueFilter'
import type { FilterMark } from './residueMarks'
import type { ResidueTable } from './residueSelection'
import type * as JBrowseCoreUtil from '@jbrowse/core/util'
import type { SimpleFeatureSerialized } from '@jbrowse/core/util'
import type { AlignmentAlgorithm, PairwiseAlignment } from 'p2s_mapper'

const testSession = vi.hoisted(() => ({
  views: new Array<{ id: string; type: string; assemblyNames: string[] }>(),
}))

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  const { localRpcManager } = await import('../test_data/localRpcManager')
  const rpcManager = localRpcManager()
  return {
    ...actual,
    getSession: () => ({
      rpcManager,
      hovered: undefined,
      views: testSession.views,
      assemblyManager: {
        get: (name: string) =>
          name === 'hg38' ? { name, aliases: ['GRCh38'] } : undefined,
      },
      getTrackById: () => undefined,
    }),
  }
})

const clinVar = vi.hoisted(() => ({ fails: false }))

function record(position: number, category: string, substitution: string) {
  return { position, fields: { category, substitution } }
}

// ClinVar's records on the transcript as the VCF would give them: residue 2
// has Met to Ile three ways, one substitution, beside two others
vi.mock('./clinVarSource', () => ({
  fetchClinVarRecords: vi.fn(async () => {
    if (clinVar.fails) {
      throw new Error('HTTP 503')
    }
    return {
      records: [
        record(0, 'pathogenic', 'M1V'),
        record(0, 'benign', 'M1L'),
        record(1, 'uncertain', 'K2E'),
        record(2, 'pathogenic', 'V3I'),
        record(2, 'likely pathogenic', 'V3I'),
        record(2, 'pathogenic', 'V3I'),
        record(2, 'likely pathogenic', 'V3A'),
        record(2, 'pathogenic', 'V3D'),
        record(3, 'pathogenic', 'A4T'),
        record(3, 'likely pathogenic', 'A4P'),
        record(4, 'conflicting', 'L5P'),
      ],
      positions: [0, 1, 2, 3, 4],
    }
  }),
}))

vi.mock('./trackScoresSource', () => ({
  fetchTrackScores: vi.fn(async ({ trackId }: { trackId: string }) => {
    if (trackId === 'broken') {
      throw new Error('HTTP 500')
    }
    return new Map(
      trackId === 'empty'
        ? []
        : trackId === 'af'
          ? [
              [0, 0.5],
              [1, 0.001],
              [2, 0.2],
              [4, 0.9],
            ]
          : [
              [0, 1],
              [2, 7],
              [3, 4],
            ],
    )
  }),
}))

const LYSOZYME_GFF = 'https://rest.uniprot.org/uniprotkb/P61626.gff'

const responses: Record<string, string> = {
  // human lysozyme's entry as rest.uniprot.org served it, 2026-12
  [LYSOZYME_GFF]: readFileSync(
    path.join(import.meta.dirname, '../test_data/P61626.gff'),
    'utf8',
  ),
  'https://alphafold.ebi.ac.uk/files/AF-P0AF01-F1-aa-substitutions.csv': [
    'protein_variant,am_pathogenicity,am_class',
    'M1A,0.2,LBen',
    'M1C,0.4,Amb',
    'K2E,0.1,LBen',
    'V3E,0.9,LPath',
    'A4G,0.5,Amb',
  ].join('\n'),
  // numbered on a revision of the entry one residue longer than the model
  'https://alphafold.ebi.ac.uk/files/AF-P0OLD1-F1-aa-substitutions.csv': [
    'protein_variant,am_pathogenicity,am_class',
    'M1A,0.2,LBen',
    'K2E,0.1,LBen',
    'V3E,0.9,LPath',
    'A4G,0.5,Amb',
    'L5P,0.5,Amb',
  ].join('\n'),
  'https://alphafold.ebi.ac.uk/files/AF-P0PDB1-F1-aa-substitutions.csv': [
    'protein_variant,am_pathogenicity,am_class',
    'L10P,0.3,LBen',
    'M11P,0.8,LPath',
    'N12P,0.6,Amb',
  ].join('\n'),
}

// RCSB never answers here; each test hands the structure its mapping
beforeEach(() => {
  testSession.views = []
  clinVar.fails = false
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url.includes('data.rcsb.org')
        ? new Promise<Response>(() => {})
        : url in responses
          ? new Response(responses[url])
          : new Response('', { status: 404 }),
    ),
  )
})

const TestParent = types
  .model({ structures: types.array(Structure) })
  .volatile(() => ({
    ...colorParentOf({}),
    marks: new Array<FilterMark>(),
  }))
  .views(self => ({
    get alignmentAlgorithm(): AlignmentAlgorithm {
      return 'needleman_wunsch'
    },
    get molstarPluginContext() {
      return undefined
    },
    filterMarksOn(): readonly FilterMark[] {
      return self.marks
    },
  }))
  .actions(self => ({
    setColor(color: unknown) {
      Object.assign(self, colorParentOf(color))
    },
    setMarks(marks: FilterMark[]) {
      self.marks = marks
    },
    addNotice(e: unknown) {
      throw e
    },
  }))

const LOADED_STRUCTURES = [
  await parseStructure([{ asym: 'A', entity: '1', residues: ['MET'] }]),
]

function loaded(
  snapshot: {
    uniprotId?: string
    pdbId?: string
    url?: string
    connectedViewId?: string
    feature?: SimpleFeatureSerialized
    pairwiseAlignment?: PairwiseAlignment
  },
  color: unknown,
  entity: { entityId: string; seq: string },
) {
  const parent = TestParent.create({ structures: [snapshot] })
  parent.setColor(color)
  const structure = parent.structures[0]!
  structure.setStructureData({
    entities: [
      {
        ...entity,
        seqIds: Array.from(entity.seq, (_, i) => i + 1),
        chains: ['A'],
      },
    ],
    molstarStructures: LOADED_STRUCTURES,
  })
  return { parent, structure }
}

test("an AlphaFold model takes the entry's values one to one", async () => {
  const { structure } = loaded(
    { uniprotId: 'P0AF01' },
    { field: 'alphaMissense' },
    {
      entityId: '1',
      seq: 'MKVA',
    },
  )
  // color arriving later only recolors, so nothing else waits on it
  expect(structure.loading).toBe(false)
  expect(structure.variantEffectsPending).toBe(true)
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(entityValues(structure.placedValues)?.entityId).toBe('1')
  const placed = [...(entityValues(structure.placedValues)?.byLabelSeqId ?? [])]
  expect(placed.map(([id]) => id)).toEqual([1, 2, 3, 4])
  expect(placed[0]?.[1]).toBeCloseTo(0.3)
  expect(placed[2]?.[1]).toBeCloseTo(0.9)
  expect(structure.statusMessage).toBeUndefined()
})

test('a PDB entry takes them through SIFTS, on the mapped entity only', async () => {
  const { structure } = loaded(
    { pdbId: '9XYZ' },
    { field: 'alphaMissense' },
    {
      entityId: '2',
      seq: 'GLMN',
    },
  )
  expect(structure.loadingMessage).toBe('Mapping 9XYZ to UniProt')
  structure.setUniProtMappings([
    {
      accession: 'P0PDB1',
      segments: [
        {
          entityId: '2',
          unpStart: 10,
          unpEnd: 12,
          structStart: 1,
          structEnd: 3,
        },
      ],
    },
  ])
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  // the construct's first residue, a tag, has no UniProt position
  expect(structure.placedValues).toEqual({
    entityId: '2',
    byLabelSeqId: new Map([
      [2, 0.3],
      [3, 0.8],
      [4, 0.6],
    ]),
  })
})

test('a source that fails says so beside the structure, and is asked again once the scheme is chosen again', async () => {
  const url =
    'https://alphafold.ebi.ac.uk/files/AF-P0LATE-F1-aa-substitutions.csv'
  const { parent, structure } = loaded(
    { uniprotId: 'P0LATE' },
    { field: 'alphaMissense' },
    { entityId: '1', seq: 'M' },
  )
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(structure.status).toEqual({
    message:
      'Could not fetch AlphaMissense scores for P0LATE: AlphaFold DB publishes none for this entry',
    severity: 'error',
  })
  expect(structure.error).toBeUndefined()
  expect(structure.placedValues).toBeUndefined()
  const asked = () => vi.mocked(fetch).mock.calls.filter(([u]) => u === url)
  // recording the failure does not set off a retry loop
  await new Promise(resolve => setTimeout(resolve, 10))
  expect(asked()).toHaveLength(1)

  responses[url] = 'protein_variant,am_pathogenicity,am_class\nM1A,0.7,LPath'
  parent.setColor({})
  parent.setColor({ field: 'alphaMissense' })
  await vi.waitFor(() => {
    expect(entityValues(structure.placedValues)?.byLabelSeqId.get(1)).toBe(0.7)
  })
  expect(asked()).toHaveLength(2)
  expect(structure.statusMessage).toBeUndefined()
})

test('a model folded from another revision of the entry stays grey', async () => {
  const { structure } = loaded(
    { uniprotId: 'P0OLD1' },
    { field: 'alphaMissense' },
    {
      entityId: '1',
      seq: 'MKVA',
    },
  )
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(structure.placedValues).toBeUndefined()
  expect(structure.status).toEqual({
    message:
      "AlphaMissense scores for P0OLD1 number a sequence that differs from this model's",
    severity: 'info',
  })
})

test('a structure with no UniProt entry asks nothing and says why', () => {
  const { parent, structure } = loaded(
    { url: 'x.cif' },
    { field: 'alphaMissense' },
    {
      entityId: '1',
      seq: 'MKVA',
    },
  )
  expect(structure.loading).toBe(false)
  expect(structure.statusMessage).toBe(
    'No UniProt entry to place AlphaMissense scores on',
  )
  parent.setColor({ field: 'chain' })
  expect(structure.statusMessage).toBeUndefined()
  expect(fetch).not.toHaveBeenCalled()
})

test("UniProt's natural variants are counted on an AlphaFold model one to one, from the download the alignment strip reads", async () => {
  const { structure } = loaded(
    { uniprotId: 'P61626' },
    { field: 'uniprotVariantCount' },
    { entityId: '1', seq: 'K'.repeat(148) },
  )
  expect(structure.variantEffectsPending).toBe(true)
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  const placed = [...(entityValues(structure.placedValues)?.byLabelSeqId ?? [])]
  expect(placed).toHaveLength(148)
  expect(placed.filter(([, n]) => n !== 0)).toEqual([
    [74, 1],
    [85, 1],
    [88, 1],
  ])
  await loadUniProtFeatures('P61626')
  expect(
    vi.mocked(fetch).mock.calls.filter(([url]) => url === LYSOZYME_GFF),
  ).toHaveLength(1)
})

test("an AlphaFold isoform model or a structure with no UniProt entry takes none of UniProt's features, and says why", () => {
  expect(
    loaded(
      { uniprotId: 'P61626-2' },
      { field: 'uniprotVariantCount' },
      { entityId: '1', seq: 'K' },
    ).structure.statusMessage,
  ).toBe(
    'UniProt features are numbered for the canonical entry, not isoform P61626-2',
  )
  expect(
    loaded(
      { url: 'x.cif' },
      { field: 'uniprotVariantCount' },
      { entityId: '1', seq: 'K' },
    ).structure.statusMessage,
  ).toBe('No UniProt entry to place UniProt features on')
  expect(fetch).not.toHaveBeenCalled()
})

const transcript: SimpleFeatureSerialized = {
  uniqueId: 'tx1',
  refName: 'chr17',
  start: 0,
  end: 15,
  strand: 1,
  type: 'mRNA',
  name: 'NM_TEST.1',
  subfeatures: [
    { uniqueId: 'cds1', refName: 'chr17', start: 0, end: 15, type: 'CDS' },
  ],
}

const GENOME = [
  { id: 'lgv', type: 'LinearGenomeView', assemblyNames: ['hg38'] },
]

const ALIGNED: PairwiseAlignment = {
  consensus: ' || ||',
  alns: [
    { id: 'transcript', seq: '-MKVAL' },
    { id: 'structure', seq: 'GMK-AL' },
  ],
}

test("ClinVar lands on a crystal through its alignment to the transcript, not UniProt's numbering", async () => {
  testSession.views = [
    { id: 'lgv', type: 'LinearGenomeView', assemblyNames: ['hg38'] },
  ]
  const { structure } = loaded(
    {
      pdbId: '9XYZ',
      connectedViewId: 'lgv',
      feature: transcript,
      // the crystal lacks the transcript's third residue and adds a tag
      pairwiseAlignment: ALIGNED,
    },
    { field: 'clinvarPathogenicCount' },
    { entityId: '2', seq: 'GMKAL' },
  )
  // SIFTS never answers, and ClinVar does not wait for it
  expect(structure.uniProtEntry.isLoading).toBe(true)
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(structure.placedValues).toEqual({
    entityId: '2',
    byLabelSeqId: new Map([
      [2, 1],
      [3, 0],
      [4, 2],
      [5, 0],
    ]),
  })
  const { fetchClinVarRecords } = await import('./clinVarSource')
  expect(fetchClinVarRecords).toHaveBeenCalledWith(
    expect.objectContaining({ build: 'GRCh38', assemblyName: 'hg38' }),
  )
  expect(structure.statusMessage).toBeUndefined()
})

// what 2.x saved: the bare field, which lifts to a lookup of ClinVar
test('a saved 2.x clinvarPathogenicCount counts distinct pathogenic substitutions per residue, as before', async () => {
  testSession.views = GENOME
  const parent = TestParent.create({
    structures: [
      {
        uniprotId: 'P0AF01',
        connectedViewId: 'lgv',
        feature: transcript,
        pairwiseAlignment: {
          consensus: '|||||',
          alns: [
            { id: 'transcript', seq: 'MKVAL' },
            { id: 'structure', seq: 'MKVAL' },
          ],
        },
      },
    ],
  })
  parent.setColor({ encoding: { color: { field: 'clinvarPathogenicCount' } } })
  const structure = parent.structures[0]!
  structure.setStructureData({
    entities: [
      { entityId: '1', seq: 'MKVAL', seqIds: [1, 2, 3, 4, 5], chains: ['A'] },
    ],
    molstarStructures: LOADED_STRUCTURES,
  })
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  // M1V; none; V3I (three routes), V3A, V3D; A4T, A4P; a conflicting call
  expect(entityValues(structure.placedValues)?.byLabelSeqId).toEqual(
    new Map([
      [1, 1],
      [2, 0],
      [3, 3],
      [4, 2],
      [5, 0],
    ]),
  )
})

test('a ClinVar column a filter tests shares the color’s download, and fails closed when they do not come', async () => {
  const clinVarStep = {
    type: 'lookup',
    from: { source: 'clinvar' },
    ops: [{ op: 'count', as: 'records' }],
  }
  const shared = { ...transcript, uniqueId: 'tx-shared' }
  const counted = filtered(
    [{ field: 'records', gte: 2 }],
    { encoding: { color: { field: 'clinvarPathogenicCount' } } },
    [clinVarStep],
    { pairwiseAlignment: ALIGNED, feature: shared },
  )
  await vi.waitFor(() => {
    expect(counted.variantEffectsPending).toBe(false)
  })
  // transcript residues 0 and 3; residue 2 has no place on the crystal
  expect(await passingSeqIds(counted)).toEqual(new Set([2, 4]))
  expect(entityValues(counted.placedValues)?.byLabelSeqId.get(4)).toBe(2)
  // two columns, one download of the transcript's records
  const { fetchClinVarRecords } = await import('./clinVarSource')
  expect(
    vi
      .mocked(fetchClinVarRecords)
      .mock.calls.filter(([args]) => args.feature.id() === 'tx-shared'),
  ).toHaveLength(1)
  clinVar.fails = true
  const failed = filtered(
    [{ field: 'clinvarPathogenicCount', gte: 1 }],
    { encoding: { color: { field: 'clinvarPathogenicCount' } } },
    [],
    { pairwiseAlignment: ALIGNED, feature: { ...transcript, uniqueId: 'tx2' } },
  )
  await vi.waitFor(() => {
    expect(failed.variantEffectsPending).toBe(false)
  })
  expect(await passingSeqIds(failed)).toEqual(new Set())
  expect(failed.status).toEqual({
    message:
      'The filter on clinvarPathogenicCount draws nothing: Could not fetch ClinVar variants for NM_TEST.1: HTTP 503',
    severity: 'error',
  })
})

test('ClinVar on a structure with no transcript says why', () => {
  const { structure } = loaded(
    { uniprotId: 'P0AF01' },
    { field: 'clinvarPathogenicCount' },
    {
      entityId: '1',
      seq: 'MKVA',
    },
  )
  expect(structure.variantEffectsPending).toBe(false)
  expect(structure.statusMessage).toBe(
    'No transcript to place ClinVar variants on',
  )
  expect(fetch).not.toHaveBeenCalled()
})

const lookups = [
  {
    type: 'lookup',
    from: { trackId: 'af' },
    ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
  },
  {
    type: 'lookup',
    from: { trackId: 'phyloP' },
    ops: [{ op: 'max', as: 'conservation' }],
  },
]

function filtered(
  filter: StructureFilter,
  color: object,
  transform: readonly object[] = lookups,
  alignment: Partial<{
    pairwiseAlignment: PairwiseAlignment
    userProvidedTranscriptSequence: string
    feature: SimpleFeatureSerialized
  }> = { pairwiseAlignment: ALIGNED },
) {
  testSession.views = GENOME
  const parent = TestParent.create({
    structures: [
      {
        pdbId: '9XYZ',
        connectedViewId: 'lgv',
        feature: transcript,
        ...alignment,
        filter,
      },
    ],
  })
  parent.setColor({ ...color, transform })
  const structure = parent.structures[0]!
  structure.setStructureData({
    entities: [
      { entityId: '2', seq: 'GMKAL', seqIds: [1, 2, 3, 4, 5], chains: ['A'] },
    ],
    molstarStructures: LOADED_STRUCTURES,
  })
  return structure
}

// the crystal `filtered` describes, its five residues numbered label_seq_id
// 1 to 5 on entity 2
const FILTERED_CRYSTAL = await parseStructure([
  {
    asym: 'A',
    entity: '2',
    residues: ['GLY', 'MET', 'LYS', 'ALA', 'LEU'],
  },
])

/** The label_seq_ids of the crystal the structure's filter draws, as the
 * view narrows it once its residue table is known. */
async function passingSeqIds(structure: {
  residueTable?: ResidueTable
  filter?: StructureFilter
}) {
  const { residueTable, filter } = structure
  const { residues } = FILTERED_CRYSTAL.model.atomicHierarchy
  return residueTable
    ? new Set(
        [
          ...(await residuesPassing(
            FILTERED_CRYSTAL,
            tablePredicates(filter),
            residueTable,
          )),
        ].map(key => residues.label_seq_id.value(key)),
      )
    : undefined
}

test('a filter on a lookup column asks for that column, whatever the color reads, and draws the residues that pass once it answers', async () => {
  const structure = filtered([{ field: 'af', gte: 0.1 }], {
    encoding: { color: { field: 'chain' } },
  })
  expect(Object.keys(structure.variantEffectAsks)).toEqual(['af'])
  expect(structure.residueTable).toBeUndefined()
  expect(structure.variantEffectsPending).toBe(true)
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(await passingSeqIds(structure)).toEqual(new Set([2, 5]))
  expect(structure.statusMessage).toBeUndefined()
})

test('several lookups in one view each give a column, and one structure reads the ones its color and filter name', async () => {
  const structure = filtered([{ field: 'af', gte: 0.1 }], {
    encoding: { color: { field: 'conservation' } },
  })
  expect(Object.keys(structure.variantEffectAsks)).toEqual([
    'conservation',
    'af',
  ])
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(structure.placedValues).toEqual({
    entityId: '2',
    byLabelSeqId: new Map([
      [2, 1],
      [4, 4],
    ]),
  })
  expect(await passingSeqIds(structure)).toEqual(new Set([2, 5]))
})

test('a filter over two columns keeps the residues both pass', async () => {
  const structure = filtered(
    [
      { field: 'af', gte: 0.1 },
      { field: 'conservation', gt: 0.5 },
    ],
    { encoding: { color: { field: 'af' } } },
  )
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(await passingSeqIds(structure)).toEqual(new Set([2]))
})

test('a filter on a session’s values waits for the alignment and passes the residues whose value does', async () => {
  const structure = filtered(
    [{ field: 'dms', lt: 0 }],
    { encoding: { color: { field: 'chain' } } },
    [
      {
        type: 'lookup',
        from: { values: { 1: -1, 2: 0.4, 4: -2.5 } },
        as: 'dms',
      },
    ],
  )
  expect(await passingSeqIds(structure)).toEqual(new Set([2, 4]))
})

// ALIGNED puts the crystal's M, K, A and L at transcript positions 1, 2, 4
// and 5, and its leading G on none
test('position is the 1-based transcript position a values lookup keys on, missing off the alignment', async () => {
  const keyed = filtered(
    [{ field: 'dms', equal: 1 }],
    { encoding: { color: { field: 'chain' } } },
    [{ type: 'lookup', from: { values: { 2: 1 } }, as: 'dms' }],
  )
  const positioned = filtered([{ field: 'position', equal: 2 }], {
    encoding: { color: { field: 'chain' } },
  })
  expect(await passingSeqIds(keyed)).toEqual(new Set([3]))
  expect(await passingSeqIds(positioned)).toEqual(new Set([3]))
  expect(
    await passingSeqIds(
      filtered([{ field: 'position', valid: false }], {
        encoding: { color: { field: 'chain' } },
      }),
    ),
  ).toEqual(new Set([1]))
})

test('the color and a filter mark read position as a filter does', () => {
  const structure = filtered([], { encoding: { color: { field: 'position' } } })
  expect([
    ...(entityValues(structure.placedValues)?.byLabelSeqId ?? []),
  ]).toEqual([
    [2, 1],
    [3, 2],
    [4, 4],
    [5, 5],
  ])
  const mark: FilterMark = {
    mark: 'stick',
    filter: [{ field: 'position', lte: 2 }],
    encoding: { color: { field: 'position' } },
  }
  expect(
    entityValues(structure.markTable(mark).table?.placed.position)?.byLabelSeqId
      .size,
  ).toBe(4)
})

test('a default gives every residue of the entity the session leaves out a value the filter tests', async () => {
  const structure = filtered(
    [{ field: 'dms', lt: 0 }],
    { encoding: { color: { field: 'chain' } } },
    [
      {
        type: 'lookup',
        from: { values: { 1: -1, 2: 0.4, 4: -2.5 } },
        as: 'dms',
        default: -9,
      },
    ],
  )
  expect(await passingSeqIds(structure)).toEqual(new Set([1, 2, 4, 5]))
})

test('a filter that tests a column no lookup gives says so and draws none of the residues', async () => {
  const structure = filtered(
    [{ field: 'af', gte: 0.1 }],
    {
      encoding: { color: { field: 'chain' } },
    },
    [],
  )
  expect(structure.statusMessage).toBe(
    'The filter on af draws nothing: no lookup gives af',
  )
  expect(await passingSeqIds(structure)).toEqual(new Set())
})

interface ColumnFailure {
  what: string
  trackId: string
  message: string
  severity: string
  tests: { gte?: number; valid?: boolean }
}

const failures: ColumnFailure[] = [
  {
    what: 'a track that fails',
    trackId: 'broken',
    message:
      'The filter on bad draws nothing: Could not fetch Genome track scores for broken: HTTP 500',
    severity: 'error',
    tests: {},
  },
  {
    what: 'a track that places nothing',
    trackId: 'empty',
    message: 'The filter on bad draws nothing: no residue has a value',
    severity: 'info',
    tests: {},
  },
].flatMap(failure =>
  [{ gte: 0 }, { valid: false }].map(tests => ({ ...failure, tests })),
)

test.each(failures)(
  'a filter on $what testing $tests draws nothing and names the column and the reason',
  async ({ trackId, message, severity, tests }) => {
    const structure = filtered(
      [{ field: 'bad', ...tests }],
      { encoding: { color: { field: 'chain' } } },
      [
        {
          type: 'lookup',
          from: { trackId },
          ops: [{ op: 'max', as: 'bad' }],
        },
      ],
    )
    await vi.waitFor(() => {
      expect(structure.variantEffectsPending).toBe(false)
    })
    expect(await passingSeqIds(structure)).toEqual(new Set())
    expect(structure.status).toEqual({ message, severity })
  },
)

const dmsFilter = [{ field: 'dms', lt: 0 }]
const dmsLookups = [
  { type: 'lookup', from: { values: { 1: -1, 4: -2.5 } }, as: 'dms' },
]
const unalignedMessage = (reason: string) =>
  `The filter on dms draws nothing: ${reason}`

test('a filter on a session’s values draws nothing once the alignment is ruled out, and names the column and the reason', async () => {
  const structure = filtered(
    dmsFilter,
    { encoding: { color: { field: 'chain' } } },
    dmsLookups,
    { userProvidedTranscriptSequence: 'MKVAL' },
  )
  expect(structure.residueTable).toBeUndefined()
  expect(structure.filterFieldStatuses.dms?.pending).toBe(true)
  structure.setAlignmentSkipped('This structure has no chain to align')
  expect(structure.filterFieldStatuses.dms?.pending).toBe(false)
  expect(await passingSeqIds(structure)).toEqual(new Set())
  expect(structure.status).toEqual({
    message: unalignedMessage('This structure has no chain to align'),
    severity: 'info',
  })
})

test('a filter on a session’s values draws nothing on a structure that failed, whose error the status keeps', async () => {
  const structure = filtered(
    dmsFilter,
    { encoding: { color: { field: 'chain' } } },
    dmsLookups,
    { userProvidedTranscriptSequence: 'MKVAL' },
  )
  structure.setError(new Error('Could not parse the file'))
  expect(await passingSeqIds(structure)).toEqual(new Set())
  expect(structure.status).toEqual({
    message: 'Could not parse the file',
    severity: 'error',
  })
})

test('a filter on a session’s values draws nothing where the structure has no transcript sequence to align', async () => {
  const structure = filtered(
    dmsFilter,
    { encoding: { color: { field: 'chain' } } },
    dmsLookups,
    {},
  )
  expect(await passingSeqIds(structure)).toEqual(new Set())
  expect(structure.status).toEqual({
    message: unalignedMessage(
      'there is no transcript sequence to align this structure to',
    ),
    severity: 'info',
  })
})

test('a filter on pLDDT draws nothing on an experimental structure, saying why, and reads a model’s confidence', () => {
  const structure = filtered([{ field: 'plddt', gte: 70 }], {
    encoding: { color: { field: 'chain' } },
  })
  expect(structure.residueTable).toMatchObject({
    entityId: '2',
    confidence: false,
    placed: { plddt: undefined },
  })
  expect(structure.status).toEqual({
    message:
      'The filter on plddt draws nothing: this structure is experimental and has no pLDDT',
    severity: 'info',
  })
  structure.setStructureData({
    entities: structure.entities,
    confidence: [],
    molstarStructures: LOADED_STRUCTURES,
  })
  expect(structure.residueTable?.confidence).toBe(true)
  expect(structure.status).toBeUndefined()
})

test('a filter mark’s columns are asked for on the structure it draws on, and its table waits for them', async () => {
  const structure = filtered([{ field: 'residue', gte: 2 }], {
    encoding: { color: { field: 'chain' } },
  })
  const mark: FilterMark = {
    mark: 'stick',
    filter: [{ field: 'af', gte: 0.1 }],
    encoding: { color: { field: 'conservation' } },
  }
  getParent<Instance<typeof TestParent>>(structure, 2).setMarks([mark])
  expect(Object.keys(structure.variantEffectAsks)).toEqual([
    'af',
    'conservation',
  ])
  expect(structure.markTable(mark)).toEqual({ pending: true })
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  const { table } = structure.markTable(mark)
  expect(
    entityValues(table?.placed.conservation)?.byLabelSeqId.size,
  ).toBeGreaterThan(0)
  const { residues } = FILTERED_CRYSTAL.model.atomicHierarchy
  const marked = table
    ? await residuesPassing(
        FILTERED_CRYSTAL,
        [...(structure.filter ?? []), ...mark.filter],
        table,
      )
    : new Set<number>()
  // af passes 2 and 5; the structure draws residues 2 and up
  expect(
    new Set([...marked].map(key => residues.label_seq_id.value(key))),
  ).toEqual(new Set([2, 5]))
})

test('a filter mark on a column that cannot load says why and draws nothing there', async () => {
  const structure = filtered([], { encoding: { color: { field: 'chain' } } }, [
    {
      type: 'lookup',
      from: { trackId: 'broken' },
      ops: [{ op: 'max', as: 'bad' }],
    },
  ])
  const mark: FilterMark = { filter: [{ field: 'bad', gte: 0 }] }
  getParent<Instance<typeof TestParent>>(structure, 2).setMarks([mark])
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  expect(structure.markTable(mark)).toEqual({
    pending: false,
    failure: 'Could not fetch Genome track scores for broken: HTTP 500',
  })
  const colored: FilterMark = {
    filter: [{ field: 'residue', gte: 1 }],
    encoding: { color: { field: 'bad' } },
  }
  expect(structure.markTable(colored)).toMatchObject({
    pending: false,
    colorFailure: 'Could not fetch Genome track scores for broken: HTTP 500',
    table: { structureId: structure.structureId },
  })
})

test('a filter on exon reads the exon numbers placed on the mapped entity', async () => {
  const structure = filtered([{ field: 'exon', equal: 1 }], {
    encoding: { color: { field: 'chain' } },
  })
  expect(await passingSeqIds(structure)).toEqual(new Set([2, 3, 4, 5]))
  const unaligned = filtered([{ field: 'exon', valid: false }], {
    encoding: { color: { field: 'chain' } },
  })
  expect(await passingSeqIds(unaligned)).toEqual(new Set([1]))
})

test('a filter on a field of the residue itself waits for nothing but the structure', () => {
  const structure = filtered([{ field: 'residueName', equal: 'LYS' }], {
    encoding: { color: { field: 'chain' } },
  })
  expect(structure.filterFieldStatuses).toEqual({
    residueName: { pending: false },
  })
  expect(structure.variantEffectAsks).toEqual({})
})

test('coloring by a session’s values on a structure whose alignment will not come says why', () => {
  const noSequence = filtered(
    [],
    { encoding: { color: { field: 'dms' } } },
    dmsLookups,
    {},
  )
  expect(noSequence.colorPlacement?.message).toBe(
    'there is no transcript sequence to align this structure to',
  )
  expect(noSequence.status).toEqual({
    message: 'there is no transcript sequence to align this structure to',
    severity: 'info',
  })
  const skipped = filtered(
    [],
    { encoding: { color: { field: 'dms' } } },
    dmsLookups,
    { userProvidedTranscriptSequence: 'MKVAL' },
  )
  expect(skipped.colorPlacement?.message).toBeUndefined()
  skipped.setAlignmentSkipped('This structure has no chain to align')
  expect(skipped.colorPlacement?.message).toBe(
    'This structure has no chain to align',
  )
})

test("a session's lookup of UniProt's active and binding sites lands on a crystal through SIFTS, and a stick mark on it draws them", async () => {
  const structure = filtered([], { encoding: { color: { field: 'chain' } } }, [
    {
      type: 'lookup',
      from: {
        source: 'uniprot',
        filter: [{ field: 'type', oneOf: ['Active site', 'Binding site'] }],
      },
      ops: [{ op: 'distinct', field: 'type', as: 'site' }],
    },
  ])
  // the crystal's five residues are lysozyme's 51 to 55, Glu53 its active site
  structure.setUniProtMappings([
    {
      accession: 'P61626',
      segments: [
        {
          entityId: '2',
          unpStart: 51,
          unpEnd: 55,
          structStart: 0,
          structEnd: 4,
        },
      ],
    },
  ])
  const mark: FilterMark = {
    mark: 'stick',
    filter: [{ field: 'site', gte: 1 }],
  }
  getParent<Instance<typeof TestParent>>(structure, 2).setMarks([mark])
  await vi.waitFor(() => {
    expect(structure.variantEffectsPending).toBe(false)
  })
  const { table } = structure.markTable(mark)
  const { residues } = FILTERED_CRYSTAL.model.atomicHierarchy
  const marked = table
    ? await residuesPassing(FILTERED_CRYSTAL, mark.filter, table)
    : new Set<number>()
  expect(
    new Set([...marked].map(key => residues.label_seq_id.value(key))),
  ).toEqual(new Set([3]))
})
