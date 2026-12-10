// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/util/groupKeys.ts (OVERFLOW_GROUP_KEY, groupKeyRank, NUMERIC, DIGIT_RUNS, compareRuns, compareGroupKeys, groupKeyComparator)
// sha256 78d2e3b851d13ce2a6f1eda5c8d800fe60af65fdfb552725e97b2bb3ec876add of what follows; edit the host and re-sync.

/**
 * The ordering every in-track group-by shares, whatever partitioned the
 * features: named groups first, then the `''` catch-all a dimension files its
 * unanswerable features under, then the overflow bucket a capped partition
 * merged its tail into.
 */

// '\0' cannot collide with a real tag value or refName, and the rank below
// pins it dead last so a merged tail never displaces a named group.
export const OVERFLOW_GROUP_KEY = '\u0000overflow'

function groupKeyRank(key: string) {
  return key === '' ? 1 : key === OVERFLOW_GROUP_KEY ? 2 : 0
}

const NUMERIC = /^-?\d+(\.\d+)?$/

const DIGIT_RUNS = /\d+|\D+/g

function compareRuns(a: string, b: string) {
  const runsA = a.match(DIGIT_RUNS) ?? []
  const runsB = b.match(DIGIT_RUNS) ?? []
  const shared = Math.min(runsA.length, runsB.length)
  for (let i = 0; i < shared; i++) {
    const x = runsA[i]!
    const y = runsB[i]!
    if (x === y) {
      continue
    }
    if (/^\d/.test(x) && /^\d/.test(y)) {
      const nx = Number(x)
      const ny = Number(y)
      if (nx !== ny) {
        return nx < ny ? -1 : 1
      }
      return x.length < y.length ? -1 : 1
    }
    return x < y ? -1 : 1
  }
  return runsA.length - runsB.length
}

/**
 * Numbers first by value, then every other key run by run with digit runs by
 * magnitude, so -1 before 1 and chr2 before chr10. The two classes never
 * interleave: a signed or decimal number read run by run orders differently
 * than by value, and letting them mix made the order intransitive.
 */
export function compareGroupKeys(a: string, b: string) {
  const rankDiff = groupKeyRank(a) - groupKeyRank(b)
  if (rankDiff !== 0 || a === b) {
    return rankDiff
  }
  const numA = NUMERIC.test(a)
  const numB = NUMERIC.test(b)
  if (numA !== numB) {
    return numA ? -1 : 1
  }
  if (numA) {
    const diff = Number(a) - Number(b)
    if (diff !== 0) {
      return diff < 0 ? -1 : 1
    }
  }
  return compareRuns(a, b)
}

/**
 * The order a facet's `sort` or a categorical scale's `domain` declares: the
 * keys it lists come first, in that order, and the rest follow under
 * `compareGroupKeys`. A listed value is a placement and an unlisted one is not
 * an error.
 */
export function groupKeyComparator(order?: readonly string[]) {
  if (!order?.length) {
    return compareGroupKeys
  }
  const rank = new Map<string, number>()
  order.forEach((key, i) => {
    if (!rank.has(key)) {
      rank.set(key, i)
    }
  })
  return (a: string, b: string) => {
    const ra = rank.get(a) ?? Infinity
    const rb = rank.get(b) ?? Infinity
    return ra !== rb ? (ra < rb ? -1 : 1) : compareGroupKeys(a, b)
  }
}
