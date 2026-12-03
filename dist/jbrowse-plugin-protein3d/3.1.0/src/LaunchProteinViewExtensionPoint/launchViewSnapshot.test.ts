import { expect, test } from 'vitest'

import { ALIGNMENT_SITES_MARK } from '../ProteinView/color/liftColor'
import { SOURCE_COLORS } from '../ProteinView/color/sources'
import { launchViewSettings, withGeneModel } from './launchProteinView'
import { normalizeLaunch } from './normalizeLaunch'

import type { FilterMarkInput } from '../ProteinView/residueMarks'

test('every view setting a launch names reaches the view', () => {
  const snapshot = launchViewSettings({
    displayName: 'p53',
    height: 400,
    showControls: true,
    showAlignment: false,
    showHighlight: true,
    showProteinTracks: false,
    compactTracks: false,
    showAllFeatureTracks: true,
    zoomToBaseLevel: false,
    autoScrollAlignment: true,
  })
  expect(snapshot).toMatchObject({
    displayName: 'p53',
    height: 400,
    showControls: true,
    showAlignment: false,
    showHighlight: true,
    showProteinTracks: false,
    compactTracks: false,
    showAllFeatureTracks: true,
    zoomToBaseLevel: false,
    autoScrollAlignment: true,
  })
})

test('an old colorScheme name or flat color lifts to the channel, an unknown name to the default', () => {
  expect(launchViewSettings({ colorScheme: 'alphamissense' })).toEqual(
    expect.objectContaining({
      encoding: { color: { field: 'alphaMissense' } },
      transform: [SOURCE_COLORS.alphaMissense.step],
    }),
  )
  expect(
    launchViewSettings({
      encoding: { color: { field: 'clinvarPathogenicCount' } },
    }).transform,
  ).toEqual([SOURCE_COLORS.clinvarPathogenicCount.step])
  expect(launchViewSettings({ colorScheme: 'no-such-scheme' })).toMatchObject({
    encoding: {},
    transform: [],
  })
  expect(
    launchViewSettings({ color: { field: 'domain' }, colorScheme: 'clinvar' })
      .encoding,
  ).toEqual({ color: { field: 'alignmentDomain' } })
  const bare = launchViewSettings({})
  expect(bare.encoding).toBeUndefined()
  expect(bare.alignmentAlgorithm).toBeUndefined()
})

test("a launch's alignmentDomain color draws the alignment's sites after the marks it writes", () => {
  const written = { site: 'A:1', mark: 'sphere' } as const
  expect(
    launchViewSettings({
      encoding: { color: { field: 'alignmentDomain' } },
      marks: [written],
    }),
  ).toMatchObject({
    transform: [
      SOURCE_COLORS.alignmentDomain.step,
      SOURCE_COLORS.alignmentSite.step,
    ],
    marks: [written, ALIGNMENT_SITES_MARK],
  })
  expect(
    launchViewSettings({ colorScheme: 'alignment-domains' }).marks,
  ).toEqual([ALIGNMENT_SITES_MARK])
})

test('a launch writing the sites mark in another key order beside an alignmentDomain color holds it once', () => {
  const written: FilterMarkInput = {
    encoding: { color: { field: 'alignmentSite' } },
    filter: [{ valid: true, field: 'alignmentSite' }],
    mark: { atoms: 'sidechain', type: 'stick' },
  }
  expect(
    launchViewSettings({
      encoding: { color: { field: 'alignmentDomain' } },
      marks: [written],
    }).marks,
  ).toEqual([written])
})

test('the channel spelling reaches the view as written', () => {
  const encoding = {
    color: { field: 'chain', scale: { unknown: '#cccccc' } },
  }
  expect(launchViewSettings({ encoding })).toEqual({
    alignmentAlgorithm: undefined,
    encoding,
    transform: [],
  })
})

test('a malformed color is refused', () => {
  expect(() =>
    launchViewSettings({ encoding: { color: { field: 'chain', scale: 3 } } }),
  ).toThrow('encoding.color.scale is an object')
})

const isoformModel = {
  url: 'https://alphafold.ebi.ac.uk/files/AF-P04637-4-F1-model_v6.cif',
}

function opened(launch: object) {
  const normalized = normalizeLaunch(launch)
  return 'error' in normalized ? [] : withGeneModel(normalized, isoformModel)
}

test('a gene launch with no structure of its own opens the model its lookup picked', () => {
  expect(
    opened({ gene: 'TP53', transcriptId: 'NM_001126118.2' }),
  ).toMatchObject([isoformModel])
})

// Each entry names its own source, so the uniprotId entry is left to the
// loader, which opens that accession's model: the canonical AF-P04637-F1
test('a gene launch with structures opens what each entry names, not the gene model', () => {
  expect(
    opened({
      gene: 'TP53',
      transcriptId: 'NM_001126118.2',
      structures: [{ uniprotId: 'P04637' }, { pdbId: '1TUP' }],
    }),
  ).toEqual([
    expect.objectContaining({ uniprotId: 'P04637', url: undefined }),
    expect.objectContaining({
      pdbId: '1TUP',
      url: 'https://files.rcsb.org/download/1TUP.cif',
    }),
  ])
})
