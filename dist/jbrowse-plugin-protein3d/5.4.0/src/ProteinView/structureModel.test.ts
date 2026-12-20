import { getSession } from '@jbrowse/core/util'
import { destroy, getSnapshot, types } from '@jbrowse/mobx-state-tree'
import { observable, reaction } from 'mobx'
import { alignmentLength, structureAlignedSeq, structurePos } from 'p2s_mapper'
import { beforeEach, expect, test, vi } from 'vitest'

import { colorParentOf } from '../test_data/colorSetting'
import { parseStructure } from '../test_data/molstarStructure'
import { rulerTicks } from './components/AlignmentRuler'
import { structuresSettled } from './frameSelection'
import { layoutFeature } from './hooks/useProteinFeatureTrackData'
import Structure from './structureModel'
import { superpositionKeys } from './structureSuperposer'

import type { StructureAssembly } from './loadStructureData'
import type { FilterMark } from './residueMarks'
import type { SuperpositionKey } from './structureSuperposer'
import type * as JBrowseCoreUtil from '@jbrowse/core/util'
import type { AlignmentAlgorithm, PairwiseAlignment } from 'p2s_mapper'

const testSession = vi.hoisted(() => ({
  current: (): Record<string, unknown> => ({ hovered: undefined, views: [] }),
}))

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  const { localRpcManager } = await import('../test_data/localRpcManager')
  const rpcManager = localRpcManager()
  return {
    ...actual,
    getSession: () => ({ rpcManager, ...testSession.current() }),
  }
})

// an RCSB url makes the model ask RCSB for the entry; an entry with nothing
// in it, so nothing retries past the test
beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: { entry: { polymer_entities: [] } } }),
        ),
    ),
  )
})

// Structure uses getParent(self, 2) for parentView, so it needs to live inside
// a types.array inside a parent model (array = level 1, parent = level 2).
const TestParent = types
  .model({ structures: types.array(Structure) })
  .views(() => ({
    get zoomToBaseLevel() {
      return false
    },
    get autoScrollAlignment() {
      return false
    },
    get showHighlight() {
      return false
    },
    get showProteinTracks() {
      return false
    },
    get alignmentAlgorithm(): AlignmentAlgorithm {
      return 'needleman_wunsch'
    },
    get colorSetting() {
      return colorParentOf({}).colorSetting
    },
    get colorPresets() {
      return colorParentOf({}).colorPresets
    },
    filterMarksOn(): readonly FilterMark[] {
      return []
    },
    get molstarPluginContext() {
      return undefined
    },
  }))
  .volatile(() => ({
    viewNotices: new Array<unknown>(),
    superposedKeys: new Array<SuperpositionKey>(),
    superposing: false,
  }))
  .views(self => ({
    get settled() {
      return structuresSettled(self)
    },
  }))
  .actions(self => ({
    addNotice(e: unknown) {
      self.viewNotices.push(e)
    },
    markSuperposed() {
      self.superposedKeys = superpositionKeys(self.structures)
    },
    clearSelection() {
      for (const structure of self.structures) {
        structure.setClickedStructureRanges([])
        structure.setSelectedFeatureId(undefined)
      }
    },
  }))

const LOADED_STRUCTURES = [
  await parseStructure([{ asym: 'A', entity: '1', residues: ['MET'] }]),
]

const pairwiseAlignment: PairwiseAlignment = {
  consensus: '||||',
  alns: [
    { id: 'a', seq: 'MKAA' },
    { id: 'b', seq: 'MKAA' },
  ],
}

function makeModel() {
  const parent = TestParent.create({
    structures: [{ userProvidedTranscriptSequence: 'MKAA', pairwiseAlignment }],
  })
  return parent.structures[0]!
}

test('hydrates from a minimal { url } snapshot (userProvidedTranscriptSequence optional)', () => {
  const parent = TestParent.create({ structures: [{ url: 'x.cif' }] })
  const s = parent.structures[0]!
  expect(s.url).toBe('x.cif')
  expect(s.userProvidedTranscriptSequence).toBe('')
})

test('hydrates every declarative per-structure field from a snapshot', () => {
  // strand included because the connected-hover autorun maps this feature
  // through g2p_mapper, which rejects a strandless one
  const feature = {
    uniqueId: 'tx1',
    refName: 'chr1',
    start: 0,
    end: 9,
    strand: 1,
  }
  const parent = TestParent.create({
    structures: [
      {
        url: 'x.cif',
        connectedViewId: 'lgv-1',
        feature,
        userProvidedTranscriptSequence: 'MKAA',
        initialSelection: { start: 3, end: 7 },
      },
    ],
  })
  const s = parent.structures[0]!
  expect(s.connectedViewId).toBe('lgv-1')
  expect(s.feature).toEqual(feature)
  expect(s.userProvidedTranscriptSequence).toBe('MKAA')
  expect(s.initialSelection).toEqual({ start: 3, end: 7 })
})

// The accession is kept rather than spelled into a filename: which files
// AlphaFold DB holds for it is the prediction API's answer, and the structure
// loader asks before it opens one.
test('keeps a uniprotId shorthand for the loader, and names the structure by it', () => {
  const parent = TestParent.create({ structures: [{ uniprotId: 'P04637' }] })
  const s = parent.structures[0]!
  expect(s.url).toBeUndefined()
  expect(s.uniprotId).toBe('P04637')
  expect(s.label).toBe('AlphaFold P04637')
})

// A gene launch opens an isoform file for a canonical accession, and reading
// the accession back off that url would save P04637-2 — which UniProt's GFF
// endpoint does not serve, so the reopened session would lose its feature
// tracks and its entry link.
test('a saved session keeps the accession that was asked for, not the file its model came from', () => {
  const parent = TestParent.create({ structures: [{ uniprotId: 'P04637' }] })
  const structure = parent.structures[0]!
  structure.setUrl(
    'https://alphafold.ebi.ac.uk/files/AF-P04637-2-F1-model_v6.cif',
  )

  const reopened = TestParent.create({
    structures: [getSnapshot(parent).structures[0]!],
  })
  expect(reopened.structures[0]!.uniprotId).toBe('P04637')
  expect(reopened.structures[0]!.url).toBe(
    'https://alphafold.ebi.ac.uk/files/AF-P04637-2-F1-model_v6.cif',
  )
  // the entry's features are not numbered for the isoform file
  const entry = reopened.structures[0]!.uniProtEntry
  expect(entry.uniprotId).toBe('P04637')
  expect(entry.isoformAccession).toBe('P04637-2')
  expect(entry.mapUniProtPosition(248)).toBeUndefined()
})

// A grey canvas for the seconds a fetch, a parse, an alignment and a SIFTS
// lookup take says nothing about which of them is running.
test('names the step it is on while it settles', () => {
  const parent = TestParent.create({
    structures: [{ uniprotId: 'P04637' }, { url: 'x.cif' }, { pdbId: '1TUP' }],
  })
  const [pending, loading, pdb] = parent.structures
  expect(pending!.loadingMessage).toBe('Resolving AlphaFold model for P04637')
  expect(loading!.loadingMessage).toBe('Loading x.cif')

  // an RCSB entry is still settling until SIFTS answers: that is what unmaps a
  // fusion partner and places the UniProt tracks
  pdb!.setStructureData({ molstarStructures: LOADED_STRUCTURES })
  expect(pdb!.loadingMessage).toBe('Mapping 1TUP to UniProt')
  pdb!.setUniProtMappings([])
  expect(pdb!.loading).toBe(false)
  expect(pdb!.loadingMessage).toBeUndefined()
})

const COMPLEX_URL =
  'https://alphafold.ebi.ac.uk/files/AF-0000000210612662-model_v1.cif'

// AF-0000000210612662 numbers GSTP1 as entity 1 on chain B and GSTM1 as
// entity 2 on chain A, each with the UniProt entry its ModelCIF names
const GSTP1_GSTM1 = [
  {
    entityId: '2',
    seq: 'MPMIL',
    seqIds: [1, 2, 3, 4, 5],
    chains: ['A'],
    uniProt: { accession: 'P09488', gene: 'GSTM1', start: 1 },
  },
  {
    entityId: '1',
    seq: 'MPPY',
    seqIds: [1, 2, 3, 4],
    chains: ['B'],
    uniProt: { accession: 'P09211', gene: 'GSTP1', start: 1 },
  },
]

