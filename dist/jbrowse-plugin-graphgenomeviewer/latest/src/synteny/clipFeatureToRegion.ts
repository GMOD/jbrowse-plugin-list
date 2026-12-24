import {
  clipSyntenyFeature,
  getAlignmentOps,
  splitSyntenyFeatureAtGaps,
} from '@jbrowse/synteny-core'

import SyntenyFeature from './SyntenyFeature.ts'

import type { Feature, SimpleFeatureSerialized } from '@jbrowse/core/util'

interface Interval {
  start: number
  end: number
}

interface ClippedIntervals extends Interval {
  mateStart: number
  mateEnd: number
}

interface Piece extends ClippedIntervals {
  suffix: string
  cigar?: Uint32Array
}

const ALIGNMENT_STRING_FIELDS = ['CIGAR', 'cs', 'coarseCigar', 'cg', 'cr']

type SerializedMate = NonNullable<SimpleFeatureSerialized['mate']>

function isMate(mate: unknown): mate is SerializedMate {
  return (
    typeof mate === 'object' &&
    mate !== null &&
    'refName' in mate &&
    'start' in mate &&
    'end' in mate &&
    typeof mate.refName === 'string' &&
    typeof mate.start === 'number' &&
    typeof mate.end === 'number'
  )
}

function mateOf(feature: Feature) {
  const mate: unknown = feature.get('mate')
  return isMate(mate) ? mate : undefined
}

// A record with no alignment string maps its two intervals onto each other in
// proportion, the way the synteny launch interpolates across such a block; a
// reverse-strand record runs its mate from the far end.
function interpolateClip(
  own: Interval,
  mate: Interval,
  strand: number,
  window: Interval,
): ClippedIntervals | undefined {
  const lo = Math.max(own.start, window.start)
  const hi = Math.min(own.end, window.end)
  const ratio = (mate.end - mate.start) / Math.max(own.end - own.start, 1)
  const mateAt = (q: number) =>
    strand === -1
      ? mate.end - (q - own.start) * ratio
      : mate.start + (q - own.start) * ratio
  const a = Math.round(mateAt(lo))
  const b = Math.round(mateAt(hi))
  return hi > lo
    ? { start: lo, end: hi, mateStart: Math.min(a, b), mateEnd: Math.max(a, b) }
    : undefined
}

// A record inside the window is its own clip, and skips parsing its alignment
// string, unless the runs or the ops are wanted, which only the string knows.
function clipIntervals(
  feature: Feature,
  mate: Interval,
  window: Interval,
  splitAtGapBp: number | undefined,
  keepAlignment: boolean,
): Piece[] {
  const own = { start: feature.get('start'), end: feature.get('end') }
  const strand = feature.get('strand') === -1 ? -1 : 1
  const holds = (i: Interval) => i.start >= window.start && i.end <= window.end
  const windowSuffix = `:${window.start}-${window.end}`
  const ops =
    holds(own) && splitAtGapBp === undefined && !keepAlignment
      ? undefined
      : getAlignmentOps(feature)
  if (ops === undefined) {
    if (holds(own)) {
      return [{ ...own, mateStart: mate.start, mateEnd: mate.end, suffix: '' }]
    }
    const clipped = interpolateClip(own, mate, strand, window)
    return clipped === undefined ? [] : [{ ...clipped, suffix: windowSuffix }]
  } else {
    const runs =
      splitAtGapBp === undefined
        ? [{ ...own, mateStart: mate.start, mateEnd: mate.end, cigar: ops }]
        : splitSyntenyFeatureAtGaps(
            ops,
            own.start,
            mate.start,
            mate.end,
            strand,
            splitAtGapBp,
          )
    return runs.flatMap((run, i) => {
      const clipped = clipSyntenyFeature(
        run.cigar,
        run.start,
        run.mateStart,
        run.mateEnd,
        strand,
        window.start,
        window.end,
      )
      const numbered = runs.length > 1 ? `/${i}` : ''
      return clipped === undefined
        ? []
        : [
            {
              ...clipped,
              suffix: `${holds(run) ? '' : windowSuffix}${numbered}`,
            },
          ]
    })
  }
}

function clippedFeature(
  feature: Feature,
  mate: SerializedMate,
  { suffix, cigar, ...clipped }: Piece,
  window: Interval,
  keepAlignment: boolean,
) {
  const source = feature.toJSON()
  const data: SimpleFeatureSerialized = {
    ...source,
    uniqueId: `${feature.id()}${suffix}`,
    recordId: source.recordId ?? feature.id(),
    clipWindow: `${window.start}-${window.end}`,
    start: clipped.start,
    end: clipped.end,
    mate: { ...mate, start: clipped.mateStart, end: clipped.mateEnd },
  }
  if (source.syntenyId !== undefined) {
    data.syntenyId = `${String(source.syntenyId)}${suffix}`
  }
  for (const field of ALIGNMENT_STRING_FIELDS) {
    delete data[field]
  }
  if (keepAlignment && cigar) {
    data.alignmentOps = cigar
  }
  return new SyntenyFeature(data)
}

/**
 * The pieces of one pairwise record inside `window`, on both axes: none when
 * the record misses the window, one otherwise, and with `splitAtGapBp` one per
 * gap-free run of its alignment, each its own feature and its own `syntenyId`
 * group. A piece the window cuts is named after the window, and one it holds
 * whole is not, so a selected piece survives a pan; a run is numbered by its
 * place in the record. A piece keeps every field of the record except the
 * alignment strings, a `recordId` that names the record it was cut from, so a
 * display can tell two runs of one record from two records, and a `clipWindow`
 * that names the window, so a display draws no gap between pieces of two
 * windows; `keepAlignment` hands back its own stretch of the alignment as
 * packed ops in `alignmentOps`. Passed through whole are a feature with no
 * `mate`, which is not a pairwise record, a `spansWindow` one, a deletion
 * whose length the display reads off its extent, and an array record (type
 * `array`), which pairs no copy of its repeat with the anchor to clip by.
 *
 * After `@jbrowse/plugin-comparative-adapters`' own, which a runtime plugin
 * cannot import: the worker serves that package as a stub too. Theirs also
 * makes a `spansWindow` record of an alignment's own deletion, which here the
 * walk adapter states from the walk file's departures.
 */
export function clipFeatureToRegion(
  feature: Feature,
  window: Interval,
  splitAtGapBp?: number,
  keepAlignment = false,
): Feature[] {
  const mate = mateOf(feature)
  if (
    mate === undefined ||
    feature.get('spansWindow') ||
    feature.get('type') === 'array'
  ) {
    return [feature]
  } else {
    return clipIntervals(
      feature,
      mate,
      window,
      splitAtGapBp,
      keepAlignment,
    ).map(piece => clippedFeature(feature, mate, piece, window, keepAlignment))
  }
}
