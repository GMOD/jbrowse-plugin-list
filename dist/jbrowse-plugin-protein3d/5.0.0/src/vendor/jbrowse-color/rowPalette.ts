// Copied by scripts/sync-host-color.mjs from jbrowse-components a289dcf60e9b1389da1373a0f22e48ccb8e5a05e
// packages/core/src/ui/colors.ts (tableau10, NEUTRALS, PALETTE_LAP_TONES, lapColorAt, rowColorHexes, ROW_MAX_LIGHTNESS, rowPaletteColorAt)
// sha256 f207cc0e00423470f75a3ea155d354f62879f5d94900e00c328cff0919a29454 of what follows; edit the host and re-sync.

import { relight } from './relight'

export const tableau10 = [
  '#4e79a7',
  '#f28e2c',
  '#e15759',
  '#76b7b2',
  '#59a14f',
  '#edc949',
  '#af7aa1',
  '#ff9da7',
  '#9c755f',
  '#bab0ab',
]

// A neutral has no place in a categorical palette that paints FILLS. Grey reads
// as "uncolored / no value" — it is what `randomColor` hands a value-less
// feature, what a synteny ribbon defaults to, what alignments paint a read with
// no tag — so a category landing on one says the opposite of what the palette
// is for. `refNameColorHexes` below drops category10's grey for this reason and
// has since it was written; this is the same rule applied to every scheme at
// once.
export const NEUTRALS = new Set([
  '#bab0ab',
  '#999999',
  '#666666',
  '#b3b3b3',
  '#7f7f7f',
])

// Nine do not cover a karyotype, so each LAP around the list re-lights the same
// hues: chromosome 10 is a deep version of chromosome 1's blue, chromosome 19 a
// pale one. Three laps is 27 colors, past every karyotype these figures anchor
// on (human 24, rice 12, bread wheat 21), and a fourth lap starts the tones
// again rather than fading to nothing — a repeat 27 positions away is one no
// reader is comparing.
//
// THE COLORS ARE THE PALETTE'S, not a ramp's. This spent a round as the next hue
// on the golden angle at a fixed HSL 70%/50%, which is collision-free for any
// karyotype and was rejected on sight by figure review ("the previous palette is
// better"): an even hue circle at one saturation is a rainbow, and a five-genome
// synteny figure drawn in one is a hundred thousand ribbons of pure red, green,
// blue and magenta. category10's nine are uneven on purpose — that is what makes
// them read as a set.
//
// It is not the weaker option for distinguishability either, which is what the
// ramp was reached for. Closest pair in OKLab over 24 positions: 0.077 for these
// laps, 0.019 for the golden angle at HSL 70%/50% — an even hue circle is even
// in HSL's hue, and HSL's hue is not perceptually even.
export const PALETTE_LAP_TONES = [
  // lap 0 is the palette color itself, untouched
  undefined,
  // deep before pale, because these are drawn at a low alpha over white (the
  // OrthoFinder figures run at 0.06) and a pale color at 0.06 is a color a
  // reader cannot see. Chroma held, and the gamut takes what it must down here.
  { lightnessShift: -0.17, chromaScale: 1 },
  // pale. Chroma comes down with lightness: held at full, the light lap's reds
  // and pinks all pin against the top of the sRGB gamut and converge there.
  { lightnessShift: 0.18, chromaScale: 0.8 },
]

// The color at `position` in `hexes`, each lap past the end re-lit, the pale
// lap no lighter than `maxLightness`.
export function lapColorAt(
  hexes: readonly string[],
  position: number,
  maxLightness?: number,
) {
  const hex = hexes[position % hexes.length]!
  const lap =
    PALETTE_LAP_TONES[
      Math.floor(position / hexes.length) % PALETTE_LAP_TONES.length
    ]
  return lap
    ? relight(hex, lap.lightnessShift, lap.chromaScale, maxLightness)
    : hex
}

const rowColorHexes = tableau10.filter(hex => !NEUTRALS.has(hex))

// A row's color is a bar or column on the paper background and a row's line
// or fill, where a pale lap of a light hue is white: tableau10's yellow re-lit
// uncapped is `#fffffe`. A row palette's pale lap stops at this OKLCH
// lightness.
export const ROW_MAX_LIGHTNESS = 0.85

/**
 * The color the row palette deals the row or value at `position`: tableau10
 * less its grey, then re-lit laps of it, as a karyotype's are, the pale lap
 * stopping short of white.
 */
export function rowPaletteColorAt(position: number) {
  return lapColorAt(rowColorHexes, position, ROW_MAX_LIGHTNESS)
}