// A complex's file name carries no accession, and its chains are different
// proteins: one accession for the structure would draw GSTP1's features on
// GSTM1 the moment the chain picker moved
test("an AlphaFold complex takes each chain's UniProt entry from its file", () => {
  const parent = TestParent.create({
    structures: [{ url: COMPLEX_URL, uniprotId: 'P09211' }],
  })
  const s = parent.structures[0]!
  expect(s.complexId).toBe('AF-0000000210612662')
  expect(s.label).toBe('AlphaFold complex AF-0000000210612662')
  expect(s.report.source).toBe('alphafold')

  s.setStructureData({ entities: GSTP1_GSTM1 })
  s.setMappedEntityId('1')
  expect(s.label).toBe('AlphaFold complex GSTM1 + GSTP1')
  expect(s.uniProtEntry.uniprotId).toBe('P09211')
  expect(s.uniProtEntry.mapUniProtPosition(4)).toBe(3)
  expect(s.uniProtEntry.mapUniProtPosition(5)).toBeUndefined()

  s.setMappedEntityId('2')
  expect(s.uniProtEntry.uniprotId).toBe('P09488')
})

test('a homodimer is named by its protein and its copies', () => {
  const parent = TestParent.create({ structures: [{ url: COMPLEX_URL }] })
  const s = parent.structures[0]!
  s.setStructureData({
    entities: [{ ...GSTP1_GSTM1[1]!, chains: ['A', 'B'] }],
  })
  expect(s.label).toBe('AlphaFold complex GSTP1 ×2')
  expect(s.uniProtEntry.uniprotId).toBe('P09211')
})

test('keeps an alphaFoldComplexId shorthand for the loader', () => {
  const parent = TestParent.create({
    structures: [{ alphaFoldComplexId: 'AF-0000000066211449' }],
  })
  const s = parent.structures[0]!
  expect(s.url).toBeUndefined()
  expect(s.complexId).toBe('AF-0000000066211449')
  expect(s.loadingMessage).toBe(
    'Resolving AlphaFold complex AF-0000000066211449',
  )
})

test('resolves a pdbId shorthand to an RCSB url at hydration', () => {
  const parent = TestParent.create({ structures: [{ pdbId: '1CRN' }] })
  expect(parent.structures[0]!.url).toBe(
    'https://files.rcsb.org/download/1CRN.cif',
  )
})

// a stalled download read as a stalled API lookup, and a 404 reported no file
test('an AlphaFold file being loaded is named by the loading text and the report', () => {
  const parent = TestParent.create({ structures: [{ uniprotId: 'P04637' }] })
  const [s] = parent.structures
  expect(s!.loadingMessage).toBe('Resolving AlphaFold model for P04637')
  s!.setResolvedUrl('https://alphafold.ebi.ac.uk/files/AF-P04637-F1.cif')
  expect(s!.loadingMessage).toMatch(/^Loading /)
  s!.setError(new Error('404'))
  expect(s!.report.url).toBe(
    'https://alphafold.ebi.ac.uk/files/AF-P04637-F1.cif',
  )
})

// two standalone PDB entries superposed at once before the superposer gated
// on loading, which waits on SIFTS for every PDB entry
test('only an aligned PDB entry has an alignment awaiting SIFTS', () => {
  const parent = TestParent.create({
    structures: [
      { pdbId: '1CRN' },
      { pdbId: '1CRN', userProvidedTranscriptSequence: 'MKAA' },
    ],
  })
  const [standalone, aligned] = parent.structures
  for (const s of parent.structures) {
    s.setStructureData({
      entities: NUMBERED_FROM_94,
      molstarStructures: LOADED_STRUCTURES,
    })
  }
  expect(standalone!.loading).toBe(true)
  expect(standalone!.alignmentAwaitingSifts).toBe(false)
  expect(aligned!.pairwiseAlignment).toBeDefined()
  expect(aligned!.alignmentAwaitingSifts).toBe(true)
  aligned!.setUniProtMappings([])
  expect(aligned!.alignmentAwaitingSifts).toBe(false)
})

test('an explicit url wins over a uniprotId shorthand', () => {
  const parent = TestParent.create({
    structures: [{ url: 'https://example.com/x.cif', uniprotId: 'P04637' }],
  })
  expect(parent.structures[0]!.url).toBe('https://example.com/x.cif')
})

test('hoverAlignmentPosition updates hoverPosition when no feature is hovered', () => {
  const model = makeModel()
  expect(model.hoverPosition).toBeUndefined()
  model.hoverAlignmentPosition(0)
  expect(model.hoverPosition?.structureSeqPos).toBe(0)
})

// the residue hovered before the feature bar stayed lit beside the range, and
// the header kept naming it
test('a feature range hover replaces the residue hover and blocks the next', () => {
  const model = makeModel()
  model.setHoveredPosition({ structureSeqPos: 42 })
  model.setAlignmentHoverRange({ start: 5, end: 15 })
  expect(model.hoverPosition).toBeUndefined()
  expect(model.alignmentHoverPos).toBeUndefined()
  model.hoverAlignmentPosition(0)
  expect(model.hoverPosition).toBeUndefined()
})

test('hoverAlignmentPosition resumes after alignmentHoverRange is cleared', () => {
  const model = makeModel()
  model.setAlignmentHoverRange({ start: 5, end: 15 })
  model.hoverAlignmentPosition(2)
  expect(model.hoverPosition).toBeUndefined()

  model.setAlignmentHoverRange(undefined)
  model.hoverAlignmentPosition(1)
  expect(model.hoverPosition?.structureSeqPos).toBe(1)
})

// The genome view publishes a hover per mouse move, many per base, spelling
// the chromosome the assembly's way (`1`) where the transcript says `chr1`.
test('a genome hover moving within one codon writes the residue once', () => {
  const hovered = observable.box<unknown>(undefined)
  const hg38 = {
    name: 'hg38',
    initialized: true,
    getCanonicalRefName: (r: string) => r.replace(/^chr/, ''),
  }
  testSession.current = () => ({
    hovered: hovered.get(),
    views: [
      {
        id: 'lgv',
        type: 'LinearGenomeView',
        initialized: true,
        assemblyNames: ['hg38'],
      },
    ],
    assemblyManager: {
      get: (name: string) => (name === 'hg38' ? hg38 : { ...hg38, name }),
    },
  })
  try {
    const parent = TestParent.create({
      structures: [
        {
          userProvidedTranscriptSequence: 'MKAA',
          pairwiseAlignment,
          connectedViewId: 'lgv',
          feature: {
            uniqueId: 'tx',
            refName: 'chr1',
            start: 0,
            end: 12,
            strand: 1,
            type: 'mRNA',
            subfeatures: [
              {
                uniqueId: 'cds',
                refName: 'chr1',
                start: 0,
                end: 12,
                type: 'CDS',
                phase: 0,
              },
            ],
          },
        },
      ],
    })
    const model = parent.structures[0]!
    const writes: unknown[] = []
    const dispose = reaction(
      () => model.hoverPosition,
      p => writes.push(p),
    )
    for (const coord of [1, 2, 3, 4]) {
      hovered.set({
        hoverPosition: { refName: '1', coord, assemblyName: 'hg38' },
      })
    }
    // the same number on another assembly's chromosome 1 is another base
    hovered.set({
      hoverPosition: { refName: '1', coord: 2, assemblyName: 'hg19' },
    })
    hovered.set(undefined)
    dispose()
    expect(writes).toEqual([
      { structureSeqPos: 0, source: 'genome' },
      { structureSeqPos: 1, source: 'genome' },
      undefined,
    ])
  } finally {
    testSession.current = () => ({ hovered: undefined, views: [] })
  }
})

test('setAlignmentHoverRange manages state', () => {
  const model = makeModel()
  expect(model.alignmentHoverRange).toBeUndefined()

  model.setAlignmentHoverRange({ start: 3, end: 8 })
  expect(model.alignmentHoverRange).toEqual({ start: 3, end: 8 })

  model.setAlignmentHoverRange(undefined)
  expect(model.alignmentHoverRange).toBeUndefined()
})

test('alignmentHoverPos reflects hoverPosition via structurePositionToAlignmentMap', () => {
  const model = makeModel()
  expect(model.alignmentHoverPos).toBeUndefined()

  // For identical sequences, structure pos N maps to alignment pos N
  model.setHoveredPosition({ structureSeqPos: 2 })
  expect(model.alignmentHoverPos).toBe(2)
})

