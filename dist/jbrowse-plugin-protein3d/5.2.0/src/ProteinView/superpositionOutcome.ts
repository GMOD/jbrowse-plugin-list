import { CORE_CUTOFF } from './coreFit'
import { superposeOnText } from './superposeOn'

import type { SuperposeOn } from './superposeOn'

/** Fewer traced residues than this and TM-align has too little fold to place
 * a chain by: a 10-residue peptide on an MHC groove scored 0.27. */
export const MIN_TM_ALIGN_RESIDUES = 30

/** TM-align's own threshold for two chains sharing a fold, normalised by the
 * shorter chain so a domain-sized crystal on a full-length model is not
 * penalised for the residues it never had. */
export const MIN_TM_SCORE = 0.5

/** The fewest residue pairs a fit by transcript position is trusted on. */
export const MIN_RESIDUE_PAIRS = 5

/** The fewest corresponding pairs a fit on their rigid core is made from;
 * fewer, a peptide's, are fit whole. */
export const MIN_CORE_PAIRS = 30

/** Identity over those pairs below which they are chance, not the same
 * protein: NRAS's transcript re-mapped to 9BTM's SHOC2 pairs 48 residues at
 * 27%, the best decoy among a ribosome's 55 chains reached 29%, and 7OW4's
 * NRAS peptide pairs 8 of 8. */
export const MIN_PAIR_IDENTITY = 0.5

export interface SuperposedChain {
  label: string
  /** author chain id of the copy aligned, absent when the whole structure is */
  chain?: string
}

export type FallbackReason =
  | { kind: 'short'; residues: number; of: SuperposedChain }
  | { kind: 'dissimilar'; tmScore: number }

export interface ResiduePairs {
  count: number
  /** the fraction of pairs whose two residues are the same amino acid */
  identity: number
}

export interface ResiduePairFit extends ResiduePairs {
  /** over every pair, as placed */
  rmsd: number
  /** the pairs within `CORE_CUTOFF` of each other as placed, and their RMSD */
  core: { count: number; rmsd: number }
}

/**
 * How the view's `superposeOn` bore on a placement: `fit` made it on the
 * region's pairs, `unused` found them too few or too unlike to place by
 * (`coreCorresponds`) and placed the structure as with no region.
 */
export type SuperposedOn = SuperposeOn &
  (
    | { use: 'fit'; pairs: ResiduePairFit }
    | { use: 'unused'; pairs: ResiduePairs }
  )

export type SuperpositionOutcome = (
  | {
      method: 'tm-align'
      structure: SuperposedChain
      pivot: SuperposedChain
      tmScore: number
      rmsd: number
      alignedLength: number
      pairs?: ResiduePairFit
    }
  | {
      method: 'residue-core'
      structure: SuperposedChain
      pivot: SuperposedChain
      pairs: ResiduePairFit
    }
  | {
      method: 'residue-pairs'
      structure: SuperposedChain
      pivot: SuperposedChain
      reason: FallbackReason
      pairs: ResiduePairFit
    }
  | {
      method: 'unmoved'
      structure: SuperposedChain
      pivot: SuperposedChain
      reason: FallbackReason
      pairs: ResiduePairs
    }
) & {
  /** absent with no region, and for a chain no transcript maps */
  superposeOn?: SuperposedOn
}

/**
 * Why TM-align's placement is not to be used, if it is not: either chain too
 * short to have a fold, or a TM-score two unrelated folds reach. Both checks
 * need the residue pairs to fall back on, so only chains mapped to the
 * transcript are judged.
 */
export function shortChain(
  pivot: SuperposedChain & { residues: number },
  structure: SuperposedChain & { residues: number },
): FallbackReason | undefined {
  const shorter = structure.residues <= pivot.residues ? structure : pivot
  return shorter.residues < MIN_TM_ALIGN_RESIDUES
    ? {
        kind: 'short',
        residues: shorter.residues,
        of: { label: shorter.label, chain: shorter.chain },
      }
    : undefined
}

export function dissimilarFold(tmScore: number): FallbackReason | undefined {
  return tmScore < MIN_TM_SCORE ? { kind: 'dissimilar', tmScore } : undefined
}

export function pairsCorrespond({ count, identity }: ResiduePairs) {
  return count >= MIN_RESIDUE_PAIRS && identity >= MIN_PAIR_IDENTITY
}

/** Pairs enough, and alike enough, to place a structure by their core. */
export function coreCorresponds(pairs: ResiduePairs) {
  return pairs.count >= MIN_CORE_PAIRS && pairsCorrespond(pairs)
}

export function chainName({ label, chain }: SuperposedChain) {
  return chain ? `${label} chain ${chain}` : label
}

