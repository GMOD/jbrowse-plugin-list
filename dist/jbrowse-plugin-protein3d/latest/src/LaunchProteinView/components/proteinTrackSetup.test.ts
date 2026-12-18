import { expect, test } from 'vitest'

import { cssPainterOf, ordinalPaint } from '../../ProteinView/color/paint'
import { UNIPROT_FEATURE_COLOR } from '../../ProteinView/uniprotFeatureTypes'
import { proteinTrackConfs } from './proteinTrackSetup'

const GFF = 'https://rest.uniprot.org/uniprotkb/P04637.gff'

const alphaMissense = {
  type: 'MultiQuantitativeTrack',
  trackId: 'P04637-AlphaMissense-scores',
  name: 'AlphaMissense scores',
  assemblyNames: ['P04637'],
  adapter: {
    type: 'AlphaMissensePathogenicityAdapter',
    location: {
      uri: 'https://alphafold.ebi.ac.uk/files/AF-P04637-F1-aa-substitutions.csv',
    },
  },
  displays: [
    {
      type: 'LinearWiggleDisplay',
      displayId: 'P04637-AlphaMissense-scores-LinearWiggleDisplay',
      defaultRendering: 'density',
      encoding: {
        color: {
          field: 'score',
          scale: {
            type: 'linear',
            range: ['#2c7bb6', '#ffffff', '#d7191c'],
            domainMid: 0.5,
          },
          legend: { title: 'AlphaMissense pathogenicity' },
        },
      },
    },
  ],
}

const antigen = {
  type: 'FeatureTrack',
  trackId: 'P04637-Antigen',
  name: 'Antigen',
  adapter: {
    type: 'Gff3Adapter',
    gffLocation: {
      uri: 'https://www.ebi.ac.uk/proteins/api/antigen/P04637?format=gff',
    },
  },
  assemblyNames: ['P04637'],
  displays: [
    {
      type: 'LinearBasicDisplay',
      displayId: 'P04637-Antigen-LinearBasicDisplay',
      height: 40,
    },
  ],
}

function featureTrack(height: number) {
  return {
    type: 'FeatureTrack',
    trackId: 'P04637-UniProt-features',
    name: 'UniProt features',
    adapter: { type: 'Gff3Adapter', gffLocation: { uri: GFF } },
    assemblyNames: ['P04637'],
    displays: [
      {
        displayId: 'P04637-UniProt-features-LinearBasicDisplay',
        type: 'LinearBasicDisplay',
        encoding: { color: UNIPROT_FEATURE_COLOR },
        facet: { field: 'type', sort: UNIPROT_FEATURE_COLOR.scale.domain },
        legend: { show: false },
        height,
      },
    ],
  }
}

test('prefixed by the accession, the configs are the ones the session used to hold', () => {
  expect(
    proteinTrackConfs({
      uniprotId: 'P04637',
      featureTypes: ['Chain', 'DNA binding'],
      confidenceUrl: 'https://example.org/confidence.json',
      idPrefix: 'P04637',
    }),
  ).toEqual([
    featureTrack(112),
    antigen,
    {
      type: 'QuantitativeTrack',
      trackId: 'P04637-AlphaFold-confidence',
      name: 'AlphaFold confidence',
      adapter: {
        type: 'AlphaFoldConfidenceAdapter',
        location: { uri: 'https://example.org/confidence.json' },
      },
      assemblyNames: ['P04637'],
      displays: [
        {
          type: 'LinearWiggleDisplay',
          displayId: 'P04637-AlphaFold-confidence-LinearWiggleDisplay',
          encoding: {
            color: {
              field: 'score',
              scale: {
                type: 'threshold',
                domain: ['50', '70', '90'],
                range: ['#ff7d45', '#ffdb13', '#65cbf3', '#0053d6'],
                names: [
                  'Very low (< 50)',
                  'Low (50–70)',
                  'Confident (70–90)',
                  'Very high (≥ 90)',
                ],
              },
              legend: { title: 'AlphaFold per-residue confidence (pLDDT)' },
            },
          },
        },
      ],
    },
    alphaMissense,
  ])
})

test('an entry with no confidence url gets no confidence track', () => {
  expect(
    proteinTrackConfs({
      uniprotId: 'P04637',
      featureTypes: [],
      confidenceUrl: undefined,
      idPrefix: 'P04637',
    }),
  ).toEqual([featureTrack(60), antigen, alphaMissense])
})

// TP53's fifteen types drew nineteen GPU tracks, three past the page's
// WebGL2 contexts, and the page wedged blank
test('every feature type is a section of one track, ordered and colored by one object', () => {
  const [features] = proteinTrackConfs({
    uniprotId: 'P04637',
    featureTypes: ['Turn', 'Novel type', 'Chain', 'Domain', 'Another type'],
    confidenceUrl: undefined,
    idPrefix: 'P04637',
  })
  expect(features).toEqual(featureTrack(190))
})

// The 3D bars colored Zinc finger red and Region green while the 1D track,
// which named no color, painted every type the host's default
test("the 1D track paints a type the 3D bar's color, and an unlisted one grey", () => {
  const [features] = proteinTrackConfs({
    uniprotId: 'P04637',
    featureTypes: [],
    confidenceUrl: undefined,
    idPrefix: 'P04637',
  })
  const { scale } = (
    features?.displays as {
      encoding: {
        color: { scale: { type: string; domain: string[]; range: string[] } }
      }
    }[]
  )[0]!.encoding.color
  expect(scale.type).toBe('ordinal')
  const paint = cssPainterOf(
    ordinalPaint([], { ...UNIPROT_FEATURE_COLOR.scale, ...scale }),
  )
  // a site a few residues wide is saturated, a span pale
  expect(paint('Active site')).toBe('#d62728')
  expect(paint('Region')).toBe('#aec7e8')
  expect(paint('Novel type')).toBe('#999999')
})

test('the prefix reaches every track and display id, and nothing else', () => {
  const args = {
    uniprotId: 'P04637',
    featureTypes: ['Chain'],
    confidenceUrl: 'https://example.org/confidence.json',
  }
  const plain = proteinTrackConfs({ ...args, idPrefix: 'P04637' })
  const prefixed = proteinTrackConfs({ ...args, idPrefix: 'view1-P04637' })
  const ids = JSON.stringify(prefixed).match(/"(trackId|displayId)":"[^"]+"/g)
  expect(ids).toHaveLength(8)
  expect(ids?.every(id => id.includes(':"view1-P04637-'))).toBe(true)
  expect(
    JSON.parse(
      JSON.stringify(prefixed).replaceAll(
        /"(trackId|displayId)":"view1-/g,
        '"$1":"',
      ),
    ),
  ).toEqual(plain)
})