test('chooseEntity realigns to the chosen chain and drops stale highlights', async () => {
  const parent = TestParent.create({
    structures: [{ userProvidedTranscriptSequence: 'MKAA' }],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'GGGGGG',
        seqIds: [1, 2, 3, 4, 5, 6],
        chains: ['A'],
      },
      { entityId: '2', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['B'] },
    ],
  })
  // the load autorun picks the exact match
  expect(model.mappedEntity?.entityId).toBe('2')
  model.setClickedStructureRanges([{ start: 0, end: 2 }])

  model.chooseEntity('1')
  expect(model.alignmentPending).toBe(true)
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  expect(model.mappedEntityId).toBe('1')
  expect(model.mappedEntity?.chains).toEqual(['A'])
  expect(model.pairwiseAlignment?.alns[1].seq.replaceAll('-', '')).toBe(
    'GGGGGG',
  )
  expect(model.clickedStructureRanges).toEqual([])
})

test('a chain picked while another is still aligning wins over the late answer', async () => {
  const parent = TestParent.create({
    structures: [{ userProvidedTranscriptSequence: 'MKAA' }],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'GGGGGG',
        seqIds: [1, 2, 3, 4, 5, 6],
        chains: ['A'],
      },
      { entityId: '2', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['B'] },
      { entityId: '3', seq: 'MKAG', seqIds: [1, 2, 3, 4], chains: ['C'] },
    ],
  })
  model.chooseEntity('1')
  model.chooseEntity('3')
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  // the identical chain aligns in place, superseding the one in the worker
  model.chooseEntity('1')
  model.chooseEntity('2')
  expect(model.alignmentPending).toBe(false)
  await new Promise(resolve => setTimeout(resolve, 50))
  expect(model.mappedEntityId).toBe('2')
  expect(model.pairwiseAlignment?.alns[1].seq).toBe('MKAA')
})

const THREE_CHAINS = [
  { entityId: '1', seq: 'GGGGGG', seqIds: [1, 2, 3, 4, 5, 6], chains: ['A'] },
  { entityId: '2', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['B'] },
  { entityId: '3', seq: 'MKAG', seqIds: [1, 2, 3, 4], chains: ['C'] },
]

function loadThreeChains() {
  const parent = TestParent.create({
    structures: [{ userProvidedTranscriptSequence: 'MKAA' }],
  })
  const model = parent.structures[0]!
  model.setStructureData({ entities: THREE_CHAINS })
  expect(model.mappedEntityId).toBe('2')
  return { parent, model }
}

const lateAnswers = () => new Promise(resolve => setTimeout(resolve, 50))

test('picking the chain on screen again cancels a pick still aligning', async () => {
  const { model } = loadThreeChains()
  model.chooseEntity('1')
  expect(model.pendingEntityId).toBe('1')
  model.chooseEntity('2')
  expect(model.pendingEntityId).toBeUndefined()
  expect(model.alignmentPending).toBe(false)
  await lateAnswers()
  expect(model.mappedEntityId).toBe('2')
})

test('reloading the same entities keeps a chain pick that is still aligning', async () => {
  const { model } = loadThreeChains()
  model.chooseEntity('1')
  model.setStructureData({ entities: THREE_CHAINS.map(e => ({ ...e })) })
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  expect(model.mappedEntityId).toBe('1')
})

test('the structure reads settled only once the answer is in', async () => {
  const { model } = loadThreeChains()
  const seenWhenSettled: (string | undefined)[] = []
  const dispose = reaction(
    () => model.alignmentPending,
    pending => {
      if (!pending) {
        seenWhenSettled.push(model.mappedEntityId)
      }
    },
  )
  model.chooseEntity('1')
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  dispose()
  expect(seenWhenSettled).toEqual(['1'])
})

test('an imported alignment is not replaced by a pick still aligning', async () => {
  const { model } = loadThreeChains()
  model.chooseEntity('1')
  model.importAlignment(pairwiseAlignment)
  await lateAnswers()
  expect(model.alignmentImported).toBe(true)
  expect(model.pairwiseAlignment).toEqual(pairwiseAlignment)
  expect(model.mappedEntityId).toBe('2')
})

test('an imported alignment onto another chain clears the old chain selection', () => {
  const { model } = loadThreeChains()
  model.setClickedStructureRanges([{ start: 0, end: 2 }])
  model.importAlignment({
    consensus: '|||.',
    alns: [
      { id: 'transcript', seq: 'MKAA' },
      { id: 'structure', seq: 'MKAG' },
    ],
  })
  expect(model.mappedEntityId).toBe('3')
  expect(model.clickedStructureRanges).toEqual([])
})

test('cancelling a pick that superseded the automatic alignment runs that again', async () => {
  const parent = TestParent.create({
    structures: [{ userProvidedTranscriptSequence: 'MKAA' }],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [THREE_CHAINS[0]!, THREE_CHAINS[2]!],
  })
  expect(model.aligning).toBe(true)
  const shown = model.mappedEntity?.entityId
  model.chooseEntity(shown === '3' ? '1' : '3')
  model.chooseEntity(shown!)
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  expect(model.pairwiseAlignment).toBeDefined()
  expect(model.mappedEntityId).toBe('3')
})

test('a worker that cannot align leaves the DP to run in place, and says so', async () => {
  const { model } = loadThreeChains()
  const { rpcManager } = getSession(model)
  vi.spyOn(rpcManager, 'call').mockRejectedValueOnce(
    new Error('no such method'),
  )
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  model.chooseEntity('1')
  await vi.waitFor(() => {
    expect(model.mappedEntityId).toBe('1')
  })
  expect(String(warn.mock.calls[0]?.[0])).toContain('aligning in place')
  warn.mockRestore()
})

test('a persisted mappedEntityId survives a reload alongside its alignment', () => {
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: 'MKAA',
        pairwiseAlignment,
        mappedEntityId: '2',
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      { entityId: '1', seq: 'GGGG', seqIds: [1, 2, 3, 4], chains: ['A'] },
      { entityId: '2', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['B'] },
    ],
  })
  expect(model.mappedEntity?.entityId).toBe('2')
})

// A receptor with a partner protein fused into one of its loops, as in 2RH1:
// the alignment bridges the insert, and SIFTS says residues 5-8 are the
// partner's
const FUSED_ALIGNMENT: PairwiseAlignment = {
  consensus: '||||    ||||',
  alns: [
    { id: 'a', seq: 'MKAAQRSTWYVL' },
    { id: 'b', seq: 'MKAAGGGGWYVL' },
  ],
}

async function loadFusedReceptor(snapshot: {
  alignmentImported?: boolean
  initialTranscriptResidues?: { start: number; end: number }
}) {
  const region = (start: number, end: number, unpStart: number) => ({
    entity_beg_seq_id: start,
    ref_beg_seq_id: unpStart,
    length: end - start + 1,
  })
  const align = (accession: string, ...regions: object[]) => ({
    reference_database_name: 'UniProt',
    reference_database_accession: accession,
    aligned_regions: regions,
  })
  const entry = {
    data: {
      entry: {
        polymer_entities: [
          {
            rcsb_id: '9ZZZ_1',
            rcsb_polymer_entity_container_identifiers: { auth_asym_ids: ['A'] },
            rcsb_polymer_entity_align: [
              align('RECEPTOR', region(1, 4, 1), region(9, 12, 9)),
              align('PARTNER', region(5, 8, 2)),
            ],
          },
        ],
      },
    },
  }
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(entry))),
  )
  const parent = TestParent.create({
    structures: [
      {
        url: 'https://files.rcsb.org/download/9ZZZ.cif',
        userProvidedTranscriptSequence: 'MKAAQRSTWYVL',
        pairwiseAlignment: FUSED_ALIGNMENT,
        mappedEntityId: '1',
        ...snapshot,
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'MKAAGGGGWYVL',
        seqIds: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
        chains: ['A'],
      },
    ],
  })
  expect(model.coordinateMapper?.structureToTranscript(structurePos(5))).toBe(5)
  await vi.waitFor(() => {
    expect(model.uniProtMappings).toBeDefined()
  })
  return model
}

test('residues SIFTS assigns to a fused partner leave the mapping, the stored alignment untouched', async () => {
  const model = await loadFusedReceptor({ alignmentImported: false })
  const mapper = model.coordinateMapper!
  expect(
    [4, 5, 6, 7].map(p => mapper.structureToTranscript(structurePos(p))),
  ).toEqual([undefined, undefined, undefined, undefined])
  expect(mapper.structureToTranscript(structurePos(8))).toBe(8)
  expect(model.alignmentQuality?.aligned).toBe(8)
  expect(model.pairwiseAlignment).toEqual(FUSED_ALIGNMENT)
})

