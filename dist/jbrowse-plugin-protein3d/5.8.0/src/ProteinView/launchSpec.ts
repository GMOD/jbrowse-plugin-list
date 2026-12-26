import {
  DEFAULT_ALIGNMENT_ALGORITHM,
  getAlphaFoldStructureUrl,
  getPdbIdFromUrl,
  getPdbStructureUrl,
  getUniprotIdFromAlphaFoldTarget,
} from 'p2s_mapper'

import {
  expandedColor,
  fieldsRead,
  isAlignmentSitesMark,
  sameValue,
} from './color/expandedColor'
import { transformWithoutStructure } from './color/setting'
import { defaultDisplayName } from './proteinViewSpec'
import { PERSISTED_SETTINGS } from './storedSettings'

import type { LaunchArgs } from '../LaunchProteinViewExtensionPoint/launchProteinView'
import type {
  ConnectedViewSpec,
  ResolvedShortLaunch,
} from '../LaunchProteinViewExtensionPoint/resolveShortLaunch'
import type { ColorChannel, LookupStep } from './color/setting'
import type { FigurePart } from './markProblems'
import type { DistanceMeasurement } from './measurements'
import type { AlignmentZoom, ProteinStructureSpec } from './proteinViewSpec'
import type { StructureFilter } from './residueFilter'
import type { ResidueMark } from './residueMarks'
import type { SavedCamera } from './savedCamera'
import type { SuperposeOn } from './superposeOn'
import type { ProteinSurface } from './surface'
import type { SimpleFeatureSerialized } from '@jbrowse/core/util'
import type { PairwiseAlignment, ResidueRanges } from 'p2s_mapper'

/** A `ProteinView` entry of a session spec, as `LaunchView-ProteinView` takes it. */
export type ProteinViewLaunchEntry = Omit<LaunchArgs, 'session'> & {
  type: 'ProteinView'
}

/** What the readback reads off a connected LinearGenomeView. */
interface GenomeView {
  assemblyNames: readonly string[]
  visibleLocStrings: string
  tracks: readonly { configuration: { trackId: string } }[]
}

/** What the readback reads off a structure. */
interface ReadStructure {
  label: string
  url?: string
  data?: string
  uniprotId?: string
  alphaFoldComplexId?: string
  feature?: SimpleFeatureSerialized
  userProvidedTranscriptSequence: string
  initialSelection?: ResidueRanges
  initialResidues?: ResidueRanges
  initialTranscriptResidues?: ResidueRanges
  pairwiseAlignment?: PairwiseAlignment
  alignmentImported: boolean
  mappedEntityId?: string
  show: boolean
  assembly?: string
  filter?: StructureFilter
  connectedViewId?: string
  connectedView?: GenomeView
  selectionTouched: boolean
}

/** The settings a launch defaults, at the view's defaults. */
const SETTING_DEFAULTS = {
  height: 650,
  showControls: false,
  showAlignment: true,
  showHighlight: false,
  showProteinTracks: true,
  compactTracks: true,
  showAllFeatureTracks: false,
  zoomToBaseLevel: true,
  autoScrollAlignment: false,
  alignmentZoom: 'residues',
  alignmentAlgorithm: DEFAULT_ALIGNMENT_ALGORITHM,
} satisfies Partial<ProteinViewLaunchEntry>

type SettingKey = keyof typeof SETTING_DEFAULTS

function isSettingKey(key: string): key is SettingKey {
  return Object.hasOwn(SETTING_DEFAULTS, key)
}

const SETTING_KEYS = Object.keys(SETTING_DEFAULTS).filter(isSettingKey)

/** What the readback reads off the view. */
interface ReadView extends Record<SettingKey, string | number | boolean> {
  displayName?: string
  height: number
  alignmentZoom: AlignmentZoom
  trackHeight?: number
  encoding: { color?: ColorChannel }
  transform: readonly LookupStep[]
  camera?: SavedCamera
  superposeOn?: SuperposeOn
  surface?: ProteinSurface
  distances?: DistanceMeasurement[]
  marks?: ResidueMark[]
  silhouettes?: FigurePart
  occlusion?: FigurePart
  structures: readonly ReadStructure[]
}

/** Looks a transcript up as a launch's `transcriptId` does. */
type TranscriptLookup = (
  transcriptId: string,
  connectedView: ConnectedViewSpec,
) => Promise<ResolvedShortLaunch>

