import { getSession } from '@jbrowse/core/util'
import { structureCodingSpans } from 'p2s_mapper'

import type { Region } from '@jbrowse/core/util/types'
import type { IAnyStateTreeNode } from '@jbrowse/mobx-state-tree'
import type { LinearGenomeViewModel } from '@jbrowse/plugin-linear-genome-view'
import type { CoordinateMapper, ResidueRange } from 'p2s_mapper'

interface GenomeToTranscriptSeqMapping {
  p2gCodon: Record<number, number[]>
  strand: number
  refName: string
}

/**
 * Minimal model shape needed to map structure positions to genome coords.
 */
interface ProteinGenomeMappingModel {
  genomeToTranscriptSeqMapping: GenomeToTranscriptSeqMapping | undefined
  coordinateMapper: CoordinateMapper | undefined
}

type GenomeNavigator = Pick<
  LinearGenomeViewModel,
  | 'assemblyNames'
  | 'navToLocString'
  | 'centerAt'
  | 'bpToPx'
  | 'bpPerPx'
  | 'width'
  | 'displayedRegions'
>

type NavigateToResiduesModel = IAnyStateTreeNode &
  ProteinGenomeMappingModel & {
    connectedView: GenomeNavigator | undefined
    zoomToBaseLevel: boolean
  }

export type ClickProteinToGenomeModel = NavigateToResiduesModel & {
  setClickedStructureRanges: (ranges: readonly ResidueRange[]) => void
}

function structureRangeSpans(
  { genomeToTranscriptSeqMapping, coordinateMapper }: ProteinGenomeMappingModel,
  ranges: readonly ResidueRange[],
) {
  return genomeToTranscriptSeqMapping && coordinateMapper
    ? structureCodingSpans(
        genomeToTranscriptSeqMapping.p2gCodon,
        coordinateMapper,
        ranges,
      )
    : []
}

/**
 * The genome structure-residue ranges cover, one region per stretch of
 * contiguous coding bases, as a JBrowse highlight takes them. Pure: the caller
 * supplies the assembly and the mapping, so the same conversion serves the
 * hover band, the click band and a test with neither a session nor a connected
 * view.
 */
export function structureRangesToGenomeRegions({
  ranges,
  assemblyName,
  model,
}: {
  ranges: readonly ResidueRange[]
  assemblyName: string | undefined
  model: ProteinGenomeMappingModel
}): Region[] {
  const refName = model.genomeToTranscriptSeqMapping?.refName
  return assemblyName && refName
    ? structureRangeSpans(model, ranges).map(([start, end]) => ({
        assemblyName,
        refName,
        start,
        end,
      }))
    : []
}

/** Moves the connected genome view to the codons of `ranges`, introns and any
 * residues between them included, keeping its scale unless it zooms to bases. */
export async function navigateToResidues({
  model,
  ranges,
}: {
  model: NavigateToResiduesModel
  ranges: readonly ResidueRange[]
}) {
  const session = getSession(model)
  const { connectedView, genomeToTranscriptSeqMapping } = model
  if (!genomeToTranscriptSeqMapping || !connectedView) {
    return
  }
  const { strand, refName } = genomeToTranscriptSeqMapping
  const assemblyName = connectedView.assemblyNames[0]
  if (!assemblyName) {
    return
  }

  const spans = structureRangeSpans(model, ranges)
  if (spans.length === 0) {
    return
  }
  const start = Math.min(...spans.map(span => span[0]))
  const end = Math.max(...spans.map(span => span[1]))

  if (model.zoomToBaseLevel) {
    // start/end are 0-based half-open (from getCodonRanges). navToLocString
    // parses a 1-based locString (parseLocString does start -= 1), so the start
    // must be shifted to 1-based; the half-open end already equals the 1-based
    // inclusive end. Passing the raw 0-based start landed the view 1bp 5'.
    await connectedView.navToLocString(
      `${refName}:${start + 1}-${end}${strand === -1 ? '[rev]' : ''}`,
      undefined,
      0.2,
    )
  } else {
    const { assemblyManager } = session
    const assembly = assemblyManager.get(assemblyName)
    const canonicalRefName = assembly?.getCanonicalRefName(refName) ?? refName
    const center = Math.floor((start + end) / 2)
    if (connectedView.bpToPx({ refName: canonicalRefName, coord: center })) {
      connectedView.centerAt(center, canonicalRefName)
    } else {
      // centerAt moves only along what the view displays, so on another
      // chromosome the view goes there at the scale it has
      const half = Math.round((connectedView.bpPerPx * connectedView.width) / 2)
      await connectedView.navToLocString(
        `${refName}:${Math.max(1, center - half)}-${center + half}${connectedView.displayedRegions[0]?.reversed ? '[rev]' : ''}`,
      )
    }
  }
}

export async function clickProteinToGenome({
  model,
  ranges,
}: {
  model: ClickProteinToGenomeModel
  ranges: readonly ResidueRange[]
}) {
  model.setClickedStructureRanges(ranges)
  await navigateToResidues({ model, ranges })
}