// the manual import, and a spec or older session carrying its own alignment
test('an imported alignment is used as given, fusion partner included', async () => {
  const fromSpec = await loadFusedReceptor({})
  expect(fromSpec.alignmentImported).toBe(true)
  expect(
    fromSpec.coordinateMapper?.structureToTranscript(structurePos(5)),
  ).toBe(5)

  const computed = await loadFusedReceptor({ alignmentImported: false })
  computed.setAlignment(FUSED_ALIGNMENT, true)
  expect(
    computed.coordinateMapper?.structureToTranscript(structurePos(5)),
  ).toBe(5)
})

test('initialResidues seeds the selection by author numbering once the mapped entity is known', () => {
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: 'MKAA',
        initialResidues: { start: 96, end: 97 },
      },
    ],
  })
  const model = parent.structures[0]!
  // nothing to resolve against yet
  expect(model.clickedStructureRanges).toEqual([])
  model.setStructureData({
    entities: [
      // a decoy first entity numbered the same way, as 1TUP's DNA strands are
      {
        entityId: '1',
        seq: 'GGGG',
        seqIds: [1, 2, 3, 4],
        authSeqIds: [94, 95, 96, 97],
        chains: ['D'],
      },
      {
        entityId: '2',
        seq: 'MKAA',
        seqIds: [1, 2, 3, 4],
        authSeqIds: [94, 95, 96, 97],
        chains: ['A'],
      },
    ],
  })
  // the alignment autorun has picked entity 2, and the seed resolved on it
  expect(model.mappedEntityId).toBe('2')
  expect(model.clickedStructureRanges).toEqual([{ start: 2, end: 4 }])
  // the seed fires once: clearing the selection afterwards sticks
  model.setClickedStructureRanges([])
  expect(model.clickedStructureRanges).toEqual([])
})

test('a structure is loading until it is in Mol*, aligned, and SIFTS has answered for a PDB entry', async () => {
  const parent = TestParent.create({
    structures: [
      {
        url: 'https://example.org/model.cif',
        userProvidedTranscriptSequence: 'MKAA',
      },
      { pdbId: '1TUP', userProvidedTranscriptSequence: 'MKAA' },
    ],
  })
  const [model, entry] = parent.structures
  // nothing downloaded yet, so no sequence and no pending alignment either
  expect(model!.alignmentPending).toBe(false)
  expect(model!.loading).toBe(true)

  const entities = [
    { entityId: '1', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['A'] },
  ]
  for (const s of [model!, entry!]) {
    s.setStructureData({ entities, molstarStructures: LOADED_STRUCTURES })
  }
  expect(model!.pairwiseAlignment).toBeDefined()
  expect(model!.loading).toBe(false)
  expect(entry!.loading).toBe(true)

  await vi.waitFor(() => {
    expect(entry!.uniProtMappings).toBeDefined()
  })
  expect(entry!.loading).toBe(false)
})

// Two AlphaFold models superposed in one view: both are entity 1 and both hear
// every hover on the shared plugin. Measured on TP53 with mouse P02340 before
// this: hovering mouse residue 100 lit human residue 100 and its chr17 codon.
test('a Mol* interaction on another structure of the view names no position here', async () => {
  const parent = TestParent.create({
    structures: [
      { userProvidedTranscriptSequence: 'MKAA', pairwiseAlignment },
      { url: 'https://example.org/ortholog.cif' },
    ],
  })
  const entities = [
    { entityId: '1', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['A'] },
  ]
  const chain = { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA'] }
  const [human, mouse] = parent.structures
  const humanStructure = await parseStructure([chain])
  const mouseStructure = await parseStructure([chain])
  const humanSecondModel = await parseStructure([chain])
  // the human entry as an NMR ensemble: a hover on its second model is its own
  human!.setStructureData({
    entities,
    molstarStructures: [humanStructure, humanSecondModel],
  })
  mouse!.setStructureData({
    entities,
    molstarStructures: [mouseStructure],
  })

  const hover = (s: typeof humanStructure) => ({
    labelSeqId: 3,
    code: 'ALA',
    chain: 'A',
    entityId: '1',
    modelId: s.model.id,
  })
  expect(human!.interactionPosition(hover(humanStructure))).toBe(2)
  expect(
    human!.interactionPosition({
      ...hover(humanStructure),
      modelId: humanSecondModel.model.id,
    }),
  ).toBe(2)
  expect(human!.interactionPosition(hover(mouseStructure))).toBeUndefined()
  // the unmapped ortholog still answers its own hovers, and only those
  expect(mouse!.interactionPosition(hover(mouseStructure))).toBe(2)
  expect(mouse!.interactionPosition(hover(humanStructure))).toBeUndefined()
})

// Before this a structure with no coordinate mapper accepted every entity and
// read the hover through the first entity's index: chain B's residue 3 lit
// chain A's.
test('an unmapped structure answers hovers on its first chain only', async () => {
  const parent = TestParent.create({ structures: [{ url: 'complex.cif' }] })
  const [s] = parent.structures
  const molstarStructure = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'LYS', 'ALA'] },
    { asym: 'B', entity: '2', residues: ['GLY', 'GLY', 'GLY'] },
  ])
  s!.setStructureData({
    entities: [
      { entityId: '1', seq: 'MKA', seqIds: [1, 2, 3], chains: ['A'] },
      { entityId: '2', seq: 'GGG', seqIds: [1, 2, 3], chains: ['B'] },
    ],
    molstarStructures: [molstarStructure],
  })
  const hover = (entityId: string, chain: string) => ({
    labelSeqId: 3,
    code: 'ALA',
    chain,
    entityId,
    modelId: molstarStructure.model.id,
  })
  expect(s!.interactionPosition(hover('1', 'A'))).toBe(2)
  expect(s!.interactionPosition(hover('2', 'B'))).toBeUndefined()
})

// A complex's partner chain lit nothing and the header said nothing of it:
// the header now names the protein, and a click offers its gene
test("a hover on a complex's partner chain names the partner", async () => {
  const parent = TestParent.create({ structures: [{ url: COMPLEX_URL }] })
  const [s] = parent.structures
  const molstarStructure = await parseStructure([
    { asym: 'A', entity: '2', residues: ['MET', 'PRO', 'MET', 'ILE', 'LEU'] },
    { asym: 'B', entity: '1', residues: ['MET', 'PRO', 'PRO', 'TYR'] },
  ])
  s!.setStructureData({
    entities: GSTP1_GSTM1,
    molstarStructures: [molstarStructure],
  })
  s!.setMappedEntityId('1')
  const at = (entityId: string, chain: string, labelSeqId: number) => ({
    labelSeqId,
    code: 'PRO',
    chain,
    entityId,
    modelId: molstarStructure.model.id,
  })

  expect(s!.partnerPosition(at('1', 'B', 2))).toBeUndefined()
  expect(s!.partnerPosition({ ...at('2', 'A', 2), modelId: 'other' })).toBe(
    undefined,
  )
  s!.setPartnerHover(at('2', 'A', 2))
  expect(s!.hoverString).toBe('GSTM1 P09488 · P2 · chain A')
  s!.setClickedPartner(at('2', 'A', 2))
  expect(s!.clickedPartner?.uniProt?.gene).toBe('GSTM1')

  // a residue of the mapped chain reads out as before, and puts the partner
  // down on a click
  s!.setHoveredPosition({ structureSeqPos: 1, chain: 'B' })
  expect(s!.hoverString).toMatch(/^P2 · chain B/)
  s!.setClickedPartner(at('1', 'B', 2))
  expect(s!.clickedPartner).toBeUndefined()

  s!.setHoveredPosition(undefined)
  s!.setPartnerHover(undefined)
  expect(s!.hoverString).toBe('')
})

// both copies of a homodimer are one entity, which the transcript maps
test("a homodimer's second copy maps rather than reading as a partner", async () => {
  const parent = TestParent.create({ structures: [{ url: COMPLEX_URL }] })
  const [s] = parent.structures
  const molstarStructure = await parseStructure([
    { asym: 'A', entity: '1', residues: ['MET', 'PRO', 'PRO', 'TYR'] },
    { asym: 'B', entity: '1', residues: ['MET', 'PRO', 'PRO', 'TYR'] },
  ])
  s!.setStructureData({
    entities: [{ ...GSTP1_GSTM1[1]!, chains: ['A', 'B'] }],
    molstarStructures: [molstarStructure],
  })
  const copy = {
    labelSeqId: 2,
    code: 'PRO',
    chain: 'B',
    entityId: '1',
    modelId: molstarStructure.model.id,
  }
  expect(s!.partnerPosition(copy)).toBeUndefined()
  expect(s!.interactionPosition(copy)).toBe(1)
})

