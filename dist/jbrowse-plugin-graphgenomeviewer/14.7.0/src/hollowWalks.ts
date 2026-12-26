// What a walk file's cut left hollow, and what the spec asks to be read in
// full, as the view and its components read them: every read of the reader's
// `abridged` result and of an `unabridged` value is here, so a change to
// either is made in one place.
import {
  ALL_ASKED_TEXT,
  MIN_REGION_BP,
  REMOVE_ALL_ASKED_TEXT,
  CROWDED_ADVICE_TEXT,
  askedForText,
  crowdedHereText,
  displacedSince,
  hollowByHaplotype as byHaplotype,
  hollowDetailsTitleText,
  hollowHoverActionText,
  hollowStatusOf,
  hollowTotalText,
  hollowWalkOf,
  hollowWalks,
  missedText,
  missedWalks,
  regionTooLargeText,
  removeAskedText,
  sequenceUnreadText,
  tooLargeAdviceText,
  tooLargeHereText,
  unmatchedText,
  unreadErrorText,
} from '@jbrowse/bandage-core/abridgedKey'
import { unabridgedOf } from '@jbrowse/bandage-core/grammar/spec'
import {
  placeholderHoverText,
  placeholderWalk,
} from '@jbrowse/bandage-core/hoverText'
import {
  panSNHaplotype,
  panSNMatchesPrefix,
  panSNSample,
} from '@jbrowse/bandage-core/pansn'

import type {
  AbridgedCut,
  AbridgedWalk,
  FitAdvice,
  HollowStatus,
  Unabridged,
  WalkApp,
} from '@jbrowse/bandage-core/abridgedKey'
import type { GraphNode } from '@jbrowse/bandage-core/types'

// Whether a Load can read a hollow haplotype here, or why it cannot
export type { AbridgedCut, AbridgedWalk, HollowStatus, Unabridged, WalkApp }

// The one name a hollow walk goes by, given its path name: its haplotype,
// which a Load reads, or its sample where the path states no haplotype
export const hollowLabel = (walk: string) =>
  panSNHaplotype(walk) ?? panSNSample(walk)

// A name asked for, which may be a sample, a haplotype or a whole path
const askedLabel = (name: string) => panSNHaplotype(name) ?? name

export interface HollowHaplotype {
  haplotype: string
  bp: number
  status: HollowStatus
  // whether the spec asks for it by name, which every haplotype does not
  named: boolean
  advice?: FitAdvice
}

// The region that reads every walk of a haplotype too large to read here
function adviceOver(walks: readonly { advice?: FitAdvice }[]) {
  const advised = walks.flatMap(({ advice }) => (advice ? [advice] : []))
  return advised.length > 0
    ? {
        fitsBp: advised.reduce(
          (least, advice) => Math.min(least, advice.fitsBp),
          Infinity,
        ),
        zoomHelps: advised.every(advice => advice.zoomHelps),
      }
    : undefined
}

// Each haplotype with a hollow stretch, its bp here summed over its walks
export const hollowByHaplotype = (
  abridged: AbridgedCut | undefined,
): HollowHaplotype[] =>
  (abridged ? byHaplotype(abridged) : []).map(
    ({ haplotype, bp, status, walks }) => ({
      haplotype,
      bp,
      status,
      named: walks.some(walk => namedIn(abridged, walk)),
      advice: adviceOver(walks),
    }),
  )

const namedIn = (
  abridged: AbridgedCut | undefined,
  walk: { requestedAs?: string },
) => abridged?.requested !== 'all' && walk.requestedAs !== undefined

// Whether a Load reads a hollow haplotype here: one not read yet, and one
// left hollow to make room for the others, unless it is already named, when
// naming it again changes nothing
export const loadsHere = ({
  status,
  named,
}: Pick<HollowHaplotype, 'status' | 'named'>) =>
  status === 'loadable' || (status === 'crowded' && !named)

// What a drawing with no Load says of each haplotype it drew as length only:
// its bp summed over its stretches in the read
export const lengthOnlyNotes = (abridged: AbridgedCut) =>
  byHaplotype(abridged).map(({ haplotype, bp, status }) => ({
    haplotype,
    note: `${haplotype}: ${hollowTotalText(bp, status, 'print')}`,
  }))