function reasonText(reason: FallbackReason) {
  return reason.kind === 'short'
    ? `${chainName(reason.of)} has ${reason.residues} traced residues, too few for TM-align to place it`
    : `TM-align found no shared fold (TM-score ${reason.tmScore.toFixed(2)}, under ${MIN_TM_SCORE})`
}

/**
 * Why the region was not fit on, for a placement that left it unused, in a
 * sentence naming the region.
 */
export function superposeOnUnused(outcome: SuperpositionOutcome) {
  const on = outcome.superposeOn
  if (on?.use !== 'unused') {
    return undefined
  }
  const { count, identity } = on.pairs
  const why =
    count < MIN_CORE_PAIRS
      ? `only ${count} residues aligned to the same transcript positions as ${chainName(outcome.pivot)}'s, under the ${MIN_CORE_PAIRS} a fit is made from`
      : `${count} residues aligned to the same transcript positions as ${chainName(outcome.pivot)}'s, ${Math.round(identity * 100)}% identical, under the ${MIN_PAIR_IDENTITY * 100}% that says they are the same protein's`
  return `superposeOn's ${superposeOnText(on)} hold ${why}, so ${chainName(outcome.structure)} was placed as with no region.`
}

/**
 * The superposition in a sentence, for the Mol* log and the header's tooltip.
 */
export function describeSuperposition(outcome: SuperpositionOutcome) {
  const unused = superposeOnUnused(outcome)
  const line = placementLine(outcome)
  return unused ? `${line} ${unused}` : line
}

function placementLine(outcome: SuperpositionOutcome) {
  const mobile = chainName(outcome.structure)
  const pivot = chainName(outcome.pivot)
  if (outcome.method === 'tm-align') {
    const { tmScore, rmsd, alignedLength, pairs } = outcome
    return `Superposed ${mobile} on ${pivot} by TM-align: TM-score ${tmScore.toFixed(2)}, RMSD ${rmsd.toFixed(2)} Å over ${alignedLength} aligned residues${
      pairs
        ? `; ${pairs.count} residues aligned to the same transcript position sit ${pairs.rmsd.toFixed(2)} Å apart`
        : ''
    }.`
  }
  const on = outcome.superposeOn
  if (outcome.method === 'residue-core' && on?.use === 'fit') {
    const { count, rmsd, core } = on.pairs
    const all = outcome.pairs
    return `Superposed ${mobile} on ${pivot} by the rigid core of the ${count} residues aligned to the same transcript positions in superposeOn's ${superposeOnText(on)}: ${core.count} lie within ${CORE_CUTOFF} Å (RMSD ${core.rmsd.toFixed(2)} Å), all ${count} at RMSD ${rmsd.toFixed(2)} Å; all ${all.count} residues aligned to the same transcript positions sit at RMSD ${all.rmsd.toFixed(2)} Å, ${all.core.count} within ${CORE_CUTOFF} Å.`
  }
  if (outcome.method === 'residue-core') {
    const { count, rmsd, core } = outcome.pairs
    return `Superposed ${mobile} on ${pivot} by the rigid core of the ${count} residues aligned to the same transcript positions: ${core.count} lie within ${CORE_CUTOFF} Å (RMSD ${core.rmsd.toFixed(2)} Å), all ${count} at RMSD ${rmsd.toFixed(2)} Å.`
  }
  if (outcome.method === 'residue-pairs') {
    const { reason, pairs } = outcome
    return `${reasonText(reason)}, so ${mobile} was superposed on ${pivot} by the ${pairs.count} residues aligned to the same transcript positions (RMSD ${pairs.rmsd.toFixed(2)} Å).`
  }
  const { count, identity } = outcome.pairs
  const why =
    count < MIN_RESIDUE_PAIRS
      ? `only ${count} residues align to the same transcript positions as ${pivot}'s`
      : `the ${count} residues aligned to the same transcript positions as ${pivot}'s are ${Math.round(identity * 100)}% identical, under the ${MIN_PAIR_IDENTITY * 100}% that says they are the same protein's`
  return `${reasonText(outcome.reason)}, and ${why}, so ${mobile} was left where its file places it.`
}

/** The header chip's text, for a superposition the reader should know of: a
 * fit on `superposeOn`'s region names it, and a core fit earns one when under
 * half its pairs lie on each other, a hinge or a fold the two do not share. */
export function superpositionChip(outcome: SuperpositionOutcome | undefined) {
  return outcome?.superposeOn?.use === 'fit'
    ? `fit on ${superposeOnText(outcome.superposeOn)}`
    : outcome?.method === 'residue-pairs'
      ? `fit on ${outcome.pairs.count} residues`
      : outcome?.method === 'residue-core' &&
          outcome.pairs.core.count < outcome.pairs.count / 2
        ? `fit on ${outcome.pairs.core.count} of ${outcome.pairs.count} residues`
        : outcome?.method === 'unmoved'
          ? 'not superposed'
          : undefined
}