// a protein-DNA complex listing its DNA first still answers on the protein
test('an unmapped structure reads hovers from its first protein chain', () => {
  const parent = TestParent.create({ structures: [{ url: 'complex.cif' }] })
  const [s] = parent.structures
  s!.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'ACGT',
        seqIds: [1, 2, 3, 4],
        chains: ['E'],
        nucleicAcid: true,
      },
      { entityId: '2', seq: 'MKA', seqIds: [1, 2, 3], chains: ['A'] },
    ],
  })
  expect(s!.mappedEntity?.entityId).toBe('2')
})

test('label names the structure by id so stacked panels can be told apart', () => {
  const parent = TestParent.create({
    structures: [
      { pdbId: '1TUP' },
      { uniprotId: 'P04637' },
      { data: 'ATOM' },
      { data: 'ATOM', fileName: 'kras_g12c.pdb' },
      { pdbId: '1YCR', fileName: 'renamed.cif' },
    ],
  })
  expect(parent.structures.map(s => s.label)).toEqual([
    '1TUP',
    'AlphaFold P04637',
    'Uploaded structure',
    'kras_g12c.pdb',
    '1YCR',
  ])
})

test('a fitted alignment shares the panel among its columns, never wider than a letter', () => {
  const parent = TestParent.props({
    alignmentZoom: types.optional(
      types.enumeration(['residues', 'fit']),
      'residues',
    ),
  }).create({
    alignmentZoom: 'fit',
    structures: [
      {
        userProvidedTranscriptSequence: 'PPMKAA',
        pairwiseAlignment: {
          consensus: '  ||||',
          alns: [
            { id: 'a', seq: 'PPMKAA' },
            { id: 'b', seq: '--MKAA' },
          ],
        },
      },
    ],
  })
  const model = parent.structures[0]!
  expect(model.columnWidth).toBe(6)
  model.setPanelWidth(12)
  expect(model.columnWidth).toBe(2)
  expect(model.lettersFit).toBe(false)
  model.setPanelWidth(600)
  expect(model.columnWidth).toBe(6)
  expect(model.lettersFit).toBe(true)
})

test('hoverString reads out the aligned transcript residue beside the structure residue', () => {
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: 'PPMKAA',
        pairwiseAlignment: {
          consensus: '  ||||',
          alns: [
            { id: 'a', seq: 'PPMKAA' },
            { id: 'b', seq: '--MKAA' },
          ],
        },
      },
    ],
  })
  const model = parent.structures[0]!
  model.setHoveredPosition({ structureSeqPos: 1 })
  expect(model.hoverString).toBe('2 (transcript K4)')
})

test('hoverString uses the author number and drops the transcript residue when they agree', () => {
  // a 1TUP-like construct: label ids 1..4 for a chain the authors numbered
  // from 3, which is also where it sits in the transcript
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: 'PPMKAA',
        pairwiseAlignment: {
          consensus: '  ||||',
          alns: [
            { id: 'a', seq: 'PPMKAA' },
            { id: 'b', seq: '--MKAA' },
          ],
        },
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'MKAA',
        seqIds: [1, 2, 3, 4],
        authSeqIds: [3, 4, 5, 6],
        chains: ['A'],
      },
    ],
  })
  model.setHoveredPosition({ structureSeqPos: 1 })
  expect(model.residueNumber(1)).toBe(4)
  expect(model.hoverString).toBe('K4')
})

test('initialTranscriptResidues seeds the selection through the alignment once the structure settles', async () => {
  const parent = TestParent.create({
    structures: [
      {
        url: 'https://example.org/model.cif',
        userProvidedTranscriptSequence: 'MKLVA',
        initialTranscriptResidues: { start: 3, end: 5 },
      },
    ],
  })
  const model = parent.structures[0]!
  // a fragment missing the first residue and the V, numbered from 94
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'KLA',
        seqIds: [1, 2, 3],
        authSeqIds: [94, 95, 96],
        chains: ['A'],
      },
    ],
  })
  expect(model.alignmentPending).toBe(true)
  await vi.waitFor(() => {
    expect(model.alignment).toBeDefined()
  })
  expect(model.clickedStructureRanges).toEqual([])
  model.setStructureData({
    entities: model.entities,
    molstarStructures: LOADED_STRUCTURES,
  })
  // L and A are positions 1 and 2; the V between them is not modeled
  expect(model.clickedStructureRanges).toEqual([{ start: 1, end: 3 }])
  model.setClickedStructureRanges([])
  expect(model.clickedStructureRanges).toEqual([])
})

// 2RH1's shape: a range across the loop the partner is fused into used to
// select min..max of the matched positions, the partner included
test('initialTranscriptResidues across a fusion selects the receptor either side, not the partner', async () => {
  const model = await loadFusedReceptor({
    alignmentImported: false,
    initialTranscriptResidues: { start: 3, end: 10 },
  })
  model.setStructureData({
    entities: model.entities,
    molstarStructures: LOADED_STRUCTURES,
  })
  expect(model.clickedStructureRanges).toEqual([
    { start: 2, end: 4 },
    { start: 8, end: 10 },
  ])
  expect(model.selectLabelSeqIds).toEqual([3, 4, 9, 10])
})

test('a seed takes several ranges, and a saved single range keeps its shape', () => {
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: 'MKAA',
        pairwiseAlignment,
        initialSelection: { start: 0, end: 1 },
        initialResidues: [
          { start: 96, end: 96 },
          { start: 94, end: 94 },
        ],
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'MKAA',
        seqIds: [1, 2, 3, 4],
        authSeqIds: [94, 95, 96, 97],
        chains: ['A'],
      },
    ],
  })
  model.setMappedEntityId('1')
  expect(model.clickedStructureRanges).toEqual([
    { start: 0, end: 1 },
    { start: 2, end: 3 },
  ])
  expect(model.clickAlignmentRanges).toEqual([
    { start: 0, end: 0 },
    { start: 2, end: 2 },
  ])
  expect(getSnapshot(model).initialSelection).toEqual({ start: 0, end: 1 })
})

const NUMBERED_FROM_94 = [
  {
    entityId: '1',
    seq: 'MKAA',
    seqIds: [1, 2, 3, 4],
    authSeqIds: [94, 95, 96, 97],
    chains: ['A'],
  },
]

function twoNumberedStructures() {
  const spec = {
    userProvidedTranscriptSequence: 'MKAA',
    pairwiseAlignment,
    mappedEntityId: '1',
  }
  return TestParent.create({ structures: [spec, spec] })
}

function settle(parent: ReturnType<typeof twoNumberedStructures>) {
  for (const s of parent.structures) {
    s.setStructureData({
      entities: NUMBERED_FROM_94,
      molstarStructures: LOADED_STRUCTURES,
    })
  }
  parent.markSuperposed()
}

test('focusResidues waits for the view to settle, superposition included', async () => {
  const parent = twoNumberedStructures()
  const [a, b] = parent.structures
  let runs: unknown
  const pending = a!.focusResidues({ residues: { start: 95, end: 95 } })
  pending.then(r => (runs = r)).catch(() => {})
  for (const s of parent.structures) {
    s.setStructureData({
      entities: NUMBERED_FROM_94,
      molstarStructures: LOADED_STRUCTURES,
    })
  }
  await Promise.resolve()
  expect(runs).toBeUndefined()
  expect(a!.clickedStructureRanges).toEqual([])
  parent.markSuperposed()
  expect(await pending).toEqual([{ start: 1, end: 2 }])
  expect(b!.clickedStructureRanges).toEqual([])
})

// an imported alignment re-superposes, and the camera reset that ends the run
// undid a framing done while the count of loads still matched
test('focusResidues waits for a re-superposition an imported alignment started', async () => {
  const parent = twoNumberedStructures()
  const [a, b] = parent.structures
  settle(parent)
  b!.setAlignment({ ...pairwiseAlignment }, true)
  let runs: unknown
  a!
    .focusResidues({ residues: { start: 95, end: 95 } })
    .then(r => (runs = r))
    .catch(() => {})
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(runs).toBeUndefined()
  parent.markSuperposed()
  await vi.waitFor(() => {
    expect(runs).toEqual([{ start: 1, end: 2 }])
  })
})

