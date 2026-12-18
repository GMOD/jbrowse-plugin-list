import { myfetch, uniprotGffUrl } from 'p2s_mapper'

import { PROTEIN_FIELD_PRESETS } from '../../ProteinView/color/presets'
import { SOURCE_COLORS } from '../../ProteinView/color/sources'
import { UNIPROT_FEATURE_COLOR } from '../../ProteinView/uniprotFeatureTypes'

import type { FieldPreset } from '../../vendor/jbrowse-color/colorScale'

export interface ProteinTrackConf {
  [key: string]: unknown
  type: string
  trackId: string
  name: string
}

// A quantitative display's color reads only `score`, and a linear one ramps
// across the plot's y domain, so it takes the ramp's stops, middle and title
function wiggleColor({ scale, legend }: FieldPreset) {
  const { type, range, domainMid, domain, names } = scale
  return {
    field: 'score',
    scale:
      type === 'threshold'
        ? { type, domain, range, names }
        : { type, range, domainMid },
    legend,
  }
}

export async function fetchUniProtFeatureTypes(
  uniprotId: string,
): Promise<string[]> {
  const data = await (await myfetch(uniprotGffUrl(uniprotId))).text()

  return [
    ...new Set(
      data
        .split('\n')
        .filter(f => !f.startsWith('#'))
        // column 3 is the GFF type; a line without one would otherwise become an
        // `undefined`-named track
        .map(f => f.split('\t')[2]?.trim())
        .filter((f): f is string => !!f),
    ),
  ]
}

// One track sectioned by type rather than a track per type: an entry carries
// up to ~20 types, and a page gets 16 WebGL2 contexts, one per GPU track
function uniProtFeatureTrackConf({
  uniprotId,
  featureTypes,
  idPrefix,
}: {
  uniprotId: string
  featureTypes: string[]
  idPrefix: string
}): ProteinTrackConf {
  const trackId = `${idPrefix}-UniProt-features`
  return {
    type: 'FeatureTrack',
    trackId,
    name: 'UniProt features',
    adapter: {
      type: 'Gff3Adapter',
      gffLocation: {
        uri: uniprotGffUrl(uniprotId),
      },
    },
    assemblyNames: [uniprotId],
    displays: [
      {
        displayId: `${trackId}-LinearBasicDisplay`,
        type: 'LinearBasicDisplay',
        encoding: { color: UNIPROT_FEATURE_COLOR },
        facet: { field: 'type', sort: UNIPROT_FEATURE_COLOR.scale.domain },
        // each facet's label names its type, so a key would only repeat them,
        // floating over the protein's C-terminal features
        legend: { show: false },
        height: Math.min(450, 60 + 26 * featureTypes.length),
      },
    ],
  }
}

function antigenTrackConf(
  uniprotId: string,
  idPrefix: string,
): ProteinTrackConf {
  return {
    type: 'FeatureTrack',
    trackId: `${idPrefix}-Antigen`,
    name: 'Antigen',
    adapter: {
      type: 'Gff3Adapter',
      gffLocation: {
        uri: `https://www.ebi.ac.uk/proteins/api/antigen/${uniprotId}?format=gff`,
      },
    },
    assemblyNames: [uniprotId],
    // an entry has a few epitope bars, which the default height leaves in
    // 150 px of white
    displays: [
      {
        type: 'LinearBasicDisplay',
        displayId: `${idPrefix}-Antigen-LinearBasicDisplay`,
        height: 40,
      },
    ],
  }
}

function alphaFoldConfidenceTrackConf({
  uniprotId,
  confidenceUrl,
  idPrefix,
}: {
  uniprotId: string
  confidenceUrl: string
  idPrefix: string
}): ProteinTrackConf {
  return {
    type: 'QuantitativeTrack',
    trackId: `${idPrefix}-AlphaFold-confidence`,
    name: 'AlphaFold confidence',
    adapter: {
      type: 'AlphaFoldConfidenceAdapter',
      location: {
        uri: confidenceUrl,
      },
    },
    assemblyNames: [uniprotId],
    displays: [
      {
        type: 'LinearWiggleDisplay',
        displayId: `${idPrefix}-AlphaFold-confidence-LinearWiggleDisplay`,
        encoding: { color: wiggleColor(PROTEIN_FIELD_PRESETS.plddt) },
      },
    ],
  }
}

function alphaMissenseTrackConf(
  uniprotId: string,
  idPrefix: string,
): ProteinTrackConf {
  return {
    type: 'MultiQuantitativeTrack',
    trackId: `${idPrefix}-AlphaMissense-scores`,
    name: 'AlphaMissense scores',
    assemblyNames: [uniprotId],
    adapter: {
      type: 'AlphaMissensePathogenicityAdapter',
      location: {
        uri: `https://alphafold.ebi.ac.uk/files/AF-${uniprotId}-F1-aa-substitutions.csv`,
      },
    },
    displays: [
      {
        type: 'LinearWiggleDisplay',
        displayId: `${idPrefix}-AlphaMissense-scores-LinearWiggleDisplay`,
        defaultRendering: 'density',
        encoding: { color: wiggleColor(SOURCE_COLORS.alphaMissense.preset) },
      },
    ],
  }
}

/**
 * Every annotation track of a UniProt entry that needs only the entry, as
 * configs for the view to carry; the ClinVar track, which needs the linked
 * transcript, is built by clinVarTrackSource. `idPrefix` has to be unique to
 * the view: two views of one entry each hold their own copy, and a session
 * tree cannot hold one trackId twice.
 */
export function proteinTrackConfs({
  uniprotId,
  featureTypes,
  confidenceUrl,
  idPrefix,
}: {
  uniprotId: string
  featureTypes: string[]
  confidenceUrl: string | undefined
  idPrefix: string
}): ProteinTrackConf[] {
  return [
    uniProtFeatureTrackConf({ uniprotId, featureTypes, idPrefix }),
    antigenTrackConf(uniprotId, idPrefix),
    ...(confidenceUrl
      ? [alphaFoldConfidenceTrackConf({ uniprotId, confidenceUrl, idPrefix })]
      : []),
    alphaMissenseTrackConf(uniprotId, idPrefix),
  ]
}