// the walks a cut left hollow, by name
export const hollowWalkNames = (abridged: AbridgedCut | undefined) =>
  (abridged ? hollowWalks(abridged) : []).map(walk => walk.name)

// how many haplotypes `before` read in full that `after` leaves hollow
export const displacedCount = (
  before: AbridgedCut | undefined,
  after: AbridgedCut,
) => (before ? displacedSince(before, after).length : 0)

// What the key says of the walks asked for in full that stay hollow, and
// whether a narrower region would read them
export const missedNote = (abridged: AbridgedCut | undefined, app: WalkApp) =>
  abridged && missedText(abridged, app, askedLabel)

export const missedForItsSize = (abridged: AbridgedCut | undefined) =>
  abridged?.advice?.zoomHelps === true

// why a walk's sequence could not be read, where that left it hollow
export function unreadError(abridged: AbridgedCut | undefined, walk: string) {
  const haplotype = hollowLabel(walk)
  return unreadErrorText(
    abridged?.walks.find(
      held => held.status === 'failed' && held.haplotype === haplotype,
    )?.error,
  )
}

// A cut's result as it crosses from the worker: the error of each walk that
// could not be read as its message, where an Error may not cross
export const sentAbridged = (abridged: AbridgedCut): AbridgedCut => ({
  ...abridged,
  walks: abridged.walks.map(walk =>
    walk.error === undefined
      ? walk
      : { ...walk, error: unreadErrorText(walk.error) },
  ),
})

// What a hovered hollow node says in place of a node's name and length
export const hollowHover = (
  node: GraphNode,
  abridged: AbridgedCut | undefined,
) => placeholderHoverText(node, abridged)

// The second line of a hollow node's hover, where a Load can read its walk
export function hollowHoverAction(
  node: GraphNode,
  abridged: AbridgedCut | undefined,
) {
  const walk = placeholderWalk(node)
  const held = walk === undefined ? undefined : hollowWalkOf(abridged, walk)
  return held &&
    loadsHere({ status: held.status, named: namedIn(abridged, held) })
    ? hollowHoverActionText(held.haplotype, 'plugin')
    : undefined
}

export const hollowTitle = (
  { haplotype, status }: HollowHaplotype,
  bp: number,
) => hollowDetailsTitleText(haplotype, bp, status)

// What stands where Load would for a haplotype a Load cannot read here, and
// the line under it: its own advice where it is too large, asked for or not,
// `error` where its sequence could not be read, and to read fewer in full
// where it is named and the others left it no room
export const cannotLoad = (
  { haplotype, status, advice }: HollowHaplotype,
  app: WalkApp,
  error: string,
) =>
  status === 'failed'
    ? { label: sequenceUnreadText(haplotype), under: error }
    : status === 'crowded'
      ? { label: crowdedHereText(haplotype), under: CROWDED_ADVICE_TEXT }
      : {
          label: tooLargeHereText(haplotype),
          under: advice ? tooLargeAdviceText(advice, app) : '',
        }

// what a spec's data states to read in full, `auto` where it states nothing
export const statedUnabridged = unabridgedOf

export const READ_EVERY: Unabridged = 'all'
const READ_NONE: Unabridged = 'none'

const onlyOf = (unabridged: Unabridged | undefined) =>
  typeof unabridged === 'object' && 'only' in unabridged
    ? unabridged.only
    : undefined

const readsEvery = (unabridged: Unabridged | undefined) =>
  unabridged === READ_EVERY

// the haplotypes a spec asks for by name, in the order asked
export const askedNames = (
  unabridged: Unabridged | undefined,
): readonly string[] =>
  typeof unabridged === 'object'
    ? 'only' in unabridged
      ? unabridged.only
      : unabridged
    : []

// whether a spec asks for a haplotype to be read in full, by its name or its
// sample's or with every other
export const readsNamed = (
  unabridged: Unabridged | undefined,
  haplotype: string,
) =>
  readsEvery(unabridged) ||
  askedNames(unabridged).some(name => panSNMatchesPrefix(haplotype, name))