test('focusResidues rejects when the structure never settles', async () => {
  const parent = twoNumberedStructures()
  await expect(
    parent.structures[0]!.focusResidues(
      { residues: { start: 95, end: 95 } },
      { timeout: 10 },
    ),
  ).rejects.toThrow(/did not finish loading/)
})

test('focusResidues stops waiting as soon as its structure is destroyed', async () => {
  const parent = twoNumberedStructures()
  const [a] = parent.structures
  const pending = a!.focusResidues(
    { residues: { start: 95, end: 95 } },
    { timeout: 60_000 },
  )
  destroy(parent)
  expect(await pending).toEqual([])
})

// a standalone structure never gets a coordinate mapper, and focusResidues
// used to wait for one until its timeout
test('focusResidues works on a structure opened without a transcript', async () => {
  const parent = TestParent.create({ structures: [{ url: 'x.cif' }] })
  const [s] = parent.structures
  s!.setStructureData({
    entities: NUMBERED_FROM_94,
    molstarStructures: LOADED_STRUCTURES,
  })
  expect(await s!.focusResidues({ residues: { start: 95, end: 95 } })).toEqual([
    { start: 1, end: 2 },
  ])
})

test('focusResidues settles on a structure with a transcript and no chain', async () => {
  const parent = TestParent.create({
    structures: [{ url: 'x.cif', userProvidedTranscriptSequence: 'MKAA' }],
  })
  const [s] = parent.structures
  s!.setStructureData({ entities: [], molstarStructures: LOADED_STRUCTURES })
  expect(s!.statusMessage).toBe('This structure has no chain to align')
  expect(
    await s!.focusResidues(
      { residues: { start: 95, end: 95 } },
      { timeout: 1000 },
    ),
  ).toEqual([])
})

// the maps kept reading the stored alignment beside "no chain to align"
test('a stored alignment goes when its file yields no chain', () => {
  const parent = TestParent.create({
    structures: [
      {
        url: 'x.cif',
        userProvidedTranscriptSequence: 'MKAA',
        pairwiseAlignment,
      },
    ],
  })
  const [s] = parent.structures
  s!.setStructureData({ entities: [], molstarStructures: LOADED_STRUCTURES })
  expect(s!.alignmentSkipped).toBe('This structure has no chain to align')
  expect(s!.alignment).toBeUndefined()
  expect(s!.coordinateMapper).toBeUndefined()
})

// nothing will ever align such a structure, and a transcript range used to
// wait for a mapper until the timeout
test('focusResidues names no residue for a transcript range on a structure without a transcript', async () => {
  const parent = TestParent.create({ structures: [{ url: 'x.cif' }] })
  const [s] = parent.structures
  s!.setStructureData({
    entities: NUMBERED_FROM_94,
    molstarStructures: LOADED_STRUCTURES,
  })
  expect(
    await s!.focusResidues(
      { transcriptResidues: { start: 1, end: 2 } },
      { timeout: 2000 },
    ),
  ).toEqual([])
})

// with no chain aligned the entity decision is still made, and an author
// number used to wait for it until the timeout
test('focusResidues resolves author numbers when no chain could be aligned', async () => {
  const parent = TestParent.create({
    structures: [{ url: 'x.cif', userProvidedTranscriptSequence: 'MKAA' }],
  })
  const [s] = parent.structures
  s!.setStructureData({
    entities: NUMBERED_FROM_94.map(e => ({ ...e, nucleicAcid: true })),
    molstarStructures: LOADED_STRUCTURES,
  })
  expect(
    await s!.focusResidues(
      { residues: { start: 95, end: 95 } },
      { timeout: 2000 },
    ),
  ).toEqual([{ start: 1, end: 2 }])
  expect(s!.alignmentSkipped).toMatch(/no protein chain/)
})

test('a structure with no transcript switches chain without aligning', () => {
  const parent = TestParent.create({ structures: [{ url: 'complex.cif' }] })
  const [s] = parent.structures
  s!.setStructureData({
    entities: [
      { entityId: '1', seq: 'MKA', seqIds: [1, 2, 3], chains: ['A'] },
      { entityId: '2', seq: 'GGGG', seqIds: [1, 2, 3, 4], chains: ['B'] },
    ],
  })
  s!.setClickedStructureRanges([{ start: 0, end: 2 }])
  s!.setSelectedFeatureId('domain-1')
  s!.chooseEntity('2')
  expect(s!.mappedEntity?.entityId).toBe('2')
  expect(s!.pendingEntityId).toBeUndefined()
  expect(s!.clickedStructureRanges).toEqual([])
  expect(s!.selectedFeatureId).toBeUndefined()
})

test('focusResidues shows a hidden structure', async () => {
  const parent = twoNumberedStructures()
  settle(parent)
  const [a] = parent.structures
  a!.setShow(false)
  await a!.focusResidues({ residues: { start: 95, end: 95 } })
  expect(a!.show).toBe(true)
})

test('focusResidues rejects at once on a structure that failed', async () => {
  const parent = TestParent.create({ structures: [{ url: 'x.cif' }] })
  parent.structures[0]!.setError(new Error('404'))
  await expect(
    parent.structures[0]!.focusResidues({ positions: [{ start: 0, end: 1 }] }),
  ).rejects.toThrow(/failed/)
})

// "show me this one" is one selection for the view, as a click in Mol* is
test('focusResidues puts every other structure down', async () => {
  const parent = twoNumberedStructures()
  settle(parent)
  const [a, b] = parent.structures
  b!.setClickedStructureRanges([{ start: 0, end: 2 }])
  b!.setSelectedFeatureId('domain-1')
  await a!.focusResidues({
    transcriptResidues: [
      { start: 1, end: 1 },
      { start: 4, end: 4 },
    ],
  })
  expect(a!.clickedStructureRanges).toEqual([
    { start: 0, end: 1 },
    { start: 3, end: 4 },
  ])
  expect(b!.clickedStructureRanges).toEqual([])
  expect(b!.selectedFeatureId).toBeUndefined()
})

// selectLabelSeqIds lights the whole alignment when nothing is selected;
// framing that would show the whole chain for a residue the entry lacks
test('a target naming no residue selects nothing and frames nothing', async () => {
  const parent = twoNumberedStructures()
  settle(parent)
  const [a] = parent.structures
  a!.setClickedStructureRanges([{ start: 0, end: 1 }])
  expect(
    await a!.focusResidues({ residues: { start: 500, end: 600 } }),
  ).toEqual([])
  expect(a!.clickedStructureRanges).toEqual([])
  expect(a!.clickedLabelSeqIds).toEqual([])
})

test('an empty seed declares no selection', () => {
  const parent = TestParent.create({
    structures: [{ url: 'x.cif', initialSelection: [] }],
  })
  expect(parent.structures[0]!.seededSelection).toBe(false)
})

test('a seed that resolves after the user has touched the selection is dropped', () => {
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: 'MKAA',
        initialResidues: { start: 96, end: 96 },
      },
    ],
  })
  const model = parent.structures[0]!
  model.setClickedStructureRanges([{ start: 0, end: 1 }])
  model.setStructureData({ entities: NUMBERED_FROM_94 })
  expect(model.mappedEntityId).toBe('1')
  expect(model.clickedStructureRanges).toEqual([{ start: 0, end: 1 }])
  expect(model.seedLit).toBe(false)
})

// 1TUP's entities as its mmCIF declares them: two DNA strands, then the p53
// core domain, author-numbered 94-312
const P53_CORE =
  'SSSVPSQKTYQGSYGFRLGFLHSGTAKSVTCTYSPALNKMFCQLAKTCPVQLWVDSTPPPGTRVRAMAIYKQSQHMTEVVRRCPHHERCSDSDGLAPPQHLIRVEGNLRVEYLDDRNTFRHSVVVPYEPPEVGSDCTTIHYNYMCNSSCMGGMNRRPILTIITLEDSSGNLLGRNSFEVRVCACPGRDRRTEEENLRKKGEPHHELPPGSTKRALPNNT'
const range = (from: number, n: number) =>
  Array.from({ length: n }, (_, i) => from + i)
