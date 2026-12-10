// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/ui/colors.ts (set1, NEAR_WHITES, categoricalPalette, valueSlot, entryKey, freeSlot, HeldSlots, CategoricalScaleFn, categoricalScale, labByColor, labOf, RAD, hueDegrees, colorDifference, ciede2000, DEAL_COLOR_DIFFERENCE, dealNearByPair, dealNear, categoricalColorScale, hashString)
// sha256 c6998b5ff7f1ea54d4cdbba09a16db9bbacf7dc5b3de77404f6a847bcab76c78 of what follows; edit the host and re-sync.

import { normalizedRgbOf as cssColorToNormalizedRgb } from '../../ProteinView/color/normalizedRgb'
import { category10, dark2, schemeLapColors, schemePalettes, set2 } from './categoricalSchemes'
import * as convert from './convert'
import { hashCode } from './hashCode'
import { NEUTRALS, tableau10 } from './rowPalette'

import type { CategoricalSchemeName } from './colorScale'

const set1 = [
  '#377eb8',
  '#e41a1c',
  '#4daf4a',
  '#984ea3',
  '#ff7f00',
  '#ffff33',
  '#a65628',
  '#f781bf',
  '#999999',
]

// set1's and set2's yellows sit within 1.4:1 of a white background, so a point
// or a thin line in one all but vanishes. Darkened until they read, each lands
// on a yellow the palette already holds (tableau10's, dark2's, category10's
// olive), so they go rather than change.
const NEAR_WHITES = new Set(['#ffff33', '#ffd92f'])

/**
 * The wide qualitative palette: every scheme above, in order, deduped and with
 * the neutrals and near-whites dropped. 38 entries.
 *
 * A feature's categorical color deals from it; a row's deals from
 * `rowPaletteColorAt`, which re-lights tableau10 rather than reaching for
 * another scheme's hues.
 *
 * `tableau10` leads because its hues are the most evenly separated, so a track
 * with a handful of rows spends only that. The tail is what makes the 26
 * 1000-Genomes population codes, or a repeat painting's classes, all get a
 * curated color instead of falling out to `randomColor`.
 *
 * Past the end is the caller's problem, and the two callers answer differently
 * on purpose: an attribute palette-by hashes the VALUE (stable across
 * re-palettes), while a by-position painter has no value to hash and wraps.
 *
 * **It holds 54 pairs within `DEAL_COLOR_DIFFERENCE`**, nine of its entries
 * greens or teals. A dealt scale (`categoricalScale`'s `held`) steps over a
 * twin of a color dealt in the same batch, so about 15 values on screen
 * together take colors that read apart, and past that each takes the entry
 * farthest from the rest.
 *
 * The near-twins bite a `domain` instead, which spends the list in order: 30
 * listed values take 30 colors and 7 of those pairs read alike. Ordering the
 * distinct 30 first and the twins behind them fixes that outright (0 pairs at
 * 30 listed values, 11 at 38 where the twins are reached anyway) and costs no
 * colors — but it moves every hashed color in marks, GWAS, canvas, multi-row
 * and the arrangement dialog, so it is a pass with a figure refresh in it.
 */
export const categoricalPalette = [
  ...new Set(
    [...tableau10, ...set1, ...dark2, ...set2, ...category10].filter(
      hex =>
        !NEUTRALS.has(hex.toLowerCase()) && !NEAR_WHITES.has(hex.toLowerCase()),
    ),
  ),
]

function valueSlot(value: string, n: number) {
  const num = Number(value)
  return value !== '' && Number.isInteger(num) && num >= 0
    ? (num + n - 1) % n
    : hashString(value) % n
}

function entryKey(entry: unknown) {
  return typeof entry === 'string' ? entry.toLowerCase() : entry
}

