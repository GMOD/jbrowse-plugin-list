// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/util/thresholdScale.ts (numericDomain, thresholdCuts, thresholdIndex, thresholdLabels)
// sha256 66d5e1163c263b0328c1aa9b54efc9c654a38d1a925a549db30f90048f78b237 of what follows; edit the host and re-sync.

import { numericValue } from './numericValue'

/**
 * #api
 * A domain written as strings — the shared `domain` slot is a `stringArray` —
 * read back as the numbers it names. A member that is not a number reads NaN,
 * which every comparison against it declines.
 */
export function numericDomain(domain: readonly (string | number)[]): number[] {
  return domain.map(Number)
}

/**
 * #api
 * A threshold scale's cut points as {@link thresholdIndex} walks them: the
 * numbers the domain names, ascending. Cuts written high to low, as p-value
 * thresholds often are, left the middle interval unreachable, the walk stopping
 * at the first cut a value is under.
 */
export function thresholdCuts(domain: readonly (string | number)[]): number[] {
  return numericDomain(domain)
    .filter(cut => Number.isFinite(cut))
    .sort((a, b) => a - b)
}

/**
 * #api
 * The bin a value falls in: how many of the ascending cut points it is at or
 * past, so a palette with one more entry than the domain paints it as
 * `palette[thresholdIndex(value, domain)]`. A value that is not a number is
 * in no bin and answers -1; an infinite one takes the end bin on its side, as
 * d3's threshold scale places it, so a `-log10` of a zero p-value falls in
 * the top bin.
 */
export function thresholdIndex(
  value: unknown,
  domain: readonly number[],
): number {
  const v = numericValue(value)
  if (Number.isNaN(v)) {
    return -1
  }
  let i = 0
  while (i < domain.length && v >= domain[i]!) {
    i++
  }
  return i
}

/**
 * #api
 * What a threshold scale's bins are called in a key, one label per palette
 * entry: `< a` below the first cut, `a – b` between two, `≥ b` past the last.
 */
export function thresholdLabels(domain: readonly number[]): string[] {
  if (domain.length === 0) {
    return ['any value']
  }
  return [
    `< ${domain[0]}`,
    ...domain.slice(1).map((cut, i) => `${domain[i]} – ${cut}`),
    `≥ ${domain.at(-1)}`,
  ]
}