const ONE_TUP_ENTITIES = [
  {
    entityId: '1',
    seq: 'TTTCCTAGACTTGCCCAATTA',
    seqIds: range(1, 21),
    chains: ['E'],
    nucleicAcid: true,
  },
  {
    entityId: '2',
    seq: 'ATAATTGGGCAAGTCTAGGAA',
    seqIds: range(1, 21),
    chains: ['F'],
    nucleicAcid: true,
  },
  {
    entityId: '3',
    seq: P53_CORE,
    seqIds: range(1, P53_CORE.length),
    authSeqIds: range(94, P53_CORE.length),
    chains: ['A', 'B', 'C'],
  },
]

function load1tup(snapshot: {
  pairwiseAlignment: {
    consensus: string
    alns: readonly [{ id: string; seq: string }, { id: string; seq: string }]
  }
  mappedEntityId?: string
}) {
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: P53_CORE,
        initialResidues: { start: 248, end: 248 },
        ...snapshot,
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({ entities: ONE_TUP_ENTITIES })
  return { parent, model }
}

const coreAlignment = (structureRow = P53_CORE) => ({
  consensus: '',
  alns: [
    { id: 'a', seq: P53_CORE },
    { id: 'b', seq: structureRow },
  ] as const,
})

// Reproduced 2026-09-24 on the real 1TUP.cif: a spec alignment with no
// mappedEntityId mapped the transcript onto DNA strand E, and R248 never lit.
test('a spec alignment without an entity maps onto the chain it spells, not entity 1', () => {
  const { parent, model } = load1tup({ pairwiseAlignment: coreAlignment() })
  expect(model.mappedEntityId).toBe('3')
  expect(model.alignmentImported).toBe(true)
  expect(model.clickedStructureRanges).toEqual([{ start: 154, end: 155 }])
  expect(parent.viewNotices).toEqual([])
})

test('an alignment saved against another chain moves to the chain it spells', () => {
  const { model } = load1tup({
    pairwiseAlignment: coreAlignment(),
    mappedEntityId: '1',
  })
  expect(model.mappedEntityId).toBe('3')
  expect(model.clickedStructureRanges).toEqual([{ start: 154, end: 155 }])
})

test('an alignment that spells no chain is set aside, reported, and replaced by one computed here', () => {
  const { parent, model } = load1tup({
    pairwiseAlignment: coreAlignment(
      `${P53_CORE.slice(0, 100)}W${P53_CORE.slice(101)}`,
    ),
  })
  expect(String(parent.viewNotices)).toContain(
    'is not the sequence of any chain in this structure',
  )
  expect(model.alignmentImported).toBe(false)
  expect(model.mappedEntityId).toBe('3')
  expect(model.coordinateMapper?.structureToTranscript(structurePos(100))).toBe(
    100,
  )
})

// An older session's alignment was computed from Mol*'s `label`, which a
// modified residue lengthens; it is recomputed on the chain the user picked,
// not re-chosen, so a paralog picked by hand stays picked.
test('a stale stored alignment is recomputed against its stored protein chain', async () => {
  const paralog = `${P53_CORE.slice(0, 50)}AAAA${P53_CORE.slice(54)}`
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: P53_CORE,
        pairwiseAlignment: coreAlignment(`${P53_CORE.slice(0, 100)}(S|P)`),
        mappedEntityId: '4',
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({
    entities: [
      ...ONE_TUP_ENTITIES,
      { entityId: '4', seq: paralog, seqIds: [], chains: ['D'] },
    ],
  })
  expect(String(parent.viewNotices)).toContain(
    'no longer matches its chain and was recomputed',
  )
  expect(model.alignmentPending).toBe(true)
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  expect(model.mappedEntityId).toBe('4')
  expect(model.pairwiseAlignment?.alns[1].seq.replaceAll('-', '')).toBe(paralog)
})

test('an identical alignment whose apply throws reaches setError, not the caller', () => {
  const { model } = loadThreeChains()
  const boom = new Error('apply failed')
  vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() => {
    model.runAlignment({
      identical: true,
      name: 'ProteinAlignTranscriptToEntity',
      args: {
        transcript: 'MKAA',
        entitySeq: 'MKAA',
        algorithm: 'needleman_wunsch',
      },
      inPlace: () => undefined,
      apply: () => {
        throw boom
      },
      fail: () => {},
    })
  }).not.toThrow()
  expect(model.error).toBe(boom)
})

test('a rerun while a stale alignment realigns neither reports again nor restarts it', async () => {
  const paralog = `${P53_CORE.slice(0, 50)}AAAA${P53_CORE.slice(54)}`
  const entities = [
    ...ONE_TUP_ENTITIES,
    { entityId: '4', seq: paralog, seqIds: [], chains: ['D'] },
  ]
  const parent = TestParent.create({
    structures: [
      {
        userProvidedTranscriptSequence: P53_CORE,
        pairwiseAlignment: coreAlignment(`${P53_CORE.slice(0, 100)}(S|P)`),
        mappedEntityId: '4',
      },
    ],
  })
  const model = parent.structures[0]!
  model.setStructureData({ entities })
  expect(model.alignmentPending).toBe(true)
  expect(parent.viewNotices).toHaveLength(1)
  model.setStructureData({ entities: [...entities] })
  expect(parent.viewNotices).toHaveLength(1)
  await vi.waitFor(() => {
    expect(model.alignmentPending).toBe(false)
  })
  expect(model.mappedEntityId).toBe('4')
})

async function loadedWithAssemblies(assemblies: StructureAssembly[]) {
  const parent = TestParent.create({ structures: [{ url: 'x.cif' }] })
  const model = parent.structures[0]!
  model.setStructureData({
    molstarStructures: [
      await parseStructure([
        { asym: 'A', entity: '1', residues: ['MET', 'LYS'] },
      ]),
    ],
    assemblies,
  })
  return model
}

test('an entry with two assemblies offers both and the deposited model, the first checked', async () => {
  const model = await loadedWithAssemblies([
    { id: '1', oligomericDetails: 'tetrameric', wholeModel: false },
    { id: '2', oligomericDetails: 'tetrameric', wholeModel: false },
  ])
  expect(model.assemblyChoices).toEqual([
    { value: '1', label: 'Assembly 1 (tetrameric)', checked: true },
    { value: '2', label: 'Assembly 2 (tetrameric)', checked: false },
    {
      value: 'deposited',
      label: 'Deposited model (every chain)',
      checked: false,
    },
  ])
  model.setAssembly('deposited')
  expect(model.assembly).toBe('deposited')
  expect(model.assemblyChoices.at(-1)?.checked).toBe(true)
  model.setAssembly('1')
  expect(model.assembly).toBeUndefined()
})

test('an assembly that is the whole model leaves no choice', async () => {
  const model = await loadedWithAssemblies([{ id: '1', wholeModel: true }])
  expect(model.assemblyChoices).toEqual([
    { value: '1', label: 'Assembly 1', checked: true },
  ])
})

// 1TUP's file names its method only under _exptl, which Mol*'s pLDDT theme
// does not read, so the theme painted the crystal's B-factors as bands
test('a pLDDT color on an experimental structure says it shows no confidence', () => {
  const ColoredParent = TestParent.views(() => ({
    get colorSetting() {
      return colorParentOf({ field: 'plddt' }).colorSetting
    },
  }))
  const entities = [
    { entityId: '1', seq: 'MKA', seqIds: [1, 2, 3], chains: ['A'] },
  ]
  const [crystal, model] = ColoredParent.create({
    structures: [{ url: '1tup.cif' }, { url: 'AF-P04637-F1.cif' }],
  }).structures
  expect(crystal!.plddtMissing).toBeUndefined()
  crystal!.setStructureData({ entities })
  model!.setStructureData({
    entities,
    confidence: [{ entityId: '1', byLabelSeqId: new Map([[1, 90]]) }],
  })
  expect(crystal!.plddtMissing).toMatch(/experimental/)
  expect(model!.plddtMissing).toBeUndefined()
})

test('an alignment that lands clears the failure of the alignment before it', () => {
  const s = makeModel()
  s.setStructureData({
    entities: NUMBERED_FROM_94,
    molstarStructures: LOADED_STRUCTURES,
  })
  s.setError(new Error('worker died'))
  expect(s.loadFailed).toBe(false)
  s.setAlignment(pairwiseAlignment)
  expect(s.error).toBeUndefined()
})