// The first slot derived from the value that `taken` does not hold, trying
// rehashes before walking, so the values landing on a taken slot spread over
// the free ones instead of piling onto the next.
function freeSlot(value: string, size: number, taken: ReadonlySet<number>) {
  let slot = valueSlot(value, size)
  for (let salt = 1; taken.has(slot) && salt <= size; salt++) {
    slot = hashString(`${salt}:${value}`) % size
  }
  for (let step = 0; taken.has(slot) && step < size; step++) {
    slot = (slot + 1) % size
  }
  return slot
}

/**
 * The slots a categorical scale has dealt the values it met that its `domain`
 * does not list, each recorded on first sight and never dealt again. The
 * caller owns it and hands the same one to every scale that should agree.
 */
export type HeldSlots = Map<string, number>

/** A categorical scale: a value's entry, dealt alone or within a batch */
export interface CategoricalScaleFn<T> {
  (value: string): T
  /** `value`'s entry, dealt with `batch`, `dealKeyColors`'s keys */
  among: (value: string, batch: ReadonlySet<string>) => T
}

/**
 * The categorical rule every scaled channel resolves through. The values
 * `domain` lists take `range` in order, continuing into the `fallback`
 * entries `range` lacks past its end. Any other value takes the slot derived
 * from itself (`categoricalValueColor`'s, with no `domain`) unless a listed
 * value holds it or one `isNear` calls the same, and then another slot derived
 * from itself.
 *
 * With `held`, a value is dealt once, on first sight: its slot avoids the
 * slots `held` records and their near twins, so values met together never
 * share an entry while the list has room, and the slot is recorded so the
 * value keeps it as others arrive. Dealt within a batch (`among`), it avoids
 * only the batch's slots, so a session's earlier values do not use up the
 * palette for the ones on screen; dealt alone, it avoids every held slot. With
 * no free slot, it takes the entry `distance` puts farthest from the slots it
 * avoids, or without `distance` its own. A value nothing else collides with
 * keeps the entry it takes without `held`. With no `domain`, the deal spends
 * `range` before spilling into the `fallback` entries it lacks.
 */
