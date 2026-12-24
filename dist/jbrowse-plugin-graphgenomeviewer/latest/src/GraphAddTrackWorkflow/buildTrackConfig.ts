import { makeIndexType } from '@jbrowse/core/util/tracks'

import {
  GRAPH_SUFFIX,
  SEGMENTS_SUFFIX,
  WALKS_SUFFIX,
  locationName,
  readsSiblings,
  renamed,
  walkFileSample,
} from '../locationName'
import { besideSegments, segmentsSibling } from './graphManifest'

import type { GraphManifest } from './graphManifest'
import type { FileLocation } from '@jbrowse/core/util'

// 'GfaTabixWalks' is a GfaTabixAdapter read from a walk file, which draws
// the graph without haplotype lanes
export type GraphFileChoice =
  | 'GfaTabixAdapter'
  | 'GfaTabixWalks'
  | 'GfaWalksSyntenyAdapter'
  | 'GbzBaseSyntenyAdapter'
  | 'MinigraphBubbleAdapter'

export const GRAPH_FILE_LABELS: Record<GraphFileChoice, string> = {
  GfaTabixAdapter: 'Indexed GFA (gfa-to-tabix .segs.bed.gz or .graph.bed.gz)',
  GfaTabixWalks: 'Haplotype walks without lanes (.walks.gz)',
  GfaWalksSyntenyAdapter: 'Haplotype walks (.walks.gz)',
  GbzBaseSyntenyAdapter: 'GBZ database (.gbz.db)',
  MinigraphBubbleAdapter: 'Minigraph bubbles (tabix BED)',
}

const WALKS_FIELD =
  'Path to a walk file (<prefix>.<sample>.walks.gz from gfa-to-tabix --walks, for the sample this assembly is)'

export const GRAPH_FILE_FIELDS: Record<GraphFileChoice, string> = {
  GfaTabixAdapter:
    "Path to segments BED (.segs.bed.gz from gfa-to-tabix; the .links.bed.gz, its index and any .graph.json are read beside it), or format 2's .graph.bed.gz",
  GfaTabixWalks: WALKS_FIELD,
  GfaWalksSyntenyAdapter: WALKS_FIELD,
  GbzBaseSyntenyAdapter: 'Path to the .gbz.db written by gbz-base construct',
  MinigraphBubbleAdapter: 'Path to bubbles BED (.bed.gz from gfatools bubble)',
}

const TABIX_INDEX_FIELD =
  'Path to tabix index (optional; the sibling .tbi is assumed, a .csi is recognised by name)'

const WALKS_INDEX_FIELD =
  "Path to the walk file's directory (optional; the sibling .idx is assumed)"

export const GRAPH_INDEX_FIELDS: Record<GraphFileChoice, string> = {
  GfaTabixAdapter: TABIX_INDEX_FIELD,
  GfaTabixWalks: WALKS_INDEX_FIELD,
  GfaWalksSyntenyAdapter: WALKS_INDEX_FIELD,
  GbzBaseSyntenyAdapter:
    'Path to the haplotype index (optional; graph.haplotype-index.db beside the database is assumed)',
  MinigraphBubbleAdapter: TABIX_INDEX_FIELD,
}

function sibling(loc: FileLocation, suffix: string) {
  return renamed(loc, name => name + suffix)
}

function linksLocation(loc: FileLocation) {
  if (!locationName(loc).endsWith(SEGMENTS_SUFFIX)) {
    throw new Error(
      `Expected a segments BED ending in ${SEGMENTS_SUFFIX}, got ${locationName(loc)}`,
    )
  }
  return segmentsSibling(loc, '.links.bed.gz')
}

function tabixIndex(loc: FileLocation, indexLoc: FileLocation | undefined) {
  return indexLoc
    ? {
        location: indexLoc,
        indexType: makeIndexType(locationName(indexLoc), 'CSI', 'TBI'),
      }
    : { location: sibling(loc, '.tbi'), indexType: 'TBI' }
}

function tabixSibling(loc: FileLocation, csi: boolean) {
  return csi
    ? { location: sibling(loc, '.csi'), indexType: 'CSI' }
    : { location: sibling(loc, '.tbi'), indexType: 'TBI' }
}

// The links file's index is assumed beside it, of the kind the segments' is.
function siblingIndex(loc: FileLocation, indexLoc: FileLocation | undefined) {
  const csi =
    indexLoc !== undefined &&
    makeIndexType(locationName(indexLoc), 'CSI', 'TBI') === 'CSI'
  return tabixSibling(loc, csi)
}

// none for a guessed config, which knows no assembly yet; see withWalkReference
function panSN(assembly: string, sample: string) {
  const name = sample.trim()
  return name && assembly ? { assemblyNameToPanSN: { [assembly]: name } } : {}
}

function coarseTier(
  loc: FileLocation,
  indexLoc: FileLocation | undefined,
  tier: GraphManifest['tier'],
) {
  if (!tier) {
    return {}
  }
  if (tier.format === 2) {
    const graph = besideSegments(loc, `${tier.prefix}${GRAPH_SUFFIX}`)
    return {
      coarse: {
        foldBelowBp: tier.foldBelowBp,
        graphLocation: graph,
        graphIndex:
          tier.csi === undefined
            ? siblingIndex(graph, indexLoc)
            : tabixSibling(graph, tier.csi),
      },
    }
  }
  const segs = besideSegments(loc, `${tier.prefix}${SEGMENTS_SUFFIX}`)
  const links = besideSegments(loc, `${tier.prefix}.links.bed.gz`)
  return {
    coarse: {
      foldBelowBp: tier.foldBelowBp,
      segmentsLocation: segs,
      segmentsIndex: siblingIndex(segs, indexLoc),
      linksLocation: links,
      linksIndex: siblingIndex(links, indexLoc),
    },
  }
}