// a minimized view unloads every structure, and an alignment's error then
// read as the load's and offered Retry
test('an alignment failure stays one when its structure is unloaded', () => {
  const s = makeModel()
  s.setStructureData({
    entities: NUMBERED_FROM_94,
    molstarStructures: LOADED_STRUCTURES,
  })
  s.setError(new Error('worker died'))
  s.clearMolstarStructures()
  expect(s.loadFailed).toBe(false)
})

test('an alignment leaves a failed load failed', () => {
  const s = makeModel()
  s.setLoadError(new Error('404'))
  expect(s.loadFailed).toBe(true)
  s.setAlignment(pairwiseAlignment)
  expect(s.error).toEqual(new Error('404'))
})

// with a second protein entity for the chain picker
const STANDALONE_1TUP = [
  ...ONE_TUP_ENTITIES,
  { entityId: '4', seq: 'MKAA', seqIds: [1, 2, 3, 4], chains: ['D'] },
]

test('a SIFTS request that failed is asked again on Retry, and says so until then', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify({ data: { entry: null } }))),
  )
  const parent = TestParent.create({ structures: [{ pdbId: '8RTY' }] })
  const s = parent.structures[0]!
  await vi.waitFor(() => {
    expect(s.uniProtMappingsError).toBeDefined()
  })
  expect(s.status).toMatchObject({ severity: 'error' })
  expect(s.statusMessage).toMatch(/SIFTS did not answer.*no entry 8RTY/)
  vi.stubGlobal(
    'fetch',
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: { entry: { polymer_entities: [] } } }),
        ),
    ),
  )
  expect(s.retryTarget).toBe('sifts')
  s.retrySifts()
  expect(s.loadAttempt).toBe(0)
  await vi.waitFor(() => {
    expect(s.uniProtMappings).toEqual([])
  })
  expect(s.uniProtMappingsError).toBeUndefined()
  expect(s.statusMessage).toBeUndefined()
  expect(s.retryTarget).toBeUndefined()
})

async function standalone1tup() {
  const parent = TestParent.create({ structures: [{ pdbId: '1TUP' }] })
  const opened = getSnapshot(parent)
  const s = parent.structures[0]!
  s.setStructureData({
    entities: STANDALONE_1TUP,
    molstarStructures: LOADED_STRUCTURES,
  })
  await vi.waitFor(() => {
    expect(s.uniProtMappings).toBeDefined()
  })
  return { parent, opened, s }
}

test('a structure with no transcript draws its chain against itself, and nothing else reads it as aligned', async () => {
  const { s } = await standalone1tup()
  expect(s.mappedEntity?.entityId).toBe('3')
  expect(s.panelAlignment && alignmentLength(s.panelAlignment)).toBe(
    P53_CORE.length,
  )
  expect(s.panelAlignment && structureAlignedSeq(s.panelAlignment)).toBe(
    P53_CORE,
  )
  expect(s.alignment).toBeUndefined()
  expect(s.coordinateMapper).toBeUndefined()
  expect(s.alignmentQuality).toBeUndefined()
  expect(s.alignmentPending).toBe(false)
  expect(s.alignmentSkipped).toBeUndefined()
  expect(s.alignmentMatchSet).toBeUndefined()
  expect(s.report.mapping).toBeUndefined()
  expect(s.clickGenomeHighlights).toEqual([])
})

test("the ruler numbers a transcript-less chain by its authors' numbering", async () => {
  const { s } = await standalone1tup()
  const ticks = rulerTicks(
    s.panelMapper?.alignmentToStructure,
    P53_CORE.length,
    pos => s.residueNumber(pos),
  )
  expect(ticks.slice(0, 3)).toEqual([
    { col: 1 },
    { col: 6, label: '100' },
    { col: 11 },
  ])
  expect(ticks.at(-1)).toEqual({ col: 216, label: '310' })
})

test('a hover and a click in a transcript-less panel light the residue in Mol*, and save nothing', async () => {
  const { parent, opened, s } = await standalone1tup()
  s.hoverAlignmentPosition(6)
  expect(s.structureSeqHoverPos).toBe(6)
  expect(s.alignmentHoverPos).toBe(6)
  expect(s.hoverLabelSeqIds).toEqual([7])
  expect(s.hoverGenomeHighlights).toEqual([])

  s.setHoveredPosition(undefined)
  s.setAlignmentHoverRange({ start: 2, end: 4 })
  expect(s.hoverLabelSeqIds).toEqual([3, 4, 5])
  s.setAlignmentHoverRange(undefined)

  s.clickAlignmentPosition(10)
  expect(s.clickedStructureRanges).toEqual([{ start: 10, end: 11 }])
  expect(s.clickAlignmentRanges).toEqual([{ start: 10, end: 10 }])
  expect(s.selectLabelSeqIds).toEqual([11])

  s.hoverAlignmentPosition(6)
  expect(getSnapshot(parent)).toEqual(opened)
})

// SEQRES-less, with residue 97 unobserved: Mol* numbers by author residue and
// the hole carries into label_seq_id
test('a transcript-less panel addresses Mol* through the entity seqIds', () => {
  const parent = TestParent.create({ structures: [{ url: 'x.pdb' }] })
  const s = parent.structures[0]!
  s.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'SSSPSQ',
        seqIds: [94, 95, 96, 98, 99, 100],
        authSeqIds: [94, 95, 96, 98, 99, 100],
        chains: ['A'],
      },
    ],
  })
  s.hoverAlignmentPosition(3)
  expect(s.hoverLabelSeqIds).toEqual([98])
  expect(
    rulerTicks(s.panelMapper?.alignmentToStructure, 6, pos =>
      s.residueNumber(pos),
    ),
  ).toEqual([{ col: 1 }, { col: 5, label: '100' }])
})

test("a UniProt feature lands on a transcript-less entity's columns through SIFTS", async () => {
  const { s } = await standalone1tup()
  s.setUniProtMappings([
    {
      accession: 'P04637',
      segments: [
        {
          entityId: '3',
          unpStart: 94,
          unpEnd: 312,
          structStart: 0,
          structEnd: 218,
        },
      ],
    },
  ])
  const { uniprotId, mapUniProtPosition } = s.uniProtEntry
  expect(uniprotId).toBe('P04637')
  const layout = layoutFeature(
    {
      type: 'Region',
      start: 245,
      end: 250,
      description: '',
      uniqueId: 'r',
    },
    s.panelMapper!.structureToAlignment,
    mapUniProtPosition,
  )
  expect(layout).toMatchObject({
    structureStart: 151,
    structureEnd: 157,
    alignmentStart: 151,
    alignmentEnd: 156,
    clipped: false,
  })
  expect(s.residueNumber(154)).toBe(248)
})

test('the chain picker switches a transcript-less panel to the picked entity', async () => {
  const { s } = await standalone1tup()
  s.clickAlignmentPosition(2)
  s.chooseEntity('4')
  expect(s.mappedEntity?.entityId).toBe('4')
  expect(s.panelAlignment && structureAlignedSeq(s.panelAlignment)).toBe('MKAA')
  expect(s.clickedStructureRanges).toEqual([])
  expect(s.alignment).toBeUndefined()

  // a DNA strand is not drawn as a protein
  s.chooseEntity('1')
  expect(s.mappedEntity?.nucleicAcid).toBe(true)
  expect(s.panelAlignment).toBeUndefined()
  expect(s.panelMapper).toBeUndefined()
  expect(s.confidenceCells).toEqual([])
})

test('a transcript-less pLDDT model draws its confidence on its own columns', () => {
  const parent = TestParent.create({ structures: [{ uniprotId: 'P04637' }] })
  const s = parent.structures[0]!
  s.setStructureData({
    entities: [
      { entityId: '1', seq: 'MEEP', seqIds: [1, 2, 3, 4], chains: ['A'] },
    ],
    confidence: [
      {
        entityId: '1',
        byLabelSeqId: new Map([
          [1, 30],
          [2, 60],
          [3, 80],
          [4, 95],
        ]),
      },
    ],
  })
  expect(s.confidenceCells).toEqual([
    { col: 0, value: 30 },
    { col: 1, value: 60 },
    { col: 2, value: 80 },
    { col: 3, value: 95 },
  ])
})

test('a structure with a transcript has no panel until it is aligned, then the alignment', () => {
  const parent = TestParent.create({
    structures: [{ userProvidedTranscriptSequence: 'MKAA' }],
  })
  const s = parent.structures[0]!
  expect(s.panelAlignment).toBeUndefined()
  s.setAlignment(pairwiseAlignment)
  expect(s.panelAlignment).toBe(s.alignment)
})