export function categoricalScale<T>(
  domain: readonly (string | number)[] | undefined,
  range: readonly T[],
  {
    fallback = [],
    isNear,
    distance,
    held,
  }: {
    fallback?: readonly T[]
    isNear?: (a: T, b: T) => boolean
    distance?: (a: T, b: T) => number
    held?: HeldSlots
  } = {},
): CategoricalScaleFn<T> {
  const base = range.length ? range : fallback
  const listed = [...new Set((domain ?? []).map(String))].filter(v => v !== '')
  if (listed.length === 0 && !held) {
    const hashed = (value: string) => base[valueSlot(value, base.length)]!
    return Object.assign(hashed, { among: hashed })
  }
  const seen = new Set(base.map(entryKey))
  const entries = [
    ...base,
    ...fallback.filter(entry => {
      const key = entryKey(entry)
      return seen.has(key) ? false : (seen.add(key), true)
    }),
  ]
  const size = entries.length
  const twins: (readonly number[])[] = []
  const twinsOf = (slot: number) =>
    (twins[slot] ??= entries.flatMap((entry, i) =>
      i === slot || isNear?.(entries[slot]!, entry) ? [i] : [],
    ))
  const rank = new Map(listed.map((value, i) => [value, i]))
  const listedSlots = listed.map((_, i) => i % size)
  const listedTaken = new Set(listedSlots.flatMap(twinsOf))
  const tiers =
    listed.length > 0
      ? [[0, size] as const]
      : [[0, base.length] as const, [base.length, size] as const]
  // the entry least like any of `avoid`, first in slot order on a tie
  const farthest = (avoid: ReadonlySet<number>) => {
    let best = -1
    let bestGap = -1
    for (let slot = 0; slot < size; slot++) {
      if (!avoid.has(slot)) {
        let gap = Infinity
        for (const s of avoid) {
          gap = Math.min(gap, distance!(entries[slot]!, entries[s]!))
        }
        if (gap > bestGap) {
          best = slot
          bestGap = gap
        }
      }
    }
    return best
  }
  const deal = (
    value: string,
    taken: ReadonlySet<number>,
    avoid: ReadonlySet<number> = new Set(),
  ) => {
    for (const [from, to] of tiers) {
      const inTier =
        from === 0 && to === size
          ? taken
          : new Set(
              [...taken].filter(s => s >= from && s < to).map(s => s - from),
            )
      if (inTier.size < to - from) {
        return from + freeSlot(value, to - from, inTier)
      }
    }
    const far = distance && avoid.size > 0 ? farthest(avoid) : -1
    return far >= 0 ? far : valueSlot(value, tiers[0]![1])
  }
  // the slots a deal avoids, per batch or for `held` as a whole, grown as
  // values are dealt so n new values read the batch once rather than n times;
  // a deal elsewhere into a shared `held` changes its size and starts afresh
  const avoiding = new WeakMap<
    ReadonlySet<string> | HeldSlots,
    { heldSize: number; slots: Set<number> }
  >()
  const avoidedBy = (held: HeldSlots, among?: ReadonlySet<string>) => {
    const cached = avoiding.get(among ?? held)
    if (cached?.heldSize === held.size) {
      return cached.slots
    }
    const slots = new Set(listedSlots)
    if (among) {
      for (const value of among) {
        const s = held.get(value)
        if (s !== undefined) {
          slots.add(s)
        }
      }
    } else {
      for (const s of held.values()) {
        slots.add(s)
      }
    }
    return slots
  }
  const pick = (value: string, among?: ReadonlySet<string>) => {
    const i = rank.get(value)
    if (i !== undefined) {
      return entries[i % size]!
    }
    if (!held) {
      return entries[deal(value, listedTaken)]!
    }
    let slot = held.get(value)
    if (slot === undefined) {
      const avoid = avoidedBy(held, among)
      const taken = new Set(listedTaken)
      for (const s of avoid) {
        for (const twin of twinsOf(s)) {
          taken.add(twin)
        }
      }
      slot = deal(value, taken, avoid)
      held.set(value, slot)
      if (!among || among.has(value)) {
        avoid.add(slot)
      }
      avoiding.set(among ?? held, { heldSize: held.size, slots: avoid })
    }
    return entries[slot]!
  }
  return Object.assign((value: string) => pick(value), { among: pick })
}

const labByColor = new Map<string, [number, number, number]>()

function labOf(color: string) {
  let lab = labByColor.get(color)
  if (lab === undefined) {
    lab = convert.xyzd50ToLab(
      ...convert.srgbToXyzd50(...cssColorToNormalizedRgb(color)),
    )
    labByColor.set(color, lab)
  }
  return lab
}

const RAD = Math.PI / 180

function hueDegrees(b: number, a: number) {
  if (a === 0 && b === 0) {
    return 0
  }
  const h = Math.atan2(b, a) / RAD
  return h >= 0 ? h : h + 360
}

/**
 * #api
 * The CIEDE2000 difference between two CSS colors, in CIELAB as CSS `lab()`
 * reads it. About 2 is a just noticeable difference between large patches side
 * by side; small marks matched to a key's swatches need far more.
 */
export function colorDifference(a: string, b: string) {
  return ciede2000(labOf(a), labOf(b))
}

