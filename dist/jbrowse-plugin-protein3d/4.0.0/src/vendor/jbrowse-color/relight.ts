// Copied by scripts/sync-host-color.mjs from jbrowse-components 4398d5990f22527044f4808f1419f1060e08c0fa
// packages/core/src/util/color/index.ts (GAMUT_BISECTION_STEPS, GAMUT_EPSILON, oklchToSrgb, inGamut, oklchToHex, relight)
// sha256 18e3343fff1bcc8dcc06125c79ba26d5eed88b143900f27e48aa269698d200ee of what follows; edit the host and re-sync.

import { normalizedRgbOf as cssColorToNormalizedRgb } from '../../ProteinView/color/normalizedRgb'
import * as convert from './convert'

// sRGB has room for very different amounts of chroma at different hues (a
// vivid yellow exists, an equally vivid blue does not), so a requested chroma
// is often outside the gamut. Bisect down to the most saturated in-gamut
// version of the SAME hue and lightness, rather than letting the channel clamp
// do it — clamping a channel shifts the hue, which is the one thing this must
// hold constant.
const GAMUT_BISECTION_STEPS = 8

const GAMUT_EPSILON = 1 / 512

function oklchToSrgb(lightness: number, chroma: number, hue: number) {
  return convert.xyzd50ToSrgb(...convert.oklchToXyzd50(lightness, chroma, hue))
}

function inGamut(rgb: [number, number, number]) {
  return rgb.every(v => v >= -GAMUT_EPSILON && v <= 1 + GAMUT_EPSILON)
}

function oklchToHex(lightness: number, chroma: number, hue: number) {
  let rgb = oklchToSrgb(lightness, chroma, hue)
  if (!inGamut(rgb)) {
    let lo = 0
    let hi = chroma
    for (let i = 0; i < GAMUT_BISECTION_STEPS; i++) {
      const mid = (lo + hi) / 2
      const candidate = oklchToSrgb(lightness, mid, hue)
      if (inGamut(candidate)) {
        lo = mid
        rgb = candidate
      } else {
        hi = mid
      }
    }
  }
  return `#${rgb
    .map(v =>
      Math.max(0, Math.min(255, Math.round(v * 255)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`
}

/**
 * #api
 * Move a color's OKLCH lightness by `lightnessShift` and scale its chroma,
 * holding its hue.
 *
 * For extending a categorical palette past its length. Cycling a nine-color
 * list over a 24-chromosome karyotype repeats the color outright; cycling it
 * with a lightness shift per lap gives the hue back as a variant still told
 * apart from the original, as tab20 does, pairing a light and a dark of each
 * hue.
 *
 * SHIFT rather than a fixed lightness, and SCALE rather than a fixed chroma,
 * because a categorical palette is uneven on purpose: category10's brown and
 * its red are 5 degrees apart in hue and are told apart by chroma alone, so
 * re-lighting both to one (lightness, chroma) makes them the same color.
 * Each color keeps its relative chroma, so brown stays brown.
 *
 * In OKLCH rather than through `lighten`/`darken`, which work in sRGB, where
 * the same coefficient moves a yellow and a blue by visibly different amounts:
 * each lap must look like one tone across the whole palette.
 *
 * @param color - CSS color to transform
 * @param lightnessShift - added to its OKLCH lightness (which is 0 - 1)
 * @param chromaScale - multiplies its OKLCH chroma; the result is reduced at
 *  constant hue if that lands out of gamut
 * @param maxLightness - the lightest a shift may land; the shift leaves a
 *  color already lighter than this at its own lightness
 * @returns A CSS hex color string
 */
export function relight(
  color: string,
  lightnessShift: number,
  chromaScale = 1,
  maxLightness = 1,
) {
  const [lightness, chroma, hue] = convert.xyzd50ToOklch(
    ...convert.srgbToXyzd50(...cssColorToNormalizedRgb(color)),
  )
  return oklchToHex(
    Math.max(
      0,
      Math.min(Math.max(lightness, maxLightness), lightness + lightnessShift),
    ),
    chroma * chromaScale,
    hue,
  )
}
