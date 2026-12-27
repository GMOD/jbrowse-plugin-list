import { genomeHoverToTranscriptPos, residuesInRegions } from './util'

import type { GenomeNaming } from './util'
import type { Region } from '@jbrowse/core/util/types'

interface SessionView {
  id: string
  type: string
  connectedViewId?: string
}

/** The part of jbrowse-plugin-msaview's MsaView model read here. */
interface MsaViewLike extends SessionView {
  /** Genome regions (a codon) under the alignment column the pointer is on,
   * through the MSA's own link to the transcript. */
  connectedHoverHighlights?: Region[]
}

/**
 * The transcript residue a pointer elsewhere in the session is on: the genome
 * view's hover first, else the hovered column of any alignment connected to the
 * same genome view, which is how msaview pairs with a structure too.
 *
 * The alignment is read as the codon msaview maps its column to, never as a
 * column number: the genome is the one coordinate the two plugins share, so
 * this holds for any alignment whose query row is linked to the transcript,
 * such as a Pfam seed row cut to one domain.
 */
export function connectedHoverTranscriptPos({
  hovered,
  views,
  mapping,
  connectedViewId,
  genomeViewReady,
  naming,
}: {
  hovered: unknown
  views: MsaViewLike[]
  mapping:
    | {
        g2p: Record<number, number>
        p2gCodon: Record<number, readonly number[]>
        refName: string
      }
    | undefined
  connectedViewId: string | undefined
  genomeViewReady: boolean
  /** the connected genome view's assembly */
  naming: GenomeNaming
}): { transcriptPos: number; source: 'genome' | 'msa' } | undefined {
  const fromGenome = genomeViewReady
    ? genomeHoverToTranscriptPos(hovered, mapping, naming)
    : undefined
  if (fromGenome !== undefined) {
    return { transcriptPos: fromGenome, source: 'genome' }
  }
  const regions = connectedViewId
    ? views.find(
        v =>
          v.type === 'MsaView' &&
          v.connectedViewId === connectedViewId &&
          !!v.connectedHoverHighlights?.length,
      )?.connectedHoverHighlights
    : undefined
  const { canonicalRefName } = naming
  const codon = mapping
    ? (regions ?? []).filter(
        r => canonicalRefName(r.refName) === canonicalRefName(mapping.refName),
      )
    : []
  const residues = mapping ? residuesInRegions(mapping, codon) : []
  // an alignment on another isoform can read these bases in another frame, so
  // its codon can touch two residues
  const atStart = codon[0] && mapping?.g2p[codon[0].start]
  const fromMsa =
    atStart !== undefined && residues.includes(atStart) ? atStart : residues[0]
  return fromMsa === undefined
    ? undefined
    : { transcriptPos: fromMsa, source: 'msa' }
}