/** CIEDE2000 (Sharma, Wu and Dalal 2005) between two CIELAB colors */
export function ciede2000(
  [L1, a1, b1]: readonly [number, number, number],
  [L2, a2, b2]: readonly [number, number, number],
) {
  const cBar = (Math.hypot(a1, b1) + Math.hypot(a2, b2)) / 2
  const g = 0.5 * (1 - Math.sqrt(cBar ** 7 / (cBar ** 7 + 25 ** 7)))
  const a1p = (1 + g) * a1
  const a2p = (1 + g) * a2
  const c1p = Math.hypot(a1p, b1)
  const c2p = Math.hypot(a2p, b2)
  const h1p = hueDegrees(b1, a1p)
  const h2p = hueDegrees(b2, a2p)
  const chroma = c1p * c2p
  let dh = 0
  if (chroma !== 0) {
    dh = h2p - h1p
    if (dh > 180) {
      dh -= 360
    } else if (dh < -180) {
      dh += 360
    }
  }
  const dL = L2 - L1
  const dC = c2p - c1p
  const dH = 2 * Math.sqrt(chroma) * Math.sin((dh / 2) * RAD)
  const lBar = (L1 + L2) / 2
  const cBarP = (c1p + c2p) / 2
  const hBar =
    chroma === 0
      ? h1p + h2p
      : Math.abs(h1p - h2p) <= 180
        ? (h1p + h2p) / 2
        : h1p + h2p < 360
          ? (h1p + h2p + 360) / 2
          : (h1p + h2p - 360) / 2
  const t =
    1 -
    0.17 * Math.cos((hBar - 30) * RAD) +
    0.24 * Math.cos(2 * hBar * RAD) +
    0.32 * Math.cos((3 * hBar + 6) * RAD) -
    0.2 * Math.cos((4 * hBar - 63) * RAD)
  const theta = 30 * Math.exp(-(((hBar - 275) / 25) ** 2))
  const rC = 2 * Math.sqrt(cBarP ** 7 / (cBarP ** 7 + 25 ** 7))
  const sL = 1 + (0.015 * (lBar - 50) ** 2) / Math.sqrt(20 + (lBar - 50) ** 2)
  const sC = 1 + 0.045 * cBarP
  const sH = 1 + 0.015 * cBarP * t
  const rT = -Math.sin(2 * theta * RAD) * rC
  return Math.sqrt(
    (dL / sL) ** 2 +
      (dC / sC) ** 2 +
      (dH / sH) ** 2 +
      rT * (dC / sC) * (dH / sH),
  )
}

/**
 * The CIEDE2000 difference under which a categorical deal treats two colors
 * as one: every curated qualitative palette the deal draws on (tableau10,
 * category10 and set1 without their greys) keeps its own pairs above it,
 * while dark2's and category10's greens sit 7.8 apart.
 */
export const DEAL_COLOR_DIFFERENCE = 15

const dealNearByPair = new Map<string, boolean>()

function dealNear(a: string, b: string) {
  const key = `${a}\u001F${b}`
  let near = dealNearByPair.get(key)
  if (near === undefined) {
    near = colorDifference(a, b) < DEAL_COLOR_DIFFERENCE
    dealNearByPair.set(key, near)
  }
  return near
}

/**
 * `categoricalScale` for a color channel: `palette` (the wide palette when
 * empty) spent in `domain` order and continued into the wide palette, and an
 * unlisted value never on a listed value's color or one within
 * `DEAL_COLOR_DIFFERENCE` of it, nor, with `held`, on the color of a value
 * dealt with it. Under a categorical `scheme` the palette is the scheme's
 * colors where empty, and continues into the scheme's re-lit laps rather than
 * the wide palette, so no value leaves the scheme; two of the scheme's own
 * colors are never near twins, since the reader chose them, so as many
 * values as it has colors take every one.
 */
export function categoricalColorScale(
  domain: readonly (string | number)[] | undefined,
  palette: readonly string[] = [],
  held?: HeldSlots,
  scheme?: CategoricalSchemeName,
) {
  const own = scheme && new Set(schemePalettes[scheme])
  return categoricalScale(
    domain,
    scheme && palette.length === 0 ? schemePalettes[scheme] : palette,
    {
      fallback: scheme ? schemeLapColors(scheme) : categoricalPalette,
      isNear: own
        ? (a, b) => !(own.has(a) && own.has(b)) && dealNear(a, b)
        : dealNear,
      distance: colorDifference,
      held,
    },
  )
}

/**
 * Deterministic non-negative 32-bit hash of a string.
 */
export function hashString(str: string) {
  return Math.abs(hashCode(str))
}
