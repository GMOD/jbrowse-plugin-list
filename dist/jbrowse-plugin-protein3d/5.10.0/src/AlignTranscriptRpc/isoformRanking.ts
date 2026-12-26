import { classifyIsoforms, pickStructureSequence } from 'p2s_mapper'

import type { ClassifiedIsoforms, Isoform } from 'p2s_mapper'

export interface IsoformRanking {
  /** the chain the isoforms are compared against; see pickStructureSequence */
  structureSequence?: string
  ranking: ClassifiedIsoforms
}

/** The launch dialog's isoform order: one alignment per chain to pick the
 * chain, then one per isoform that does not match it exactly. */
export function rankIsoforms(
  isoforms: Isoform[],
  structureSequences?: string[],
): IsoformRanking {
  const structureSequence = pickStructureSequence(structureSequences, isoforms)
  return {
    structureSequence,
    ranking: classifyIsoforms({ isoforms, structureSequence }),
  }
}

/**
 * The isoform to open from a ranking: an exact match to the structure, else the
 * best-aligning one. The annotation's flagged transcript (MANE Select) breaks a
 * tie for that place, which length alone would decide: several isoforms hold
 * all of a crystallized fragment (3BUX's piece of MET), and with no structure
 * every one of them ties.
 */
export function rankedTranscriptId(
  { matches, nonMatches }: ClassifiedIsoforms,
  flaggedId?: string,
) {
  const ranked = matches.length > 0 ? matches : nonMatches
  const best = ranked[0]
  const flagged = ranked.find(
    i =>
      i.id === flaggedId &&
      i.score === best?.score &&
      i.identical === best?.identical,
  )
  return (flagged ?? best)?.id
}
