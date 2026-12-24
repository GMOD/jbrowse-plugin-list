import { rangeList } from 'p2s_mapper'

import { isRecord } from '../LaunchProteinView/utils/isRecord'

import type { ResidueRanges } from 'p2s_mapper'

/**
 * The residues every fit of the same protein's chains is made on, in place of
 * the rigid core of all their pairs: 1-based inclusive residues of the
 * transcript's own translation, as `initialTranscriptResidues` names them, so
 * one domain lies residue on residue in every structure whatever its
 * numbering.
 */
export interface SuperposeOn {
  transcriptResidues: ResidueRanges
}

const RANGES = '{ start, end } numbers or a non-empty array of them'

function rangeProblems(at: string, range: unknown) {
  if (
    !isRecord(range) ||
    typeof range.start !== 'number' ||
    typeof range.end !== 'number'
  ) {
    return [`${at} is not { start, end } numbers`]
  }
  const { start, end } = range
  return !Number.isInteger(start) || !Number.isInteger(end)
    ? [`${at} is not whole residue numbers (${start}–${end})`]
    : start < 1
      ? [`${at}.start is a 1-based transcript residue, not ${start}`]
      : end < start
        ? [`${at} ends before it starts (${start}–${end})`]
        : []
}

/** Why `value` is not a `superposeOn`, one reason each; none for absent. */
export function superposeOnProblems(value: unknown): string[] {
  if (value === undefined) {
    return []
  }
  if (!isRecord(value)) {
    return ['superposeOn is { transcriptResidues }']
  }
  const unknownKeys = Object.keys(value).filter(
    key => key !== 'transcriptResidues',
  )
  const { transcriptResidues: ranges } = value
  const at = 'superposeOn.transcriptResidues'
  return [
    ...(unknownKeys.length > 0
      ? [`superposeOn takes transcriptResidues, not ${unknownKeys.join(', ')}`]
      : []),
    ...(ranges === undefined
      ? ['superposeOn needs transcriptResidues']
      : Array.isArray(ranges)
        ? ranges.length === 0
          ? [`${at} is ${RANGES}`]
          : ranges.flatMap((range, i) => rangeProblems(`${at}[${i}]`, range))
        : isRecord(ranges)
          ? rangeProblems(at, ranges)
          : [`${at} is ${RANGES}`]),
  ]
}

export function isSuperposeOn(value: unknown): value is SuperposeOn {
  return value !== undefined && superposeOnProblems(value).length === 0
}

/** Whether a 0-based transcript position lies in the region. */
export function inSuperposeOn(
  { transcriptResidues }: SuperposeOn,
  position: number,
) {
  return rangeList(transcriptResidues).some(
    ({ start, end }) => position + 1 >= start && position + 1 <= end,
  )
}

/** The region as a reader writes it: `transcript residues 30–59, 118–160`. */
export function superposeOnText({ transcriptResidues }: SuperposeOn) {
  const ranges = rangeList(transcriptResidues)
  return `transcript residue${ranges.length === 1 && ranges[0]?.start === ranges[0]?.end ? '' : 's'} ${ranges
    .map(({ start, end }) => (start === end ? `${start}` : `${start}–${end}`))
    .join(', ')}`
}

/** What the superposition depends on of the region, compared by value. */
export function superposeOnKey(superposeOn: SuperposeOn | undefined) {
  return (
    superposeOn && JSON.stringify(rangeList(superposeOn.transcriptResidues))
  )
}