/**
 * The entries a removal leaves, addressing the same structures in the shorter
 * list. An entry with no `structure` addresses the first, except a filter
 * mark, which draws on every structure and so stays as it is.
 */
export function withoutStructure<T extends { structure?: number }>(
  entries: readonly T[],
  removed: number,
) {
  return entries.flatMap(entry => {
    const index = entry.structure ?? ('filter' in entry ? undefined : 0)
    return index === undefined
      ? [entry]
      : index === removed
        ? []
        : index > removed
          ? [{ ...entry, structure: index - 1 }]
          : [entry]
  })
}

function genomeViewSpec(view: GenomeView): ConnectedViewSpec {
  return {
    assembly: view.assemblyNames[0],
    loc: view.visibleLocStrings,
    tracks: view.tracks.map(track => track.configuration.trackId),
  }
}

/**
 * The shortest source a launch resolves to the same file: a PDB entry's id
 * where the url is RCSB's for it, an accession where it is the AlphaFold model
 * a `uniprotId` opens, else the url, with the accession for the UniProt
 * tracks when the url names another or none.
 */
function structureSource({
  url,
  uniprotId,
  alphaFoldComplexId,
}: ReadStructure): ProteinStructureSpec {
  if (alphaFoldComplexId !== undefined) {
    return { alphaFoldComplexId }
  }
  if (url === undefined || url === getAlphaFoldStructureUrl(uniprotId ?? '')) {
    return { uniprotId }
  }
  const pdbId = getPdbIdFromUrl(url)
  const written = [pdbId?.toUpperCase(), pdbId].find(
    id => id !== undefined && getPdbStructureUrl(id) === url,
  )
  return written !== undefined && uniprotId === undefined
    ? { pdbId: written }
    : uniprotId === undefined ||
        uniprotId === getUniprotIdFromAlphaFoldTarget(url)
      ? { url }
      : { url, uniprotId }
}

function sameTranscript(a: ReadStructure, b: ReadStructure) {
  return (
    sameValue(a.feature, b.feature) &&
    a.userProvidedTranscriptSequence === b.userProvidedTranscriptSequence
  )
}

function transcriptNames(feature: SimpleFeatureSerialized) {
  return [
    ...new Set(
      [feature.name, feature.id, feature.transcript_id].filter(
        (name): name is string => typeof name === 'string',
      ),
    ),
  ]
}

/**
 * The name a launch's `transcriptId` finds the first structure's transcript
 * by, looked up as a re-launch would: the feature and translation it finds
 * have to be the structure's own. Undefined when no name does, or when a
 * structure has no transcript, which a launch-wide one would give it.
 */
async function launchTranscriptId(
  structures: readonly ReadStructure[],
  connectedView: ConnectedViewSpec | undefined,
  lookUp: TranscriptLookup,
) {
  const [first] = structures
  if (!first?.feature || !connectedView || structures.some(s => !s.feature)) {
    return undefined
  }
  for (const name of transcriptNames(first.feature)) {
    const found = await lookUp(name, connectedView).catch(() => undefined)
    if (found && sameTranscript({ ...first, ...found }, first)) {
      return name
    }
  }
  return undefined
}

function transcriptMembers(
  s: ReadStructure,
  launchWide: ReadStructure | undefined,
): ProteinStructureSpec {
  const sequence = s.userProvidedTranscriptSequence
  // a feature goes with its sequence, '' included: a launch translates one
  // written alone
  return launchWide && sameValue(s.feature, launchWide.feature)
    ? sequence === launchWide.userProvidedTranscriptSequence
      ? {}
      : { userProvidedTranscriptSequence: sequence }
    : {
        ...(s.feature ? { feature: s.feature } : {}),
        ...(s.feature || sequence
          ? { userProvidedTranscriptSequence: sequence }
          : {}),
      }
}

function structureEntry(
  s: ReadStructure,
  launchWide: ReadStructure | undefined,
): ProteinStructureSpec {
  return {
    ...structureSource(s),
    ...transcriptMembers(s, launchWide),
    initialSelection: s.initialSelection,
    initialResidues: s.initialResidues,
    initialTranscriptResidues: s.initialTranscriptResidues,
    mappedEntityId: s.mappedEntityId,
    pairwiseAlignment: s.alignmentImported ? s.pairwiseAlignment : undefined,
    show: s.show ? undefined : false,
    assembly: s.assembly,
    filter: s.filter?.length ? s.filter : undefined,
  }
}