// The user's sample wins; the reference the graph's files name (a manifest's,
// or a walk file's header or name) stands in when blank
function referencePanSN(
  assembly: string,
  sample: string,
  reference: string | undefined,
) {
  const fromManifest = reference === assembly ? undefined : reference
  return panSN(assembly, sample.trim() || fromManifest || '')
}

// a bgzipped GAF is read by its tabix index, a plain one whole
function readsConfig(readsLoc: FileLocation | undefined) {
  return readsLoc
    ? {
        readsLocation: readsLoc,
        ...(locationName(readsLoc).endsWith('.gz') && readsSiblings(readsLoc)
          ? { readsIndex: { location: sibling(readsLoc, '.tbi') } }
          : {}),
      }
    : {}
}

export function buildAdapterConfig({
  choice,
  loc,
  indexLoc,
  readsLoc,
  manifest,
  assembly,
  sample,
  haplotypes = [],
  walkReference,
}: {
  choice: GraphFileChoice
  loc: FileLocation
  indexLoc: FileLocation | undefined
  // a GBZ track's GAF reads, which no other choice takes
  readsLoc?: FileLocation
  // the `.graph.json` beside an rGFA segments file
  manifest?: GraphManifest
  assembly: string
  sample: string
  // a walk file's haplotypes to cut for until the user picks others
  haplotypes?: string[]
  // the reference sample a walk file's header names
  walkReference?: string
}) {
  if (choice === 'GfaTabixWalks' || choice === 'GfaWalksSyntenyAdapter') {
    if (!locationName(loc).endsWith(WALKS_SUFFIX)) {
      throw new Error(
        `Expected a walk file ending in ${WALKS_SUFFIX}, got ${locationName(loc)}`,
      )
    }
    return {
      type: choice === 'GfaTabixWalks' ? 'GfaTabixAdapter' : choice,
      walksLocation: loc,
      walksIndex: indexLoc ?? sibling(loc, '.idx'),
      // stated even where it is the assembly's own name, or the track would be
      // mapped to the sample its file name suggests; see withWalkReference
      ...panSN(
        assembly,
        sample.trim() ||
          (walkReference ?? walkFileSample(locationName(loc)) ?? ''),
      ),
      ...(haplotypes.length > 0 ? { defaultHaplotypes: haplotypes } : {}),
    }
  }
  if (choice === 'GbzBaseSyntenyAdapter') {
    return {
      type: 'GbzBaseSyntenyAdapter',
      gbzDbLocation: loc,
      ...(indexLoc ? { haplotypeIndexLocation: indexLoc } : {}),
      ...readsConfig(readsLoc),
      ...panSN(assembly, sample),
    }
  }
  if (choice === 'MinigraphBubbleAdapter') {
    return {
      type: 'MinigraphBubbleAdapter',
      bubblesLocation: loc,
      index: tabixIndex(loc, indexLoc),
      ...panSN(assembly, sample),
    }
  }
  // as in the config `gfa-to-tabix build` writes: the walk file up close, and
  // the tier past where that is drawn. A walk file has one reference sample, so a
  // track on another reads the index
  const named = sample.trim().split('#')[0]
  if (manifest?.walks && (!named || named === manifest.reference)) {
    const walks = besideSegments(loc, manifest.walks)
    return {
      type: 'GfaTabixAdapter',
      walksLocation: walks,
      walksIndex: sibling(walks, '.idx'),
      ...referencePanSN(assembly, sample, manifest.reference),
      ...coarseTier(loc, indexLoc, manifest.tier),
    }
  }
  if (locationName(loc).endsWith(GRAPH_SUFFIX)) {
    return {
      type: 'GfaTabixAdapter',
      graphLocation: loc,
      graphIndex: tabixIndex(loc, indexLoc),
      ...referencePanSN(assembly, sample, manifest?.reference),
      ...coarseTier(loc, indexLoc, manifest?.tier),
    }
  }
  const links = linksLocation(loc)
  return {
    type: 'GfaTabixAdapter',
    segmentsLocation: loc,
    segmentsIndex: tabixIndex(loc, indexLoc),
    linksLocation: links,
    linksIndex: siblingIndex(links, indexLoc),
    ...referencePanSN(assembly, sample, manifest?.reference),
    ...coarseTier(loc, indexLoc, manifest?.tier),
  }
}

export function buildTrackConfig(args: {
  choice: GraphFileChoice
  loc: FileLocation
  indexLoc: FileLocation | undefined
  readsLoc?: FileLocation
  manifest?: GraphManifest
  assembly: string
  sample: string
  haplotypes?: string[]
  walkReference?: string
  trackId: string
  name: string
}) {
  const { choice, assembly, trackId, name } = args
  return {
    type: choice === 'MinigraphBubbleAdapter' ? 'FeatureTrack' : 'GraphTrack',
    trackId,
    name,
    assemblyNames: [assembly],
    adapter: buildAdapterConfig(args),
    ...(choice === 'GfaTabixAdapter' || choice === 'GfaTabixWalks'
      ? {
          displayDefaults: {
            labels: { name: { show: false }, description: { show: false } },
          },
        }
      : {}),
  }
}