// The spec's list with one haplotype more, or as it is where it holds it.
// One the others left no room for goes first, since a name after those that
// fill the room is missed, and any other goes last. A spec that asks for
// every haplotype asks for that one in their place, and one that reads none
// reads it and no other.
export function withAsked(
  unabridged: Unabridged,
  haplotype: string,
  status?: HollowStatus,
): Unabridged {
  const asked = askedNames(unabridged)
  const names =
    status === 'crowded' ? [haplotype, ...asked] : [...asked, haplotype]
  return asked.includes(haplotype)
    ? unabridged
    : onlyOf(unabridged) || unabridged === READ_NONE
      ? { only: names }
      : names
}

// The spec's list less one haplotype: as many as fit where that leaves a
// list empty or no haplotype is named, and none where it leaves empty a
// list read with no others
export function withoutAsked(
  unabridged: Unabridged,
  haplotype?: string,
): Unabridged | undefined {
  const kept = askedNames(unabridged).filter(name => name !== haplotype)
  return haplotype === undefined
    ? undefined
    : onlyOf(unabridged)
      ? kept.length > 0
        ? { only: kept }
        : READ_NONE
      : kept.length > 0
        ? kept
        : undefined
}

// What a cut reads in full: what the spec states, with the walks the view
// itself draws the nodes of after it. A spec that reads none reads those
// walks and no others, and one that reads every walk already reads them.
export function cutUnabridged(
  stated: Unabridged,
  wanted: readonly string[],
): Unabridged {
  const names = Array.from(new Set([...askedNames(stated), ...wanted]))
  return stated === READ_EVERY || names.length === 0
    ? stated
    : onlyOf(stated) || stated === READ_NONE
      ? { only: names }
      : names
}

export interface AskedChip {
  name?: string
  text: string
  remove: string
}

// The asked-for haplotypes as the key lists them, each missed one with why
// and each that matches no haplotype here saying so, or every haplotype
// where the spec states them all; `remove` is what taking one off does
export function askedChips(
  unabridged: Unabridged,
  abridged: AbridgedCut | undefined,
): AskedChip[] {
  const missed = abridged ? missedWalks(abridged) : []
  const unmatched = abridged?.unmatched ?? []
  return readsEvery(unabridged)
    ? [{ text: ALL_ASKED_TEXT, remove: REMOVE_ALL_ASKED_TEXT }]
    : askedNames(unabridged).map(name => ({
        name,
        text: unmatched.includes(name)
          ? `${name} (no match here)`
          : askedForText(name, missedAs(missed, name)),
        remove: removeAskedText(name),
      }))
}

// Why the walks asked for as `name` stayed hollow, where any did, merged as
// the reader merges a haplotype's walks
function missedAs(missed: ReturnType<typeof missedWalks>, name: string) {
  const status = hollowStatusOf({
    walks: missed.filter(walk => walk.requestedAs === name),
  })
  return status === 'loadable' ? undefined : status
}

// What the key says of the names the spec asks for that match no haplotype
// of the cut, such as a misspelt sample
export const unmatchedNote = (
  unabridged: Unabridged,
  abridged: AbridgedCut | undefined,
) =>
  abridged &&
  unmatchedText({
    walks: abridged.walks,
    unmatched: abridged.unmatched.filter(name =>
      askedNames(unabridged).includes(name),
    ),
  })

// A cut refused as too large to read, worded for the app it is shown in: the
// reader's own message says to zoom in, which a view of one region cannot.
// A refusal that no narrower region helps keeps its own account of why.
export function regionTooLargeFor(error: unknown, app: WalkApp) {
  if (
    error instanceof Error &&
    'regionTooLarge' in error &&
    'fitsBp' in error &&
    typeof error.fitsBp === 'number' &&
    !('zoomHelps' in error && error.zoomHelps === false)
  ) {
    error.message = regionTooLargeText(
      { fitsBp: error.fitsBp, zoomHelps: error.fitsBp >= MIN_REGION_BP },
      app,
    )
  }
  return error
}