// A remembered Tune-menu setting left out of a launch takes the stored
// preference of whoever opens it, so the readback names each one, at its
// default too, and the link opens the same for every reader
const REMEMBERED: ReadonlySet<string> = new Set([
  ...PERSISTED_SETTINGS,
  'alignmentZoom',
])

function changedSettings(view: ReadView) {
  const changed: Partial<ProteinViewLaunchEntry> = {}
  for (const key of SETTING_KEYS) {
    if (REMEMBERED.has(key) || view[key] !== SETTING_DEFAULTS[key]) {
      Object.assign(changed, { [key]: view[key] })
    }
  }
  return changed
}

/**
 * The color as written: the lookup steps and the sites mark the color, the
 * filters and the marks add on their own are left for the launch to add again.
 * A view whose sites mark was taken off keeps its steps written out, since a
 * launch adds the mark only to a color with no step giving its column.
 */
function colorMembers(
  view: Pick<ReadView, 'encoding' | 'transform'>,
  structures: readonly ProteinStructureSpec[],
  marks: readonly ResidueMark[],
) {
  const { encoding } = view
  const fields = fieldsRead({ structures, marks })
  const relaunched = (transform: readonly LookupStep[]) => {
    const added = expandedColor({ encoding, transform }, fields)
    return {
      transform: added.transform ?? [],
      addsSites: (added.marks ?? []).some(isAlignmentSitesMark),
    }
  }
  const short = relaunched([])
  const transform =
    sameValue(short.transform, view.transform) &&
    (!short.addsSites || marks.some(isAlignmentSitesMark))
      ? undefined
      : view.transform
  const { addsSites } = relaunched(transform ?? [])
  return {
    encoding: encoding.color ? encoding : undefined,
    transform,
    marks: marks.filter(mark => !(addsSites && isAlignmentSitesMark(mark))),
  }
}

/**
 * The session spec that re-opens a view, and what of the view it does not
 * carry; see docs/launching.md, `view.launchSpec()`.
 */
export async function readLaunchSpec(view: ReadView, lookUp: TranscriptLookup) {
  const lost: string[] = []
  const genomeView = view.structures.find(
    s => s.data === undefined && s.connectedView,
  )
  view.structures.forEach((s, i) => {
    const name = `structures[${i}] (${s.label})`
    if (s.data !== undefined) {
      lost.push(
        `${name} was opened from inline data, which a launch spec does not carry, so it is left out with the marks, distances and values by site on it`,
      )
    } else if (
      s.connectedView &&
      s.connectedViewId !== genomeView?.connectedViewId
    ) {
      lost.push(
        `${name} is connected to another genome view than the first structure, and a launch connects every structure to one`,
      )
    }
    if (s.data === undefined && s.selectionTouched) {
      lost.push(
        `${name} has a selection made after load; the spec carries the selection it opened with, and its report's \`selection\` is what to write as \`initialSelection\``,
      )
    }
  })
  const kept = view.structures.filter(s => s.data === undefined)
  let marks = view.marks ?? []
  let distances = view.distances ?? []
  let transform = view.transform
  for (let i = view.structures.length - 1; i >= 0; i--) {
    if (view.structures[i]?.data !== undefined) {
      marks = withoutStructure(marks, i)
      distances = withoutStructure(distances, i)
      transform = transformWithoutStructure(transform, i)
    }
  }

  const connectedView = genomeView?.connectedView
    ? genomeViewSpec(genomeView.connectedView)
    : undefined
  const transcriptId = await launchTranscriptId(kept, connectedView, lookUp)
  const launchWide = transcriptId === undefined ? undefined : kept[0]
  const structures = kept.map(s => structureEntry(s, launchWide))
  const color = colorMembers(
    { encoding: view.encoding, transform },
    structures,
    marks,
  )
  const entry: ProteinViewLaunchEntry = {
    type: 'ProteinView',
    displayName:
      view.displayName === defaultDisplayName(kept)
        ? undefined
        : view.displayName,
    transcriptId,
    connectedView,
    structures,
    ...changedSettings(view),
    trackHeight: view.trackHeight,
    encoding: color.encoding,
    transform: color.transform,
    camera: view.camera,
    superposeOn: view.superposeOn,
    surface: view.surface,
    marks: color.marks.length > 0 ? color.marks : undefined,
    distances: distances.length > 0 ? distances : undefined,
    silhouettes: view.silhouettes,
    occlusion: view.occlusion,
  }
  return { spec: { views: [entry] }, lost }
}
